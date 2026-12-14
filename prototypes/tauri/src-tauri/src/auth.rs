use crate::session_recovery::{bound, classify, Reply};
use crate::transport::Document;
use base64::{engine::general_purpose::STANDARD, Engine};
use rand::rngs::OsRng;
use regex::Regex;
use rsa::{pkcs1v15::Pkcs1v15Encrypt, BigUint, RsaPublicKey};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const CAS: &str = "https://pass.neu.edu.cn/tpass/login?service=https%3A%2F%2Fpersonal.neu.edu.cn%2Fportal%2Fmanage%2Fcommon%2Fcas_login%2F1%3Fredirect%3Dhttps%253A%252F%252Fpersonal.neu.edu.cn%252Fportal";
const MODULUS: &str = "009e3036f032ca5d9cf16ca9a8f7fd569152dfd66afec2d2d72d7b7ab02e168810adb1bcc5e5ec26ec0459780752de266daa560f9fa21c5283b0e361fc9c02bfb5f15c21be9d6752b46ad9f4537f6858218fcd8b8ab4b25e32e3598835d5b805eda23adc90e8cb5bd0778149da3462ee231d1f61eeba974a3d5a35367062cd6507e2231b36874d33d4403d21d4a7571895416483fa5b0fdc96578764d3dbcee56b8638eb4dd240d2932bf42f5df72671cc1311dd485ba1f01b10fa42b9089c18878ac296c66bde37b50349a41167f27dec6d180b7da90f7f164f9de2cd778ad29fe453f5f7ed53f9e79ba6d7055616f3c8b9cf48ee030fd7e86ae5af97e9cfbeb5";

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Credentials {
    pub username: String,
    pub password: String,
}

fn cas_encrypt(value: &str) -> Result<String, String> {
    let n = BigUint::parse_bytes(MODULUS.as_bytes(), 16).ok_or("CAS公钥格式无效")?;
    let key = RsaPublicKey::new(n, BigUint::from(65537u32)).map_err(|_| "CAS公钥初始化失败")?;
    key.encrypt(&mut OsRng, Pkcs1v15Encrypt, value.as_bytes())
        .map(|data| STANDARD.encode(data))
        .map_err(|_| "密码加密失败".into())
}
fn form_encode(fields: &[(&str, String)]) -> String {
    fields
        .iter()
        .map(|(k, v)| {
            format!(
                "{}={}",
                url::form_urlencoded::byte_serialize(k.as_bytes()).collect::<String>(),
                url::form_urlencoded::byte_serialize(v.as_bytes()).collect::<String>()
            )
        })
        .collect::<Vec<_>>()
        .join("&")
}
fn decode(value: &str) -> String {
    value
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}
fn html_value(html: &str, name: &str) -> Option<String> {
    let tags = Regex::new(r"(?is)<input\b[^>]*>").ok()?;
    let attrs =
        Regex::new(r#"(?is)\b([a-z_:][a-z0-9_:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))"#)
            .ok()?;
    for tag in tags.find_iter(html) {
        let mut named = false;
        let mut value = None;
        for c in attrs.captures_iter(tag.as_str()) {
            let key = c.get(1)?.as_str();
            let val = c
                .get(2)
                .or_else(|| c.get(3))
                .or_else(|| c.get(4))
                .map(|v| v.as_str())
                .unwrap_or_default();
            if key.eq_ignore_ascii_case("name") && val == name {
                named = true;
            }
            if key.eq_ignore_ascii_case("value") {
                value = Some(decode(val));
            }
        }
        if named {
            return value;
        }
    }
    None
}
fn error_message(html: &str) -> Option<String> {
    let block = Regex::new(r#"(?is)<(?:span|div|p)[^>]*id=["'](?:errormsg|msg|msg_i18n)["'][^>]*>(.*?)</(?:span|div|p)>"#).ok()?;
    let tags = Regex::new(r"(?s)<[^>]+>").ok()?;
    block
        .captures(html)
        .map(|c| decode(&tags.replace_all(&c[1], "")).trim().to_string())
        .filter(|s| !s.is_empty() && !s.contains("null"))
}
// Decode only trusted gateway routes using the existing WebVPN allowlist.
fn reply(doc: &Document) -> Reply {
    let Ok(url) = url::Url::parse(&doc.url) else {
        return Reply::Unknown;
    };
    let Ok(target) = crate::transport::browser_target(&url) else {
        return Reply::Unknown;
    };
    classify(doc.status, target.as_str(), &doc.text)
}

fn user_from_html(html: &str) -> Option<crate::Profile> {
    crate::profile_from_html(html)
}
async fn finish_profile(state: &mut crate::StoredState) -> Result<crate::Profile, String> {
    for url in [
        "https://personal.neu.edu.cn/portal",
        "https://personal.neu.edu.cn/portal/index",
    ] {
        let doc = crate::transport::request_raw(state, "GET", url, None, None, None, false).await?;
        if reply(&doc) != Reply::Portal {
            return Err("门户暂未返回可核验的个人资料".into());
        }
        if let Some(profile) =
            user_from_html(&doc.text).filter(|p| !p.name.is_empty() || !p.xgh.is_empty())
        {
            return Ok(profile);
        }
    }
    Err("登录已完成，但无法读取个人资料".into())
}

async fn submit_password(
    state: &mut crate::StoredState,
    username: &str,
    password: &str,
    page: &Document,
    renewal: Option<u64>,
) -> Result<Document, String> {
    let lt = html_value(&page.text, "lt").ok_or("统一认证页未返回lt")?;
    let execution = html_value(&page.text, "execution").ok_or("统一认证页未返回execution")?;
    let cipher = cas_encrypt(&format!("{username}{password}"))?;
    let form = form_encode(&[
        ("rsa", cipher),
        ("ul", username.encode_utf16().count().to_string()),
        ("pl", password.encode_utf16().count().to_string()),
        ("lt", lt),
        ("execution", execution),
        ("_eventId", "submit".into()),
    ]);
    if let Some(revision) = renewal {
        crate::reserve_renewal(revision)?;
    }
    crate::transport::request_raw(
        state,
        "POST",
        CAS,
        Some(&form),
        Some("application/x-www-form-urlencoded; charset=UTF-8"),
        Some(CAS),
        true,
    )
    .await
}

pub async fn password(
    state: &mut crate::StoredState,
    username: &str,
    password: &str,
    remember: bool,
) -> Result<Value, String> {
    let username = username
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>();
    if username.is_empty() || password.is_empty() {
        return Err("学号/工号或密码不能为空".into());
    }
    state.cookies.clear();
    state.profile = None;
    state.second_auth = None;
    state.credentials = None;
    let page = crate::transport::request_raw(state, "GET", CAS, None, None, None, true).await?;
    let doc = submit_password(state, &username, password, &page, None).await?;
    if doc.url.contains("pass.neu.edu.cn") || doc.url.contains("/tpass/login") {
        if doc.text.contains("second_auth_form") || doc.text.contains("当前设备需进行身份验证")
        {
            state.second_auth =
                Some(html_value(&doc.text, "execution").unwrap_or_else(|| "e1s2".into()));
            if remember {
                state.credentials = Some(Credentials {
                    username,
                    password: password.into(),
                });
            }
            return Ok(json!({"requiresSecondAuth":true,"message":"需要短信二次认证"}));
        }
        return Err(error_message(&doc.text).unwrap_or_else(|| "账号或密码错误".into()));
    }
    let profile = user_from_html(&doc.text).map_or_else(|| None, Some);
    let profile = match profile {
        Some(p) => p,
        None => finish_profile(state).await?,
    };
    state.profile = Some(profile.clone());
    if remember && profile.xgh == username {
        state.credentials = Some(Credentials {
            username,
            password: password.into(),
        });
    }
    Ok(
        json!({"requiresSecondAuth":false,"profile":profile,"hasSession":state.cookies.iter().any(crate::is_auth_cookie)}),
    )
}

pub async fn captcha(state: &mut crate::StoredState) -> Result<String, String> {
    if state.second_auth.is_none() {
        return Err("当前没有待验证的登录，请先登录".into());
    }
    let url = format!(
        "https://pass.neu.edu.cn/tpass/code?_={}",
        chrono::Utc::now().timestamp_millis()
    );
    let doc = crate::transport::request_raw(state, "GET", &url, None, None, None, true).await?;
    if doc.status != 200 || doc.bytes.is_empty() {
        return Err("图形码获取失败，请重试".into());
    }
    Ok(STANDARD.encode(doc.bytes))
}
pub async fn request_sms(state: &mut crate::StoredState, code: &str) -> Result<(), String> {
    if state.second_auth.is_none() {
        return Err("当前没有待验证的登录，请先登录".into());
    }
    let body = form_encode(&[("code", code.into()), ("method", "mobile".into())]);
    let doc = crate::transport::request_raw(
        state,
        "POST",
        "https://pass.neu.edu.cn/tpass/secondAuthCode",
        Some(&body),
        Some("application/x-www-form-urlencoded; charset=UTF-8"),
        Some(CAS),
        true,
    )
    .await?;
    if doc.status != 200
        || doc.text.to_lowercase().contains("false")
        || doc.text.contains("验证码错误")
        || doc.text.contains("失败")
    {
        return Err("短信发送失败：请检查图形码是否正确后重试".into());
    }
    Ok(())
}
pub async fn submit_sms(
    state: &mut crate::StoredState,
    code: &str,
    remember: bool,
) -> Result<Value, String> {
    let execution = state
        .second_auth
        .clone()
        .ok_or("当前没有待验证的登录，请先登录")?;
    let body = form_encode(&[
        ("execution", execution.clone()),
        ("RelayState", execution),
        ("_eventId", "submit".into()),
        ("scendAuthCode", code.into()),
    ]);
    let doc = crate::transport::request_raw(
        state,
        "POST",
        CAS,
        Some(&body),
        Some("application/x-www-form-urlencoded; charset=UTF-8"),
        Some(CAS),
        true,
    )
    .await?;
    if doc.url.contains("pass.neu.edu.cn") || doc.url.contains("/tpass/login") {
        if doc.text.contains("second_auth_form") || doc.text.contains("当前设备需进行身份验证")
        {
            state.second_auth = Some(
                html_value(&doc.text, "execution")
                    .unwrap_or_else(|| state.second_auth.clone().unwrap_or_default()),
            );
            return Err("短信验证码不正确，请重新输入".into());
        }
        return Err(error_message(&doc.text).unwrap_or_else(|| "二次认证失败，请重新登录".into()));
    }
    state.second_auth = None;
    let profile = match user_from_html(&doc.text) {
        Some(p) => p,
        None => finish_profile(state).await?,
    };
    state.profile = Some(profile.clone());
    if !remember || !can_renew(state) {
        state.credentials = None;
    }
    Ok(json!({"profile":profile,"hasSession":state.cookies.iter().any(crate::is_auth_cookie)}))
}

/// Never infer ownership from the editable data document or an email address.
/// The native profile is set on confirmed login, not on password submission.
pub(crate) fn can_renew(state: &crate::StoredState) -> bool {
    state
        .profile
        .as_ref()
        .zip(state.credentials.as_ref())
        .is_some_and(|(p, c)| {
            bound(
                &p.xgh,
                &c.username,
                !c.password.is_empty(),
                state.second_auth.is_some(),
            )
        })
}

const MANUAL: &str = "校园会话已过期，请在学校官方认证页重新登录。";
const CHALLENGE: &str = "学校要求验证码或二次认证，请在学校官方认证页完成验证。";

/// Work entirely on a scratch snapshot. Errors (including timeouts) are never
/// persisted. A definitive rejection instead revokes automatic resubmission;
/// retain the encrypted account cache for a future verified same-account login.
pub async fn refresh(
    state: &mut crate::StoredState,
    revision: u64,
) -> Result<Option<&'static str>, String> {
    if state.second_auth.is_some() {
        return Err(CHALLENGE.into());
    }
    let has_ticket = state.cookies.iter().any(crate::is_auth_cookie);
    if !has_ticket && !can_renew(state) {
        return Err(MANUAL.into());
    }
    let previous = state.profile.clone();
    let probe = crate::transport::request_raw(
        state,
        "GET",
        crate::PORTAL_HOME_URL,
        None,
        None,
        None,
        false,
    )
    .await?;
    let mut renewed = false;
    let doc = match reply(&probe) {
        Reply::Portal => probe,
        Reply::Unknown => return Err("门户暂时无法验活，已保留本机会话。".into()),
        Reply::Interactive => return Ok(Some(CHALLENGE)),
        Reply::Login => {
            if !can_renew(state) {
                return Ok(Some(MANUAL));
            }
            let credentials = state.credentials.take().ok_or(MANUAL)?;
            state.cookies.clear();
            let page =
                crate::transport::request_raw(state, "GET", CAS, None, None, None, true).await?;
            match reply(&page) {
                Reply::Interactive => return Ok(Some(CHALLENGE)),
                Reply::Login if page.status == 200 => (),
                _ => return Err("统一认证暂时不可用，已保留本机会话。".into()),
            }
            let result = submit_password(
                state,
                &credentials.username,
                &credentials.password,
                &page,
                Some(revision),
            )
            .await?;
            match reply(&result) {
                Reply::Interactive => return Ok(Some(CHALLENGE)),
                Reply::Login => return Ok(Some(MANUAL)),
                Reply::Unknown => return Err("统一认证响应异常，已保留本机会话。".into()),
                Reply::Portal => (),
            }
            state.credentials = Some(credentials);
            renewed = true;
            result
        }
    };
    let profile = match user_from_html(&doc.text) {
        Some(p) => p,
        None => finish_profile(state).await?,
    };
    if !state.cookies.iter().any(crate::is_auth_cookie)
        || (profile.uid.is_empty() && profile.xgh.is_empty())
    {
        return Err("未取得可核验的校园会话，请在学校官方认证页完成登录。".into());
    }
    if let Some(old) = &previous {
        if !crate::same_profile_account(old, &profile)
            || ((!has_ticket || renewed || !profile.xgh.is_empty())
                && !old.xgh.is_empty()
                && profile.xgh != old.xgh)
        {
            return Ok(Some(
                "返回的校园身份与本机保存的账户不一致，请在学校官方认证页重新登录。",
            ));
        }
    }
    state.profile = Some(profile);
    if !crate::retain_verified_account_data(state, previous.as_ref()) || !can_renew(state) {
        state.credentials = None;
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_wrapped_campus_auth_targets_confirm_expiry() {
        for (target, expected) in [
            ("https://personal.neu.edu.cn/portal", Reply::Login),
            (CAS, Reply::Login),
            ("https://jwxt.neu.edu.cn/unrelated", Reply::Unknown),
        ] {
            let url = crate::transport::wrap(&url::Url::parse(target).unwrap())
                .unwrap()
                .to_string();
            let doc = Document {
                status: 401,
                url,
                text: String::new(),
                bytes: vec![],
            };
            assert_eq!(reply(&doc), expected);
        }
    }
    #[test]
    fn rsa_form_and_cas_fields() {
        assert!(cas_encrypt("20260042test-secret").unwrap().len() > 300);
        assert!(form_encode(&[("a b", "x&y".into())]).contains("a+b=x%26y"));
        assert_eq!(
            html_value(
                r#"<input value='e1s2' type="hidden" name="execution">"#,
                "execution"
            )
            .as_deref(),
            Some("e1s2")
        );
        assert_eq!(
            html_value(r#"<input name='lt' value="abc&amp;d">"#, "lt").as_deref(),
            Some("abc&d")
        );
        assert_eq!(html_value("<input name='execution'>", "execution"), None);
    }
    #[test]
    fn profile_uses_robust_parser() {
        let html = r#"<script>window.userInfoDSL = {"uid":"u1","name":"测","xgh":"42","identity":"学生","depart":"学院","email":"a@b","avatar":""};</script>"#;
        let user = user_from_html(html).unwrap();
        assert_eq!(user.name, "测");
        assert_eq!(user.xgh, "42");
    }
}
