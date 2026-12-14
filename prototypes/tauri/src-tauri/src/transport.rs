use aes::cipher::{BlockEncrypt, KeyInit};
use aes::Aes128;
use cookie::Cookie;
use reqwest::{header, redirect::Policy, Client, Method};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use url::Url;

use crate::{
    absorb_response_cookie, cookie_domain_allowed, cookie_header_for_url, StoredCookie, StoredState,
};

const VPN: &str = "https://webvpn.neu.edu.cn";
const VPN_KEY: &[u8; 16] = b"b0A58a69394ce73@";
const MAX_BODY: usize = 2 * 1024 * 1024;

pub struct Document {
    pub status: u16,
    pub url: String,
    pub text: String,
    pub bytes: Vec<u8>,
}

fn authorized(url: &Url) -> bool {
    crate::is_allowed_service_url(url.as_str())
}
fn internal(url: &Url) -> bool {
    matches!(
        url.host_str().unwrap_or(""),
        "ecard.neu.edu.cn"
            | "jwxt.neu.edu.cn"
            | "neucsecg.neu.edu.cn"
            | "webvpn.neu.edu.cn"
            | "219.216.96.4"
    )
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
pub fn wrap(raw: &Url) -> Result<Url, String> {
    // Validate before encoding: wrapping must not discard forbidden userinfo,
    // protocols or ports from an otherwise rejected redirect.
    if !authorized(raw) {
        return Err("WebVPN目标地址不受信任".into());
    }
    if is_vpn(raw) {
        return Ok(raw.clone());
    }
    let host = raw.host_str().ok_or("目标地址缺少主机")?;
    let cipher = Aes128::new(VPN_KEY.into());
    let mut feedback = *VPN_KEY;
    let mut encrypted = Vec::new();
    for chunk in host.as_bytes().chunks(16) {
        let mut block = aes::Block::from(feedback);
        cipher.encrypt_block(&mut block);
        let bytes: Vec<u8> = chunk
            .iter()
            .enumerate()
            .map(|(i, b)| *b ^ block[i])
            .collect();
        if bytes.len() == 16 {
            feedback.copy_from_slice(&bytes);
        }
        encrypted.extend(bytes);
    }
    let scheme = if raw.scheme() == "https" {
        "https"
    } else {
        "http"
    };
    let port = raw.port().map(|p| format!("-{p}")).unwrap_or_default();
    let path = format!(
        "/{scheme}{port}/{}{}{}",
        hex(VPN_KEY),
        hex(&encrypted),
        raw.path()
    );
    let mut wrapped = Url::parse(VPN).map_err(|error| error.to_string())?;
    wrapped.set_path(&path);
    wrapped.set_query(raw.query());
    wrapped.set_fragment(raw.fragment());
    Ok(wrapped)
}
pub(crate) fn browser_target(raw: &Url) -> Result<Url, String> {
    if !is_vpn(raw) {
        return authorized(raw)
            .then(|| raw.clone())
            .ok_or("服务地址不受信任".into());
    }
    if !authorized(raw) {
        return Err("网关地址不受信任".into());
    }
    let segments: Vec<_> = raw.path().splitn(4, '/').collect();
    if segments.len() < 3 {
        return Ok(raw.clone());
    }
    let (scheme, port) = segments[1]
        .split_once('-')
        .map_or((segments[1], None), |(scheme, port)| (scheme, Some(port)));
    if !matches!(scheme, "http" | "https") {
        return Ok(raw.clone());
    }
    let encoded = segments[2];
    let prefix = hex(VPN_KEY);
    if !encoded.starts_with(&prefix) || encoded.len() <= prefix.len() || encoded.len() % 2 != 0 {
        return Err("网关主机编码无效".into());
    }
    let encrypted = (prefix.len()..encoded.len())
        .step_by(2)
        .map(|at| {
            encoded
                .get(at..at + 2)
                .and_then(|pair| u8::from_str_radix(pair, 16).ok())
                .ok_or("网关主机编码无效")
        })
        .collect::<Result<Vec<_>, _>>()?;
    let cipher = Aes128::new(VPN_KEY.into());
    let mut feedback = *VPN_KEY;
    let mut plain = Vec::new();
    for chunk in encrypted.chunks(16) {
        let mut block = aes::Block::from(feedback);
        cipher.encrypt_block(&mut block);
        plain.extend(chunk.iter().enumerate().map(|(i, byte)| byte ^ block[i]));
        if chunk.len() == 16 {
            feedback.copy_from_slice(chunk);
        }
    }
    let host = String::from_utf8(plain).map_err(|_| "网关主机编码无效")?;
    if !host
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || b".-".contains(&byte))
    {
        return Err("网关主机无效".into());
    }
    let authority = port.map_or_else(|| host.clone(), |port| format!("{host}:{port}"));
    let mut direct = Url::parse(&format!(
        "{scheme}://{authority}/{}",
        segments.get(3).unwrap_or(&"")
    ))
    .map_err(|_| "网关目标无效")?;
    direct.set_query(raw.query());
    direct.set_fragment(raw.fragment());
    authorized(&direct)
        .then_some(direct)
        .ok_or("网关目标不受信任".into())
}
fn browser_supports_vpn(url: &Url) -> bool {
    let host = url.host_str().unwrap_or("");
    authorized(url)
        && host != "pass.neu.edu.cn"
        && host != "webvpn.neu.edu.cn"
        && (crate::is_neu_host(host) || host.parse::<std::net::Ipv4Addr>().is_ok())
}
fn browser_route(state: &StoredState, raw: &Url) -> Result<Url, String> {
    let direct = browser_target(raw)?;
    let mode = if state.access_mode.is_empty() {
        "auto"
    } else {
        state.access_mode.as_str()
    };
    let gateway = match mode {
        "direct" => false,
        "webvpn" => true,
        "auto" if direct.host_str() == Some("personal.neu.edu.cn") => state.portal_via_gateway,
        "auto" => current_campus(state) == Some(false) || state.vpn_on,
        _ => return Err("网络线路设置无效".into()),
    };
    if gateway && browser_supports_vpn(&direct) {
        wrap(&direct)
    } else {
        Ok(direct)
    }
}
pub(crate) async fn prepare_browser_url(state: &mut StoredState, raw: &Url) -> Result<Url, String> {
    let direct = browser_target(raw)?;
    if browser_supports_vpn(&direct) {
        let mode = if state.access_mode.is_empty() {
            "auto"
        } else {
            state.access_mode.as_str()
        };
        // Without an app session, auto leaves the page free to display its own
        // login. Explicit gateway mode can still open the gateway sign-in page.
        if mode == "auto"
            && direct.host_str() != Some("personal.neu.edu.cn")
            && !state.cookies.is_empty()
            && !crate::offline_smoke_enabled()
        {
            let reachable = match current_campus(state) {
                Some(value) => value,
                None => probe_campus().await,
            };
            state.campus_probed = Some((chrono::Utc::now().timestamp(), reachable));
            state.vpn_on = !reachable;
        }
        let routed = browser_route(state, &direct)?;
        if is_vpn(&routed) && has_cas(state) && !has_ticket(state) {
            exchange_vpn(state).await?;
        }
    }
    browser_route(state, &direct)
}
fn is_vpn(url: &Url) -> bool {
    url.host_str() == Some("webvpn.neu.edu.cn")
}
fn active(cookie: &StoredCookie) -> bool {
    cookie
        .expires
        .is_none_or(|e| e > chrono::Utc::now().timestamp())
}
fn store_cookie(state: &mut StoredState, url: &Url, raw: &str) {
    if is_vpn(url) {
        let Ok(parsed) = Cookie::parse(raw.to_string()) else {
            return;
        };
        let Some(host) = url.host_str() else { return };
        let host_only = parsed.domain().is_none();
        let domain = parsed
            .domain()
            .unwrap_or(host)
            .trim_start_matches('.')
            .to_ascii_lowercase();
        if !cookie_domain_allowed(&domain)
            || !(host == domain || host.ends_with(&format!(".{domain}")))
        {
            return;
        }
        let default_path = url
            .path()
            .rsplit_once('/')
            .map(|(p, _)| if p.is_empty() { "/" } else { p })
            .unwrap_or("/");
        let path = parsed
            .path()
            .filter(|p| p.starts_with('/'))
            .unwrap_or(default_path)
            .to_owned();
        let expires = parsed
            .max_age()
            .map(|a| {
                (chrono::Utc::now() + chrono::Duration::seconds(a.whole_seconds())).timestamp()
            })
            .or_else(|| parsed.expires_datetime().map(|d| d.unix_timestamp()));
        let item = StoredCookie {
            name: parsed.name().to_owned(),
            value: parsed.value().to_owned(),
            domain: Some(domain.clone()),
            path,
            secure: parsed.secure().unwrap_or(false),
            http_only: parsed.http_only().unwrap_or(false),
            host_scope: domain,
            host_only,
            expires,
            same_site: parsed.same_site().map(|s| s.to_string()),
        };
        let key = (item.name.clone(), item.domain.clone(), item.path.clone());
        state
            .cookies
            .retain(|c| !(c.name == item.name && c.domain == item.domain && c.path == item.path));
        if active(&item) && !item.value.is_empty() {
            state.cookies.push(item)
        }
        crate::mark_cookie_response(state, key);
    } else {
        absorb_response_cookie(state, url, raw)
    }
}
fn has_ticket(state: &StoredState) -> bool {
    state.cookies.iter().any(|c| {
        c.name == "wengine_vpn_ticket"
            && active(c)
            && crate::cookie_applies_to_host(c, "webvpn.neu.edu.cn")
    })
}
fn has_cas(state: &StoredState) -> bool {
    state.cookies.iter().any(|c| {
        c.name == "CASTGC" && active(c) && crate::cookie_applies_to_host(c, "pass.neu.edu.cn")
    })
}
fn current_campus(state: &StoredState) -> Option<bool> {
    state
        .campus_probed
        .and_then(|(at, reachable)| (chrono::Utc::now().timestamp() - at < 30).then_some(reachable))
}
async fn probe_campus() -> bool {
    let Ok(client) = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(3))
        .build()
    else {
        return false;
    };
    for target in ["http://ecard.neu.edu.cn/", "https://jwxt.neu.edu.cn/"] {
        if let Ok(response) = client.get(target).send().await {
            if response.status().is_redirection() {
                if let Some(loc) = response
                    .headers()
                    .get(header::LOCATION)
                    .and_then(|v| v.to_str().ok())
                {
                    if Url::parse(target)
                        .ok()
                        .and_then(|u| u.join(loc).ok())
                        .is_some_and(|u| {
                            u.host_str().is_some_and(|h| {
                                h.ends_with(".neu.edu.cn") && h != "webvpn.neu.edu.cn"
                            })
                        })
                    {
                        return true;
                    }
                }
            } else if response.status().is_success() {
                if let Ok(body) = response.text().await {
                    if ["教务", "强智", "一卡通", "校园卡", "jwapp"]
                        .iter()
                        .any(|x| body.contains(x))
                    {
                        return true;
                    }
                }
            }
        }
    }
    false
}
fn client() -> Result<Client, String> {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client.clone());
    }
    let client = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(12))
        .pool_idle_timeout(Duration::from_secs(30))
        .pool_max_idle_per_host(4)
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) NEUPortal-Tauri/0.1")
        .build()
        .map_err(|e| e.to_string())?;
    // Failed initialization remains retryable; racing successful callers use the winning pool.
    let _ = CLIENT.set(client);
    Ok(CLIENT
        .get()
        .expect("successful HTTP client initialization")
        .clone())
}
fn vpn_auth_redirect_allowed(url: &Url) -> bool {
    authorized(url)
        && ["pass.neu.edu.cn", "webvpn.neu.edu.cn"].contains(&url.host_str().unwrap_or(""))
}
async fn exchange_vpn(state: &mut StoredState) -> Result<(), String> {
    if has_ticket(state) {
        return Ok(());
    }
    if !has_cas(state) {
        return Err("校外访问需先完成统一身份认证".into());
    }
    if crate::offline_smoke_enabled() {
        return Err("离线 smoke 已禁用WebVPN换票".into());
    }
    let client = client()?;
    let mut current=Url::parse("https://pass.neu.edu.cn/tpass/login?service=https%3A%2F%2Fwebvpn.neu.edu.cn%2Flogin%3Fcas_login%3Dtrue").unwrap();
    for _ in 0..8 {
        let mut req = client.get(current.clone());
        if !state.user_agent.is_empty() {
            req = req.header(header::USER_AGENT, state.user_agent.as_str());
        }
        if let Some(c) = cookie_header_for_url(state, &current) {
            req = req.header(header::COOKIE, c)
        }
        let response = req
            .send()
            .await
            .map_err(|_| "WebVPN换票连接失败".to_string())?;
        let at = response.url().clone();
        let status = response.status();
        for value in response.headers().get_all(header::SET_COOKIE) {
            if let Ok(raw) = value.to_str() {
                store_cookie(state, &at, raw)
            }
        }
        if status.is_redirection() {
            let loc = response
                .headers()
                .get(header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or("WebVPN认证跳转缺少目标")?;
            current = at.join(loc).map_err(|_| "WebVPN认证跳转无效")?;
            if !vpn_auth_redirect_allowed(&current) {
                return Err("WebVPN票据交换跳转到未授权域名".into());
            }
            continue;
        }
        if has_ticket(state) {
            state.vpn_on = true;
            return Ok(());
        }
        return Err("学校未返回WebVPN票据，请检查统一认证状态".into());
    }
    Err("WebVPN认证跳转过多".into())
}
pub async fn prepare_internal(state: &mut StoredState) -> Result<(), String> {
    let campus_direct = state.access_mode == "auto" && current_campus(state) == Some(true);
    if state.access_mode == "direct" || campus_direct {
        return Ok(());
    }
    if !matches!(state.access_mode.as_str(), "auto" | "webvpn") {
        return Err("网络线路设置无效".into());
    }
    if state.access_mode == "auto" {
        let reachable = match current_campus(state) {
            Some(value) => value,
            None => {
                let result = probe_campus().await;
                state.campus_probed = Some((chrono::Utc::now().timestamp(), result));
                result
            }
        };
        if reachable {
            state.portal_via_gateway = false;
            state.vpn_on = false;
            return Ok(());
        }
    }
    exchange_vpn(state).await?;
    state.vpn_on = true;
    Ok(())
}
fn direct_cookie_header(state: &StoredState, url: &Url) -> Option<String> {
    cookie_header_for_url(state, url)
}

async fn with_request_deadline<T>(
    deadline: Instant,
    operation: impl std::future::Future<Output = Result<T, String>>,
) -> Result<T, String> {
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline), operation)
        .await
        .map_err(|_| "请求总耗时超过30秒".to_string())?
}

pub async fn request(
    state: &mut StoredState,
    method: &str,
    raw_url: &str,
    body: Option<&str>,
    content_type: Option<&str>,
    referer: Option<&str>,
) -> Result<Document, String> {
    if crate::offline_smoke_enabled() {
        return Err("离线 smoke 已禁用网络请求".into());
    }
    let deadline = Instant::now() + Duration::from_secs(30);
    with_request_deadline(
        deadline,
        request_inner(state, method, raw_url, body, content_type, referer),
    )
    .await
}

async fn request_inner(
    state: &mut StoredState,
    method: &str,
    raw_url: &str,
    body: Option<&str>,
    content_type: Option<&str>,
    referer: Option<&str>,
) -> Result<Document, String> {
    let original = Url::parse(raw_url).map_err(|_| "目标地址无效")?;
    if !authorized(&original) {
        return Err("拒绝向未授权的校园或学习平台发送Cookie".into());
    }
    if internal(&original) && original.host_str() != Some("webvpn.neu.edu.cn") {
        prepare_internal(state).await?;
    }
    let should_gateway = state.access_mode == "webvpn"
        || (state.access_mode == "auto" && current_campus(state) == Some(false));
    let mut current = if internal(&original)
        && original.host_str() != Some("webvpn.neu.edu.cn")
        && should_gateway
    {
        wrap(&original)?
    } else {
        original.clone()
    };
    let client = client()?;
    let mut current_method = Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
    let mut current_body = body.map(str::to_owned);
    let mut current_content_type = content_type.map(str::to_owned);
    let mut current_referer = referer.map(str::to_owned);
    let mut gateway_retry = false;

    for _ in 0..10 {
        if !authorized(&current) {
            return Err("重定向目标不受信任，已停止".into());
        }
        let mut req = client
            .request(current_method.clone(), current.clone())
            .header(header::ACCEPT, "application/json, text/html, */*");
        if !state.user_agent.is_empty() {
            req = req.header(header::USER_AGENT, state.user_agent.as_str());
        }
        if current.path().contains("/api/") || current.path().ends_with(".do") {
            req = req.header("X-Requested-With", "XMLHttpRequest");
        }
        if let Some(cookies) = direct_cookie_header(state, &current) {
            req = req.header(header::COOKIE, cookies);
        }
        if let Some(value) = &current_referer {
            req = req.header(header::REFERER, value);
        }
        if let Some(value) = &current_content_type {
            req = req.header(header::CONTENT_TYPE, value);
        }
        if matches!(current_method, Method::POST | Method::PUT | Method::PATCH) {
            if let Some(value) = &current_body {
                req = req.body(value.clone());
            }
        }
        let response = req.send().await.map_err(|_| {
            format!(
                "无法连接{}，请检查网络与认证状态",
                current.host_str().unwrap_or("校园服务")
            )
        })?;
        let at = response.url().clone();
        let status = response.status().as_u16();
        for value in response.headers().get_all(header::SET_COOKIE) {
            if let Ok(raw) = value.to_str() {
                store_cookie(state, &at, raw);
            }
        }
        if (300..400).contains(&status) {
            let location = response
                .headers()
                .get(header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or("服务器重定向缺少目标")?;
            let mut next = at.join(location).map_err(|_| "重定向地址无效")?;
            let cross_origin = at.scheme() != next.scheme()
                || at.host_str() != next.host_str()
                || at.port_or_known_default() != next.port_or_known_default();

            if status == 303 || (matches!(status, 301 | 302) && current_method == Method::POST) {
                if current_method != Method::HEAD {
                    current_method = Method::GET;
                }
                current_body = None;
                current_content_type = None;
            } else if cross_origin
                && current_body.is_some()
                && !matches!(current_method, Method::GET | Method::HEAD)
            {
                return Err("跨域重定向要求转发请求正文，已阻止".into());
            }

            if at.host_str() == Some("personal.neu.edu.cn")
                && next.host_str() == Some("webvpn.neu.edu.cn")
                && state.access_mode == "auto"
            {
                state.portal_via_gateway = true;
                state.vpn_on = true;
            }
            if at.host_str() == Some("webvpn.neu.edu.cn") {
                state.vpn_on = true;
            }
            if internal(&next)
                && next.host_str() != Some("webvpn.neu.edu.cn")
                && (state.access_mode == "webvpn"
                    || (state.access_mode == "auto" && current_campus(state) == Some(false)))
            {
                next = wrap(&next)?;
            }
            if !authorized(&next) {
                return Err("已拦截离开校园服务域名范围的重定向".into());
            }
            current_referer = Some(at.to_string());
            current = next;
            continue;
        }

        let mut bytes = Vec::new();
        let mut response = response;
        while let Some(chunk) = response.chunk().await.map_err(|_| "读取校园服务响应失败")?
        {
            if bytes.len() + chunk.len() > MAX_BODY {
                return Err("校园服务返回内容超过2MB".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        let text = String::from_utf8_lossy(&bytes).into_owned();
        if original.host_str() == Some("personal.neu.edu.cn")
            && matches!(status, 403 | 502 | 503 | 504)
            && state.access_mode == "auto"
            && has_ticket(state)
            && !gateway_retry
        {
            state.portal_via_gateway = true;
            state.vpn_on = true;
            current = wrap(&original)?;
            current_method = Method::GET;
            current_body = None;
            current_content_type = None;
            current_referer = None;
            gateway_retry = true;
            continue;
        }
        return Ok(Document {
            status,
            url: at.to_string(),
            text,
            bytes,
        });
    }
    Err("服务器重定向次数超过上限".into())
}

pub async fn request_raw(
    state: &mut StoredState,
    method: &str,
    raw_url: &str,
    body: Option<&str>,
    content_type: Option<&str>,
    referer: Option<&str>,
    force_direct: bool,
) -> Result<Document, String> {
    let saved = state.access_mode.clone();
    if force_direct {
        state.access_mode = "direct".into()
    }
    let result = request(state, method, raw_url, body, content_type, referer).await;
    state.access_mode = saved;
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn flutter_webvpn_cfb_vector_matches() {
        let u =
            Url::parse("https://personal.neu.edu.cn/portal/schedule/frontend/default/week-list")
                .unwrap();
        let v = wrap(&u).unwrap().to_string();
        assert!(
            v.contains("62304135386136393339346365373340a0e4b62c85cb47d1bc166e66c800d19283ef83")
        );
        assert!(v.ends_with("/portal/schedule/frontend/default/week-list"))
    }
    #[test]
    fn only_listed_portal_and_platform_domains_receive_cookies() {
        assert!(authorized(
            &Url::parse("https://personal.neu.edu.cn/portal").unwrap()
        ));
        assert!(authorized(
            &Url::parse("https://www.icourse163.org/home.htm").unwrap()
        ));
        assert!(authorized(
            &Url::parse("https://mooc1.chaoxing.com/visit/courses").unwrap()
        ));
        assert!(!authorized(
            &Url::parse("https://attacker.example/login").unwrap()
        ));
        assert!(!authorized(
            &Url::parse("https://personal.neu.edu.cn.attacker.example/").unwrap()
        ))
    }
    #[test]
    fn transport_keeps_catalog_http_services_available() {
        for raw in ["http://jwxt.neu.edu.cn/", "http://ecard.neu.edu.cn/"] {
            assert!(authorized(&Url::parse(raw).unwrap()), "{raw}");
        }
    }
    #[test]
    fn transport_identity_origins_reject_nonstandard_ports() {
        for raw in [
            "https://pass.neu.edu.cn:4443/",
            "https://webvpn.neu.edu.cn:4443/",
        ] {
            assert!(!authorized(&Url::parse(raw).unwrap()), "{raw}");
        }
    }
    #[test]
    fn vpn_auth_redirects_require_https_standard_port_and_no_userinfo() {
        for raw in [
            "http://pass.neu.edu.cn/tpass/login",
            "http://webvpn.neu.edu.cn/login",
            "https://webvpn.neu.edu.cn:4443/login",
            "https://user:secret@pass.neu.edu.cn/tpass/login",
            "https://pass.neu.edu.cn.attacker.example/",
            "https://personal.neu.edu.cn/portal",
        ] {
            assert!(
                !vpn_auth_redirect_allowed(&Url::parse(raw).unwrap()),
                "{raw}"
            );
        }
        for raw in [
            "https://pass.neu.edu.cn/tpass/login",
            "https://webvpn.neu.edu.cn/login?cas_login=true",
        ] {
            assert!(
                vpn_auth_redirect_allowed(&Url::parse(raw).unwrap()),
                "{raw}"
            );
        }
    }
    #[test]
    fn vpn_wrapping_cannot_launder_rejected_redirects() {
        for raw in [
            "http://pass.neu.edu.cn/tpass/login",
            "https://user:secret@jwxt.neu.edu.cn/",
            "https://jwxt.neu.edu.cn:4443/",
            "ftp://jwxt.neu.edu.cn/",
            "https://attacker.example/",
        ] {
            assert!(wrap(&Url::parse(raw).unwrap()).is_err(), "{raw}");
        }
        let wrapped = wrap(&Url::parse("http://jwxt.neu.edu.cn/path?q=1#part").unwrap()).unwrap();
        assert_eq!(wrap(&wrapped).unwrap(), wrapped);
        assert_eq!(wrapped.query(), Some("q=1"));
        assert_eq!(wrapped.fragment(), Some("part"));
    }
    #[test]
    fn browser_routes_roundtrip_and_follow_selected_access_mode() {
        for raw in [
            "http://jwxt.neu.edu.cn/path?q=%E4%B8%AD#part",
            "http://210.30.202.96:8080/a",
            "https://personal.neu.edu.cn/portal",
        ] {
            let direct = Url::parse(raw).unwrap();
            let wrapped = wrap(&direct).unwrap();
            assert_eq!(browser_target(&wrapped).unwrap(), direct);
            let mut state = StoredState {
                access_mode: "direct".into(),
                ..Default::default()
            };
            assert_eq!(browser_route(&state, &wrapped).unwrap(), direct);
            state.access_mode = "webvpn".into();
            assert_eq!(browser_route(&state, &direct).unwrap(), wrapped);
            state.access_mode = "auto".into();
            assert_eq!(browser_route(&state, &direct).unwrap(), direct);
            state.campus_probed = Some((chrono::Utc::now().timestamp(), false));
            assert_eq!(
                browser_route(&state, &direct).unwrap(),
                if direct.host_str() == Some("personal.neu.edu.cn") {
                    direct.clone()
                } else {
                    wrapped.clone()
                }
            );
            state.portal_via_gateway = true;
            assert_eq!(browser_route(&state, &direct).unwrap(), wrapped);
        }
        let state = StoredState {
            access_mode: "webvpn".into(),
            ..Default::default()
        };
        for raw in [
            "https://pass.neu.edu.cn/tpass/login",
            "https://www.icourse163.org/",
            "https://mooc1.chaoxing.com/",
            "https://webvpn.neu.edu.cn/login",
        ] {
            let direct = Url::parse(raw).unwrap();
            assert_eq!(browser_route(&state, &direct).unwrap(), direct);
        }
        assert!(
            browser_target(&Url::parse("https://webvpn.neu.edu.cn/http/abcd/path").unwrap())
                .is_err()
        );
    }
    #[test]
    fn repeated_clients_reuse_connections_without_retaining_request_identity() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        fn run(shared: bool) -> usize {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            listener.set_nonblocking(true).unwrap();
            let endpoint = format!("http://{}/pool", listener.local_addr().unwrap());
            let server = std::thread::spawn(move || {
                let deadline = Instant::now() + Duration::from_secs(10);
                let mut connections = 0;
                let mut requests = Vec::new();
                while requests.len() < 2 && Instant::now() < deadline {
                    let (mut stream, _) = match listener.accept() {
                        Ok(connection) => connection,
                        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(1));
                            continue;
                        }
                        Err(error) => panic!("fixture accept: {error}"),
                    };
                    connections += 1;
                    // Windows accepted sockets inherit the listener's nonblocking mode.
                    stream.set_nonblocking(false).unwrap();
                    stream
                        .set_read_timeout(Some(Duration::from_secs(3)))
                        .unwrap();
                    stream
                        .set_write_timeout(Some(Duration::from_secs(3)))
                        .unwrap();
                    while requests.len() < 2 {
                        let mut headers = Vec::new();
                        while !headers.ends_with(b"\r\n\r\n") && headers.len() < 8192 {
                            let mut byte = [0];
                            match stream.read(&mut byte) {
                                Ok(1) => headers.push(byte[0]),
                                _ => break,
                            }
                        }
                        if !headers.ends_with(b"\r\n\r\n") {
                            break;
                        }
                        requests.push(String::from_utf8(headers).unwrap().to_lowercase());
                        stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nSet-Cookie: POOL_SERVER=must-not-stick; Path=/\r\n\r\nok").unwrap();
                    }
                }
                (connections, requests)
            });
            tauri::async_runtime::block_on(async {
                for identity in ["pool-a", "pool-b"] {
                    let client = if shared {
                        client().unwrap()
                    } else {
                        Client::builder()
                            .redirect(Policy::none())
                            .timeout(Duration::from_secs(12))
                            .build()
                            .unwrap()
                    };
                    let text = client
                        .get(&endpoint)
                        .header(header::USER_AGENT, identity)
                        .header(header::COOKIE, format!("fixture={identity}"))
                        .send()
                        .await
                        .unwrap()
                        .text()
                        .await
                        .unwrap();
                    assert_eq!(text, "ok");
                }
            });
            let (connections, requests) = server.join().unwrap();
            assert_eq!(requests.len(), 2);

            assert!(requests[0].contains("\r\nuser-agent: pool-a\r\n"));
            assert!(requests[1].contains("\r\nuser-agent: pool-b\r\n"));
            assert!(requests[0].contains("\r\ncookie: fixture=pool-a\r\n"));
            assert!(requests[1].contains("\r\ncookie: fixture=pool-b\r\n"));
            assert!(requests
                .iter()
                .all(|headers| !headers.contains("must-not-stick")));
            connections
        }
        let fresh_connections = run(false);
        let pooled_connections = run(true);
        assert_eq!(
            fresh_connections, 2,
            "a new client per call cannot reuse the prior pool"
        );
        assert_eq!(
            pooled_connections, 1,
            "successive business calls should reuse the same keep-alive connection"
        );
        println!("HTTP_POOL fresh_connections={fresh_connections} pooled_connections={pooled_connections} requests_per_case=2 request_identity_isolated=true");
    }
    #[test]
    fn absolute_request_deadline_cancels_the_whole_operation() {
        use std::sync::atomic::{AtomicBool, Ordering};
        struct DropFlag<'a>(&'a AtomicBool);
        impl Drop for DropFlag<'_> {
            fn drop(&mut self) {
                self.0.store(true, Ordering::SeqCst);
            }
        }
        let cancelled = AtomicBool::new(false);
        let pending = async {
            let _guard = DropFlag(&cancelled);
            std::future::pending::<Result<(), String>>().await
        };
        let result = tauri::async_runtime::block_on(with_request_deadline(
            Instant::now() + Duration::from_millis(20),
            pending,
        ));
        assert_eq!(result, Err("请求总耗时超过30秒".into()));
        assert!(
            cancelled.load(Ordering::SeqCst),
            "deadline must cancel the pending request future"
        );
    }

    #[test]
    fn secure_session_is_independent_of_network_probe_age() {
        let state = StoredState::default();
        assert_eq!(current_campus(&state), None)
    }
}
