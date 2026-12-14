mod account_data;
#[cfg(target_os = "android")]
mod android_tls;
mod auth;
mod browser_data;
#[cfg_attr(not(mobile), allow(dead_code))]
mod mobile_session;
mod portal;
mod session_recovery;
mod transport;

#[cfg(mobile)]
use mobile_session::{
    capture_login_state, clear_local_session, close_service_window, get_system_accent,
    load_local_state, open_cas_login, open_service,
};

use account_data::{durable_non_account_data, merge_dashboard_data, merge_user_mutable_data};
use std::collections::HashMap;
#[cfg(test)]
use std::collections::HashSet;
#[cfg(not(mobile))]
use std::{fs, io::Write, path::PathBuf};
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};

use cookie::Cookie;
use reqwest::{redirect::Policy, Client};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[cfg(not(mobile))]
use tauri::{
    webview::{PageLoadEvent, WebviewWindowBuilder},
    Manager, WebviewUrl,
};
use tauri::{AppHandle, WebviewWindow, Wry};
use url::Url;

pub(crate) const CAS_LOGIN_URL: &str = "https://pass.neu.edu.cn/tpass/login?service=https%3A%2F%2Fpersonal.neu.edu.cn%2Fportal%2Fmanage%2Fcommon%2Fcas_login%2F1%3Fredirect%3Dhttps%253A%252F%252Fpersonal.neu.edu.cn%252Fportal";
const PORTAL_HOME_URL: &str = "https://personal.neu.edu.cn/portal";
#[cfg(not(mobile))]
const SERVICE_TOOLBAR_SCRIPT: &str = r#"(() => {
  if (document.querySelector('neu-tauri-service-toolbar')) return;
  const host = document.createElement('neu-tauri-service-toolbar');
  host.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;display:block';
  const root = host.attachShadow({mode:'closed'});
  root.innerHTML = `<style>
    :host { all: initial; font-family: system-ui, sans-serif; }
    .bar { display:flex; align-items:center; gap:4px; padding:5px; border:1px solid rgba(40,55,75,.2); border-radius:9px; background:rgba(255,255,255,.94); box-shadow:0 5px 22px rgba(0,0,0,.18); backdrop-filter:blur(12px); }
    button { width:30px; height:30px; padding:0; border:0; border-radius:6px; background:transparent; color:#24324a; cursor:pointer; font:600 17px/1 system-ui,sans-serif; }
    button:hover { background:#e8eef9; } button:focus-visible { outline:2px solid #3553a2; outline-offset:1px; }
    .close { color:#9b3e4e; } .label { max-width:180px; padding:0 6px; overflow:hidden; color:#536176; font:11px/30px system-ui,sans-serif; text-overflow:ellipsis; white-space:nowrap; }
  </style><div class="bar" role="toolbar" aria-label="校园服务浏览器工具"><span class="label">校园服务</span><button data-action="back" title="后退" aria-label="后退">‹</button><button data-action="forward" title="前进" aria-label="前进">›</button><button data-action="reload" title="重新加载" aria-label="重新加载">↻</button><button data-action="copy" title="复制当前链接" aria-label="复制当前链接">⧉</button><button data-action="external" title="用系统浏览器打开" aria-label="用系统浏览器打开">↗</button><button class="close" data-action="close" title="关闭服务窗口" aria-label="关闭服务窗口">×</button></div>`;
  const bar = root.querySelector('.bar');
  const copy = async () => { try { await navigator.clipboard.writeText(location.href); } catch (_) { const area=document.createElement('textarea'); area.value=location.href; area.style.position='fixed'; area.style.opacity='0'; document.body.append(area); area.select(); document.execCommand('copy'); area.remove(); } };
  const close = () => { location.href='neu-portal-action://close'; };
  const external = () => { location.href='neu-portal-action://external?url='+encodeURIComponent(location.href); };
  bar.addEventListener('click', event => { const button=event.target.closest('button'); if (!button) return; switch(button.dataset.action) { case 'back': history.back(); break; case 'forward': history.forward(); break; case 'reload': location.reload(); break; case 'copy': void copy(); break; case 'external': external(); break; case 'close': close(); break; } });
  document.documentElement.append(host);
})()"#;
#[cfg(not(mobile))]
#[derive(Debug, PartialEq, Eq)]
enum ServiceToolbarAction {
    Close,
    OpenExternal(Url),
}

#[cfg(not(mobile))]
fn service_toolbar_action(url: &Url) -> Option<ServiceToolbarAction> {
    if url.scheme() != "neu-portal-action" {
        return None;
    }
    match url.host_str()? {
        "close" => Some(ServiceToolbarAction::Close),
        "external" => {
            let raw = url
                .query_pairs()
                .find_map(|(key, value)| (key == "url").then(|| value.into_owned()))?;
            let target = Url::parse(&raw).ok()?;
            is_allowed_service_url(target.as_str())
                .then_some(ServiceToolbarAction::OpenExternal(target))
        }
        _ => None,
    }
}

#[cfg(all(not(mobile), target_os = "windows"))]
fn open_external_service(url: &Url) -> Result<(), String> {
    std::process::Command::new("rundll32.exe")
        .args(["url.dll,FileProtocolHandler", url.as_str()])
        .spawn()
        .map(|_| ())
        .map_err(|_| "无法启动系统浏览器".to_string())
}

#[cfg(all(not(mobile), target_os = "macos"))]
fn open_external_service(url: &Url) -> Result<(), String> {
    std::process::Command::new("open")
        .arg(url.as_str())
        .spawn()
        .map(|_| ())
        .map_err(|_| "无法启动系统浏览器".to_string())
}

#[cfg(all(not(mobile), target_os = "linux"))]
fn open_external_service(url: &Url) -> Result<(), String> {
    std::process::Command::new("xdg-open")
        .arg(url.as_str())
        .spawn()
        .map(|_| ())
        .map_err(|_| "无法启动系统浏览器".to_string())
}

#[cfg(all(
    not(mobile),
    not(any(target_os = "windows", target_os = "macos", target_os = "linux"))
))]
fn open_external_service(_url: &Url) -> Result<(), String> {
    Err("当前桌面平台不支持系统浏览器".to_string())
}

#[cfg(test)]
const SERVICE_CATALOG: &str = include_str!("../../src/services.json");
pub(crate) const MAX_SESSION_FILE_BYTES: u64 = 1_048_576;
#[cfg(debug_assertions)]
pub(crate) fn offline_smoke_enabled() -> bool {
    std::env::var("NEU_TAURI_OFFLINE_SMOKE").as_deref() == Ok("1")
}
#[cfg(not(debug_assertions))]
pub(crate) fn offline_smoke_enabled() -> bool {
    false
}
pub(crate) static SESSION_WRITE: Mutex<()> = Mutex::new(());
#[cfg(not(mobile))]
static NEXT_SERVICE_WINDOW: AtomicU64 = AtomicU64::new(1);
pub(crate) static SESSION_REVISION: AtomicU64 = AtomicU64::new(0);
static SESSION_OPERATIONS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static SESSION_CHANGES: std::sync::LazyLock<tokio::sync::watch::Sender<()>> =
    std::sync::LazyLock::new(|| tokio::sync::watch::channel(()).0);
static LAST_RENEWAL: Mutex<Option<u64>> = Mutex::new(None);

// Advancing the generation and committing a snapshot must be mutually
// exclusive. Cancel a queued or in-flight recovery before waiting for its lock.
fn begin_session_change() -> Result<u64, String> {
    let _guard = SESSION_WRITE.lock().map_err(|_| "会话保存锁不可用")?;
    let revision = SESSION_REVISION.fetch_add(1, Ordering::SeqCst) + 1;
    SESSION_CHANGES.send_replace(());
    Ok(revision)
}

fn reserve_renewal(revision: u64) -> Result<(), String> {
    let mut last = LAST_RENEWAL.lock().map_err(|_| "会话续登锁不可用")?;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("会话验活已取消".into());
    }
    if *last == Some(revision) {
        return Err("本次会话已尝试续登，请在学校官方认证页完成登录。".into());
    }
    *last = Some(revision);
    Ok(())
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub(crate) struct Profile {
    #[serde(default)]
    pub(crate) uid: String,
    #[serde(default)]
    pub(crate) name: String,
    #[serde(default)]
    pub(crate) xgh: String,
    #[serde(default)]
    pub(crate) identity: String,
    #[serde(default)]
    pub(crate) depart: String,
    #[serde(default)]
    pub(crate) email: String,
    #[serde(default)]
    pub(crate) avatar: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub(crate) struct StoredCookie {
    pub(crate) name: String,
    pub(crate) value: String,
    pub(crate) domain: Option<String>,
    pub(crate) path: String,
    pub(crate) secure: bool,
    pub(crate) http_only: bool,
    /// Domain for a host-only cookie, or the original parent domain otherwise.
    pub(crate) host_scope: String,
    #[serde(default = "host_only_default")]
    pub(crate) host_only: bool,
    #[serde(default)]
    pub(crate) expires: Option<i64>,
    #[serde(default)]
    pub(crate) same_site: Option<String>,
}

fn host_only_default() -> bool {
    true
}

pub(crate) type CookieKey = (String, Option<String>, String);

pub(crate) fn same_profile_account(left: &Profile, right: &Profile) -> bool {
    if !left.uid.is_empty() || !right.uid.is_empty() {
        return !left.uid.is_empty() && left.uid == right.uid;
    }
    !left.xgh.is_empty() && left.xgh == right.xgh
}

fn retain_verified_account_data(state: &mut StoredState, previous: Option<&Profile>) -> bool {
    let same = previous
        .zip(state.profile.as_ref())
        .is_some_and(|(old, new)| same_profile_account(old, new));
    if !same {
        state.data = durable_non_account_data(&state.data);
    }
    same
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub(crate) struct StoredState {
    pub(crate) cookies: Vec<StoredCookie>,
    pub(crate) profile: Option<Profile>,
    #[serde(default)]
    pub(crate) access_mode: String,
    #[serde(default)]
    pub(crate) portal_via_gateway: bool,
    #[serde(default)]
    pub(crate) vpn_on: bool,
    #[serde(default)]
    pub(crate) campus_probed: Option<(i64, bool)>,
    #[serde(default)]
    pub(crate) second_auth: Option<String>,
    #[serde(default)]
    pub(crate) user_agent: String,
    #[serde(default)]
    pub(crate) credentials: Option<auth::Credentials>,
    #[serde(default)]
    pub(crate) data: serde_json::Value,
    /// Runtime-only linearization stamps for cookie Set-Cookie responses.
    /// They are cloned with request forks but never persisted to disk.
    #[serde(skip)]
    pub(crate) cookie_response_revisions: HashMap<CookieKey, u64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LocalStateView {
    has_session: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    recovery: Option<Recovery>,
    profile: Option<Profile>,
    pub(crate) sync_error: Option<String>,
    data: serde_json::Value,
    access_mode: String,
    vpn_on: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Recovery {
    Pending,
    Manual,
}

impl From<&StoredState> for LocalStateView {
    fn from(state: &StoredState) -> Self {
        let has_session = state.second_auth.is_none() && state.cookies.iter().any(is_auth_cookie);
        let recovery = if has_session {
            None
        } else if auth::can_renew(state) {
            Some(Recovery::Pending)
        } else if state.profile.is_some()
            || state.credentials.is_some()
            || state.second_auth.is_some()
        {
            Some(Recovery::Manual)
        } else {
            None
        };
        Self {
            has_session,
            recovery,
            profile: if has_session {
                state.profile.clone()
            } else {
                None
            },
            sync_error: None,
            data: if has_session {
                state.data.clone()
            } else {
                durable_non_account_data(&state.data)
            },
            access_mode: if state.access_mode.is_empty() {
                "auto".into()
            } else {
                state.access_mode.clone()
            },
            vpn_on: state.vpn_on,
        }
    }
}

pub(crate) fn trusted_local_main(window: &WebviewWindow<Wry>) -> Result<(), String> {
    if window.label() != "main" {
        return Err("此操作仅允许本地应用主窗口调用".into());
    }
    let url = window
        .url()
        .map_err(|_| "无法验证应用窗口来源".to_string())?;
    let trusted = match (url.scheme(), url.host_str(), url.port()) {
        ("tauri", Some("localhost"), _) => true,
        ("http", Some("tauri.localhost"), _) => true,
        ("http", Some("localhost" | "127.0.0.1"), Some(1420)) => cfg!(debug_assertions),
        _ => false,
    };
    if trusted {
        Ok(())
    } else {
        Err("拒绝来自非本地窗口的调用".into())
    }
}

fn is_neu_host(host: &str) -> bool {
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    host == "neu.edu.cn" || host.ends_with(".neu.edu.cn")
}

pub(crate) fn cookie_domain_allowed(host: &str) -> bool {
    is_neu_host(host)
        || ["icourse163.org", "chaoxing.com"]
            .iter()
            .any(|root| host == *root || host.ends_with(&format!(".{root}")))
}

pub(crate) fn cookie_is_current(cookie: &StoredCookie) -> bool {
    cookie
        .expires
        .is_none_or(|expiry| expiry > cookie::time::OffsetDateTime::now_utc().unix_timestamp())
}

pub(crate) fn is_auth_cookie(cookie: &StoredCookie) -> bool {
    match cookie.name.as_str() {
        "CASTGC" => cookie_applies_to_host(cookie, "pass.neu.edu.cn"),
        "SESS_ID" => cookie_applies_to_host(cookie, "personal.neu.edu.cn"),
        "wengine_vpn_ticket" => cookie_applies_to_host(cookie, "webvpn.neu.edu.cn"),
        _ => false,
    }
}

pub(crate) fn cookie_applies_to_host(cookie: &StoredCookie, host: &str) -> bool {
    if !cookie_domain_allowed(host) || !cookie_is_current(cookie) {
        return false;
    }
    let domain = cookie
        .domain
        .as_deref()
        .unwrap_or(&cookie.host_scope)
        .trim_start_matches('.')
        .to_ascii_lowercase();
    cookie_domain_allowed(&domain)
        && if cookie.host_only {
            host == cookie.host_scope && host == domain
        } else {
            host == domain || host.ends_with(&format!(".{domain}"))
        }
}

fn cookie_matches_url(cookie: &StoredCookie, url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    let path = &cookie.path;
    cookie_applies_to_host(cookie, host)
        && (!cookie.secure || url.scheme() == "https")
        && (url.path() == path
            || (url.path().starts_with(path)
                && (path.ends_with('/') || url.path().as_bytes().get(path.len()) == Some(&b'/'))))
}

pub(crate) fn cookie_header_for_url(state: &StoredState, url: &Url) -> Option<String> {
    let mut cookies: Vec<_> = state
        .cookies
        .iter()
        .filter(|c| cookie_matches_url(c, url))
        .collect();
    cookies.sort_by_key(|c| std::cmp::Reverse(c.path.len()));
    let pairs: Vec<String> = cookies
        .into_iter()
        .filter(|cookie| {
            !cookie.name.is_empty()
                && cookie
                    .name
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b))
                && !cookie
                    .value
                    .bytes()
                    .any(|b| b == b';' || b == b'\r' || b == b'\n' || b < 0x20)
        })
        .map(|cookie| format!("{}={}", cookie.name, cookie.value))
        .collect();
    (!pairs.is_empty()).then(|| pairs.join("; "))
}

static COOKIE_RESPONSE_REVISION: AtomicU64 = AtomicU64::new(0);

pub(crate) fn mark_cookie_response(state: &mut StoredState, key: CookieKey) {
    let revision = COOKIE_RESPONSE_REVISION.fetch_add(1, Ordering::SeqCst) + 1;
    state.cookie_response_revisions.insert(key, revision);
}

pub(crate) fn absorb_response_cookie(state: &mut StoredState, origin: &Url, raw: &str) {
    let Ok(cookie) = Cookie::parse(raw.to_string()) else {
        return;
    };
    let Some(host) = origin.host_str() else {
        return;
    };
    let host_only = cookie.domain().is_none();
    let domain = cookie.domain().unwrap_or(host).to_ascii_lowercase();
    if !cookie_domain_allowed(&domain) || !(host == domain || host.ends_with(&format!(".{domain}")))
    {
        return;
    }
    let default_path = origin
        .path()
        .rsplit_once('/')
        .map(|(prefix, _)| if prefix.is_empty() { "/" } else { prefix })
        .unwrap_or("/");
    let path = cookie
        .path()
        .filter(|path| path.starts_with('/'))
        .unwrap_or(default_path)
        .to_string();
    let expires = cookie
        .max_age()
        .map(|age| {
            cookie::time::OffsetDateTime::now_utc()
                .saturating_add(age)
                .unix_timestamp()
        })
        .or_else(|| cookie.expires_datetime().map(|date| date.unix_timestamp()));
    let record = StoredCookie {
        name: cookie.name().into(),
        value: cookie.value().into(),
        domain: Some(domain.clone()),
        path,
        secure: cookie.secure().unwrap_or(false),
        http_only: cookie.http_only().unwrap_or(false),
        host_scope: domain,
        host_only,
        expires,
        same_site: cookie.same_site().map(|s| s.to_string()),
    };
    let key = (
        record.name.clone(),
        record.domain.clone(),
        record.path.clone(),
    );
    state.cookies.retain(|old| {
        !(old.name == record.name && old.domain == record.domain && old.path == record.path)
    });
    if cookie_is_current(&record) && !record.value.is_empty() {
        state.cookies.push(record);
    }
    mark_cookie_response(state, key);
}

fn is_trusted_portal_url(url: &Url) -> bool {
    if url.scheme() != "https"
        || url.port_or_known_default() != Some(443)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.host_str().is_none()
    {
        return false;
    }
    url.host_str().is_some_and(is_neu_host)
}

fn is_allowed_service_url(raw: &str) -> bool {
    let Ok(url) = Url::parse(raw) else {
        return false;
    };
    if !url.username().is_empty() || url.password().is_some() || url.host_str().is_none() {
        return false;
    }
    let Some(host) = url
        .host_str()
        .map(|value| value.trim_end_matches('.').to_ascii_lowercase())
    else {
        return false;
    };
    if matches!(
        host.as_str(),
        "pass.neu.edu.cn" | "personal.neu.edu.cn" | "webvpn.neu.edu.cn"
    ) && url.scheme() != "https"
    {
        return false;
    }
    let standard_port = match url.scheme() {
        "https" => url.port().is_none_or(|port| port == 443),
        "http" => url.port().is_none_or(|port| port == 80),
        _ => false,
    };
    if standard_port && is_neu_host(&host) {
        return true;
    }
    if host == "ipgw.neu.edu.cn" && url.scheme() == "http" && url.port() == Some(8800) {
        return true;
    }
    if standard_port
        && ["icourse163.org", "chaoxing.com"]
            .iter()
            .any(|root| host == *root || host.ends_with(&format!(".{root}")))
    {
        return true;
    }
    const PUBLIC_SERVICE_ROOTS: &[&str] =
        &["moe.gov.cn", "most.gov.cn", "nsfc.gov.cn", "scholar.edu.cn"];
    if standard_port
        && PUBLIC_SERVICE_ROOTS
            .iter()
            .any(|root| host == *root || host.ends_with(&format!(".{root}")))
    {
        return true;
    }
    // A small set of public-IP services is present in the original NEU catalog.
    // Exact host + HTTP port matching prevents arbitrary IP/loopback navigation.
    url.scheme() == "http"
        && matches!(
            (host.as_str(), url.port()),
            ("210.30.206.130", None)
                | ("219.216.96.91", None)
                | ("210.30.202.96", Some(8080))
                | ("219.216.96.64", None)
                | ("210.30.202.99", None)
                | ("210.30.206.223", Some(8088))
                | ("219.216.96.4", None)
                | ("210.30.200.57", None)
        )
}

#[cfg(not(mobile))]
fn session_path(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    Ok(base.join("session.dpapi"))
}

#[cfg(not(mobile))]
fn app_data_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(session_path(app)?.with_file_name("app-data.dpapi"))
}

#[cfg(not(mobile))]
fn read_app_data(app: &AppHandle) -> Result<Option<Value>, String> {
    let path = app_data_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > 512 * 1024 {
        return Err("本地应用数据文件尺寸异常".into());
    }
    let encrypted = fs::read(path).map_err(|error| error.to_string())?;
    let mut plaintext = dpapi_unprotect(&encrypted)?;
    let decoded =
        serde_json::from_slice::<Value>(&plaintext).map_err(|_| "本地应用数据无法读取".to_string());
    plaintext.fill(0);
    decoded.map(Some)
}

#[cfg(not(mobile))]
fn write_encrypted_file(path: &std::path::Path, plaintext: &[u8]) -> Result<(), String> {
    let encrypted = dpapi_protect(plaintext)?;
    let parent = path.parent().ok_or("无法确定本地数据目录")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temporary = path.with_extension("dpapi.new");
    {
        let mut file = fs::File::create(&temporary).map_err(|error| error.to_string())?;
        file.write_all(&encrypted)
            .map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
    }
    fs::rename(&temporary, path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("无法安全保存本地数据：{error}")
    })
}

#[cfg(not(mobile))]
pub(crate) fn read_state(app: &AppHandle) -> Result<StoredState, String> {
    let path = session_path(app)?;
    if !path.exists() {
        let mut state = StoredState::default();
        state.data = read_app_data(app)?.unwrap_or_else(|| json!({}));
        return Ok(state);
    }
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > MAX_SESSION_FILE_BYTES {
        return Err("本地加密会话文件尺寸异常".into());
    }
    let encrypted = fs::read(path).map_err(|error| error.to_string())?;
    let mut plaintext = dpapi_unprotect(&encrypted)?;
    let decoded = serde_json::from_slice::<StoredState>(&plaintext)
        .map_err(|_| "本地加密会话内容无法读取".to_string());
    plaintext.fill(0);
    let mut state = decoded?;
    if let Some(data) = read_app_data(app)? {
        state.data = data;
    }
    state.cookies.retain(cookie_is_current);
    if state.access_mode.is_empty() {
        state.access_mode = "auto".into();
    }
    // Keep the native account binding. LocalStateView redacts expired sessions.
    Ok(state)
}

#[cfg(not(mobile))]
fn write_state(app: &AppHandle, state: &StoredState) -> Result<(), String> {
    if state.cookies.len() > 512 {
        return Err("会话 Cookie 数量超出安全上限".into());
    }
    let mut data = serde_json::to_vec(&state.data).map_err(|error| error.to_string())?;
    if data.len() > 512 * 1024 {
        data.fill(0);
        return Err("本地应用数据超出安全上限".into());
    }
    let data_result = write_encrypted_file(&app_data_path(app)?, &data);
    data.fill(0);
    data_result?;

    let mut envelope = state.clone();
    envelope.data = Value::Null;
    let mut plaintext = serde_json::to_vec(&envelope).map_err(|error| error.to_string())?;
    if plaintext.len() > MAX_SESSION_FILE_BYTES as usize {
        plaintext.fill(0);
        return Err("会话数据超出安全上限".into());
    }
    let encrypted = dpapi_protect(&plaintext);
    plaintext.fill(0);
    let encrypted = encrypted?;
    let path = session_path(app)?;
    let parent = path.parent().ok_or("无法确定本地数据目录")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temporary = path.with_extension("dpapi.new");
    {
        let mut file = fs::File::create(&temporary).map_err(|error| error.to_string())?;
        file.write_all(&encrypted)
            .map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
    }
    fs::rename(&temporary, &path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("无法安全保存本地会话：{error}")
    })
}

#[cfg(mobile)]
pub(crate) fn read_state(app: &AppHandle) -> Result<StoredState, String> {
    mobile_session::read_native_state(app)
}

#[cfg(mobile)]
fn write_state(app: &AppHandle, state: &StoredState) -> Result<(), String> {
    mobile_session::write_native_state(app, state)
}

#[cfg(windows)]
fn dpapi_protect(plaintext: &[u8]) -> Result<Vec<u8>, String> {
    use std::ptr;
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
    };
    if plaintext.is_empty() || plaintext.len() > u32::MAX as usize {
        return Err("加密数据长度无效".into());
    }
    let input = CRYPT_INTEGER_BLOB {
        cbData: plaintext.len() as u32,
        pbData: plaintext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // DPAPI CurrentUser scope binds this session to the signed-in Windows user.
    let ok = unsafe {
        CryptProtectData(
            &input,
            ptr::null(),
            ptr::null(),
            ptr::null(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 || output.pbData.is_null() {
        return Err("Windows DPAPI 加密失败；未写入未加密会话".into());
    }
    let encrypted =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe { LocalFree(output.pbData.cast()) };
    Ok(encrypted)
}

#[cfg(all(not(windows), not(mobile)))]
fn dpapi_protect(_: &[u8]) -> Result<Vec<u8>, String> {
    Err("会话加密仅支持 Windows DPAPI；不会使用明文回退".into())
}

#[cfg(windows)]
fn dpapi_unprotect(encrypted: &[u8]) -> Result<Vec<u8>, String> {
    use std::ptr;
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    if encrypted.is_empty() || encrypted.len() > u32::MAX as usize {
        return Err("加密会话文件长度无效".into());
    }
    let input = CRYPT_INTEGER_BLOB {
        cbData: encrypted.len() as u32,
        pbData: encrypted.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let ok = unsafe {
        CryptUnprotectData(
            &input,
            ptr::null_mut(),
            ptr::null(),
            ptr::null(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 || output.pbData.is_null() {
        return Err("无法解密本地会话；请重新通过学校统一认证登录".into());
    }
    let mut plaintext =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        std::ptr::write_bytes(output.pbData, 0, output.cbData as usize);
        LocalFree(output.pbData.cast());
    }
    if plaintext.len() > MAX_SESSION_FILE_BYTES as usize {
        plaintext.fill(0);
        return Err("解密后的会话文件尺寸异常".into());
    }
    Ok(plaintext)
}

#[cfg(all(not(windows), not(mobile)))]
fn dpapi_unprotect(_: &[u8]) -> Result<Vec<u8>, String> {
    Err("会话解密仅支持 Windows DPAPI".into())
}

#[cfg(test)]
fn portal_hosts() -> Vec<String> {
    let mut hosts = HashSet::from([
        "pass.neu.edu.cn".to_string(),
        "personal.neu.edu.cn".to_string(),
    ]);
    if let Ok(services) = serde_json::from_str::<Vec<serde_json::Value>>(SERVICE_CATALOG) {
        for service in services {
            if let Some(raw) = service.get("url").and_then(|value| value.as_str()) {
                if let Ok(url) = Url::parse(raw) {
                    if let Some(host) = url.host_str().filter(|host| is_neu_host(host)) {
                        hosts.insert(host.to_string());
                    }
                }
            }
        }
    }
    let mut hosts: Vec<_> = hosts.into_iter().collect();
    hosts.sort();
    hosts
}

#[cfg(windows)]
pub(crate) fn restore_session_cookies(
    window: WebviewWindow<Wry>,
    state: StoredState,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use windows::core::{Interface, HSTRING};
    let (sender, receiver) = std::sync::mpsc::channel();
    window
        .with_webview(move |platform| {
            let result =
                (|| -> windows::core::Result<()> {
                    unsafe {
                        let manager = platform
                            .controller()
                            .CoreWebView2()?
                            .cast::<ICoreWebView2_2>()?
                            .CookieManager()?;
                        for cookie in state.cookies.iter().filter(|c| {
                            cookie_is_current(c) && cookie_domain_allowed(&c.host_scope)
                        }) {
                            let domain = cookie
                                .domain
                                .as_deref()
                                .unwrap_or(&cookie.host_scope)
                                .trim_start_matches('.');
                            let domain = if cookie.host_only {
                                domain.to_string()
                            } else {
                                format!(".{domain}")
                            };
                            let native = manager.CreateCookie(
                                &HSTRING::from(&cookie.name),
                                &HSTRING::from(&cookie.value),
                                &HSTRING::from(domain),
                                &HSTRING::from(&cookie.path),
                            )?;
                            native.SetIsSecure(cookie.secure)?;
                            native.SetIsHttpOnly(cookie.http_only)?;
                            if let Some(expiry) = cookie.expires {
                                native.SetExpires(expiry as f64)?;
                            }
                            if let Some(site) = cookie.same_site.as_deref() {
                                native.SetSameSite(match site {
                                    "Strict" => COREWEBVIEW2_COOKIE_SAME_SITE_KIND_STRICT,
                                    "None" => COREWEBVIEW2_COOKIE_SAME_SITE_KIND_NONE,
                                    _ => COREWEBVIEW2_COOKIE_SAME_SITE_KIND_LAX,
                                })?;
                            }
                            manager.AddOrUpdateCookie(&native)?;
                        }
                        Ok(())
                    }
                })();
            let _ = sender.send(result.map_err(|_| "无法恢复校园认证会话".to_string()));
        })
        .map_err(|_| "无法访问校园认证窗口".to_string())?;
    receiver
        .recv_timeout(Duration::from_secs(10))
        .map_err(|_| "校园认证窗口响应超时".to_string())?
}

#[cfg(all(not(windows), not(mobile)))]
fn restore_session_cookies(_: WebviewWindow<Wry>, _: StoredState) -> Result<(), String> {
    Err("当前会话桥仅支持 Windows".into())
}

pub(crate) fn profile_from_html(html: &str) -> Option<Profile> {
    let start = html.find("userInfoDSL")?;
    let object_start = html[start..].find('{')? + start;
    let bytes = html.as_bytes();
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    for (index, byte) in bytes.iter().enumerate().skip(object_start) {
        if escaped {
            escaped = false;
            continue;
        }
        if in_string && *byte == b'\\' {
            escaped = true;
            continue;
        }
        if *byte == b'"' {
            in_string = !in_string;
            continue;
        }
        if in_string {
            continue;
        }
        match *byte {
            b'{' => depth += 1,
            b'}' => {
                depth = depth.checked_sub(1)?;
                if depth == 0 {
                    let value: serde_json::Value =
                        serde_json::from_slice(&bytes[object_start..=index]).ok()?;
                    let text = |key: &str| match &value[key] {
                        serde_json::Value::String(text) => text.trim().to_string(),
                        serde_json::Value::Number(number) => number.to_string(),
                        _ => String::new(),
                    };
                    let profile = Profile {
                        uid: text("uid"),
                        name: text("name"),
                        xgh: text("xgh"),
                        identity: text("identity"),
                        depart: text("depart"),
                        email: text("email"),
                        avatar: text("avatar"),
                    };
                    return (!profile.name.trim().is_empty() || !profile.xgh.trim().is_empty())
                        .then_some(profile);
                }
            }
            _ => {}
        }
    }
    None
}

pub(crate) async fn fetch_portal_profile(state: &mut StoredState) -> Result<Profile, String> {
    if offline_smoke_enabled() {
        return Err("离线 smoke 已禁用网络请求".into());
    }
    let client = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(12))
        .user_agent("Mozilla/5.0 NEUPortal-Tauri/0.1")
        .build()
        .map_err(|_| "无法初始化安全网络连接".to_string())?;
    let started = Instant::now();
    let mut current = Url::parse(PORTAL_HOME_URL).map_err(|error| error.to_string())?;
    for _ in 0..6 {
        if !is_trusted_portal_url(&current) {
            return Err("认证重定向离开了东北大学 HTTPS 域名，已停止请求".into());
        }
        let remaining = Duration::from_secs(18)
            .checked_sub(started.elapsed())
            .filter(|d| !d.is_zero())
            .ok_or("门户认证连接超时，请检查网络后重试")?;
        let mut request = client
            .get(current.clone())
            .timeout(remaining.min(Duration::from_secs(12)));
        if let Some(cookie) = cookie_header_for_url(state, &current) {
            request = request.header(reqwest::header::COOKIE, cookie);
        }
        let mut response = request
            .send()
            .await
            .map_err(|_| "门户连接失败；会话已加密保存，可检查网络后重试".to_string())?;
        let status = response.status();
        let response_url = response.url().clone();
        for raw in response.headers().get_all(reqwest::header::SET_COOKIE) {
            if let Ok(raw) = raw.to_str() {
                absorb_response_cookie(state, &response_url, raw);
            }
        }
        if status.is_redirection() {
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or("门户返回了无效重定向")?;
            current = response_url
                .join(location)
                .map_err(|_| "门户返回了无效重定向".to_string())?;
            continue;
        }
        if !status.is_success() {
            return Err(format!(
                "门户返回 HTTP {}，请在认证窗口完成登录后重试",
                status.as_u16()
            ));
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| "门户资料读取失败")? {
            if body.len() + chunk.len() > MAX_SESSION_FILE_BYTES as usize {
                return Err("门户资料页面超过读取上限".into());
            }
            body.extend_from_slice(&chunk);
        }
        return profile_from_html(&String::from_utf8_lossy(&body)).ok_or_else(|| {
            "认证会话已加密保存，但门户暂未返回个人资料；请完成 CAS 登录后同步".into()
        });
    }
    Err("门户认证跳转次数超出限制".into())
}

#[cfg(windows)]
fn read_cookies_from_login_window(window: WebviewWindow<Wry>) -> Result<Vec<StoredCookie>, String> {
    use webview2_com::{
        take_pwstr, GetCookiesCompletedHandler, Microsoft::Web::WebView2::Win32::*,
    };
    use windows::core::{Interface, BOOL, PCWSTR, PWSTR};
    let (sender, receiver) = std::sync::mpsc::channel();
    window
        .with_webview(move |platform| {
            let callback_sender = sender.clone();
            let setup = (|| -> windows::core::Result<()> {
                unsafe {
                    let manager = platform
                        .controller()
                        .CoreWebView2()?
                        .cast::<ICoreWebView2_2>()?
                        .CookieManager()?;
                    manager.GetCookies(
                        PCWSTR::null(),
                        &GetCookiesCompletedHandler::create(Box::new(move |error, cookies| {
                            let result = (|| -> windows::core::Result<Vec<StoredCookie>> {
                                error?;
                                let mut saved = Vec::new();
                                if let Some(cookies) = cookies {
                                    let mut count = 0;
                                    cookies.Count(&mut count)?;
                                    for i in 0..count.min(4096) {
                                        let native = cookies.GetValueAtIndex(i)?;
                                        let mut ptr = PWSTR::null();
                                        native.Domain(&mut ptr)?;
                                        let raw_domain = take_pwstr(ptr);
                                        let domain =
                                            raw_domain.trim_start_matches('.').to_ascii_lowercase();
                                        if !cookie_domain_allowed(&domain) {
                                            continue;
                                        }
                                        native.Name(&mut ptr)?;
                                        let name = take_pwstr(ptr);
                                        native.Value(&mut ptr)?;
                                        let value = take_pwstr(ptr);
                                        native.Path(&mut ptr)?;
                                        let path = take_pwstr(ptr);
                                        if name.is_empty()
                                            || value.is_empty()
                                            || value.len() > 16_384
                                            || !path.starts_with('/')
                                        {
                                            continue;
                                        }
                                        let mut secure = BOOL::default();
                                        native.IsSecure(&mut secure)?;
                                        let mut http_only = BOOL::default();
                                        native.IsHttpOnly(&mut http_only)?;
                                        let mut session = BOOL::default();
                                        native.IsSession(&mut session)?;
                                        let mut expiry = 0.0;
                                        native.Expires(&mut expiry)?;
                                        let mut same_site = COREWEBVIEW2_COOKIE_SAME_SITE_KIND_LAX;
                                        native.SameSite(&mut same_site)?;
                                        let cookie = StoredCookie {
                                            name,
                                            value,
                                            path,
                                            domain: Some(domain.clone()),
                                            host_scope: domain,
                                            secure: secure.as_bool(),
                                            http_only: http_only.as_bool(),
                                            host_only: !raw_domain.starts_with('.'),
                                            expires: (!session.as_bool() && expiry >= 0.0)
                                                .then_some(expiry as i64),
                                            same_site: Some(
                                                match same_site {
                                                    COREWEBVIEW2_COOKIE_SAME_SITE_KIND_STRICT => {
                                                        "Strict"
                                                    }
                                                    COREWEBVIEW2_COOKIE_SAME_SITE_KIND_NONE => {
                                                        "None"
                                                    }
                                                    _ => "Lax",
                                                }
                                                .to_string(),
                                            ),
                                        };
                                        if cookie_is_current(&cookie) {
                                            saved.push(cookie);
                                        }
                                    }
                                }
                                Ok(saved)
                            })();
                            let _ = callback_sender
                                .send(result.map_err(|_| "读取认证 Cookie 失败".to_string()));
                            Ok(())
                        })),
                    )
                }
            })();
            if setup.is_err() {
                let _ = sender.send(Err("无法读取校园认证窗口".to_string()));
            }
        })
        .map_err(|_| "无法访问校园认证窗口".to_string())?;
    receiver
        .recv_timeout(Duration::from_secs(10))
        .map_err(|_| "校园认证窗口响应超时".to_string())?
}

#[cfg(all(not(windows), not(mobile)))]
fn read_cookies_from_login_window(_: WebviewWindow<Wry>) -> Result<Vec<StoredCookie>, String> {
    Err("当前 Cookie 桥仅支持 Windows".into())
}

pub(crate) fn write_current_state(
    app: &AppHandle,
    state: &StoredState,
    revision: u64,
) -> Result<(), String> {
    let _guard = SESSION_WRITE.lock().map_err(|_| "会话保存锁不可用")?;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("会话操作已取消".into());
    }
    write_state(app, state)
}

#[cfg(not(mobile))]
#[tauri::command]
fn load_local_state(window: WebviewWindow<Wry>, app: AppHandle) -> Result<LocalStateView, String> {
    trusted_local_main(&window)?;
    let mut state = read_state(&app)?;
    if state.access_mode.is_empty() {
        state.access_mode = "auto".into();
    }
    Ok(LocalStateView::from(&state))
}

#[cfg(not(mobile))]
#[tauri::command]
async fn open_cas_login(window: WebviewWindow<Wry>, app: AppHandle) -> Result<(), String> {
    trusted_local_main(&window)?;
    let revision = begin_session_change()?;
    if let Some(existing) = app.get_webview_window("cas-login") {
        existing
            .show()
            .map_err(|_| "无法显示学校统一认证窗口".to_string())?;
        existing
            .set_focus()
            .map_err(|_| "无法切换到学校统一认证窗口".to_string())?;
        return Ok(());
    }
    let state = read_state(&app).unwrap_or_default();
    let blank = Url::parse("about:blank").map_err(|error| error.to_string())?;
    let login = WebviewWindowBuilder::new(&app, "cas-login", WebviewUrl::External(blank))
        .title("东北大学统一身份认证")
        .inner_size(1040.0, 780.0)
        .center()
        .incognito(true)
        .on_navigation(|url| url.as_str() == "about:blank" || is_trusted_portal_url(url))
        .build()
        .map_err(|_| "无法打开学校统一认证窗口".to_string())?;
    let restore = login.clone();
    tauri::async_runtime::spawn_blocking(move || restore_session_cookies(restore, state))
        .await
        .map_err(|_| "恢复认证会话失败")??;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        let _ = login.close();
        return Err("认证操作已取消".into());
    }
    login
        .navigate(Url::parse(CAS_LOGIN_URL).map_err(|error| error.to_string())?)
        .map_err(|_| "无法载入学校 CAS 登录页".to_string())
}

fn state_after_capture(previous: StoredState, cookies: Vec<StoredCookie>) -> StoredState {
    let old_auth: Vec<_> = previous
        .cookies
        .iter()
        .filter(|c| is_auth_cookie(c))
        .collect();
    let new_auth: Vec<_> = cookies.iter().filter(|c| is_auth_cookie(c)).collect();
    let unchanged = !old_auth.is_empty()
        && old_auth.len() == new_auth.len()
        && old_auth.iter().all(|old| {
            new_auth.iter().any(|new| {
                old.name == new.name
                    && old.value == new.value
                    && old.domain == new.domain
                    && old.path == new.path
                    && old.host_only == new.host_only
            })
        });
    let mut cookies = cookies;
    if unchanged {
        for old in previous
            .cookies
            .iter()
            .filter(|cookie| !is_auth_cookie(cookie))
        {
            if !cookies
                .iter()
                .any(|new| new.name == old.name && new.domain == old.domain && new.path == old.path)
            {
                cookies.push(old.clone());
            }
        }
    }
    StoredState {
        cookies,
        second_auth: None,
        profile: if unchanged {
            previous.profile.clone()
        } else {
            None
        },
        credentials: if unchanged {
            previous.credentials.clone()
        } else {
            None
        },
        data: if unchanged {
            previous.data.clone()
        } else {
            durable_non_account_data(&previous.data)
        },
        ..previous
    }
}

fn accept_captured_profile(state: &mut StoredState, previous: &StoredState, profile: Profile) {
    let same = previous
        .profile
        .as_ref()
        .is_some_and(|old| same_profile_account(old, &profile));
    state.data = if same {
        previous.data.clone()
    } else {
        durable_non_account_data(&previous.data)
    };
    state.credentials = if same {
        previous.credentials.clone()
    } else {
        None
    };
    state.profile = Some(profile);
}

#[cfg(not(mobile))]
#[tauri::command]
async fn capture_login_state(
    window: WebviewWindow<Wry>,
    app: AppHandle,
) -> Result<LocalStateView, String> {
    trusted_local_main(&window)?;
    let revision = begin_session_change()?;
    browser_data::cancel_all();
    let _serial = SESSION_OPERATIONS.lock().await;
    let login = app
        .get_webview_window("cas-login")
        .ok_or_else(|| "请先打开 CAS 认证窗口并完成登录".to_string())?;
    // Native WebView2 callbacks run on the UI thread; only wait on a blocking worker.
    let cookies =
        tauri::async_runtime::spawn_blocking(move || read_cookies_from_login_window(login.clone()))
            .await
            .map_err(|_| "读取认证窗口失败".to_string())??;
    if !cookies.iter().any(is_auth_cookie) {
        return Err("尚未读取到认证票据，请先在学校页面完成登录".into());
    }
    let previous = read_state(&app).unwrap_or_default();
    let mut state = state_after_capture(previous.clone(), cookies);
    write_current_state(&app, &state, revision)?;
    let result = fetch_portal_profile(&mut state).await;
    if let Ok(profile) = &result {
        accept_captured_profile(&mut state, &previous, profile.clone());
    }
    write_current_state(&app, &state, revision)?;
    if let Some(login) = app.get_webview_window("cas-login") {
        let snapshot = state.clone();
        let _ =
            tauri::async_runtime::spawn_blocking(move || restore_session_cookies(login, snapshot))
                .await;
    }
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("会话同步已取消".into());
    }
    let mut view = LocalStateView::from(&state);
    view.sync_error = result.err();
    Ok(view)
}

async fn prepare_service_destination(
    app: &AppHandle,
    url: &str,
    revision: u64,
) -> Result<(Url, StoredState), String> {
    let original = Url::parse(url).map_err(|_| "服务地址无效".to_string())?;
    let mut state = read_state(app)?;
    let previous = state.clone();
    let destination = transport::prepare_browser_url(&mut state, &original).await?;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("服务打开已取消".into());
    }
    if state != previous {
        write_current_state(app, &state, revision)?;
    }
    Ok((destination, state))
}

#[cfg(not(mobile))]
#[tauri::command]
async fn open_service(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    name: String,
    url: String,
) -> Result<String, String> {
    trusted_local_main(&window)?;
    if !is_allowed_service_url(&url) {
        return Err("该地址不在已知校园服务或官方目录范围内".into());
    }
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let _serial = SESSION_OPERATIONS.lock().await;
    let (destination, service_state) = prepare_service_destination(&app, &url, revision).await?;
    let host = destination
        .host_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let window_label = format!(
        "service-{}",
        NEXT_SERVICE_WINDOW.fetch_add(1, Ordering::Relaxed)
    );
    let label = window_label.clone();
    let blank = Url::parse("about:blank").map_err(|error| error.to_string())?;
    let action_app = app.clone();
    let action_label = window_label.clone();
    let service = WebviewWindowBuilder::new(&app, label, WebviewUrl::External(blank))
        .title(format!("{name} · 智慧东大"))
        .inner_size(1120.0, 800.0)
        .center()
        .incognito(true)
        .on_navigation(move |url| {
            if url.as_str() == "about:blank" {
                return true;
            }
            match service_toolbar_action(url) {
                Some(ServiceToolbarAction::Close) => {
                    if let Some(window) = action_app.get_webview_window(&action_label) {
                        let _ = window.close();
                    }
                    false
                }
                Some(ServiceToolbarAction::OpenExternal(target)) => {
                    let _ = open_external_service(&target);
                    false
                }
                None => is_allowed_service_url(url.as_str()),
            }
        })
        .on_page_load(|window, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished) {
                let _ = window.eval(SERVICE_TOOLBAR_SCRIPT);
            }
        })
        .build()
        .map_err(|_| "无法打开服务窗口".to_string())?;
    if cookie_domain_allowed(&host) && !service_state.cookies.is_empty() {
        let restore = service.clone();
        tauri::async_runtime::spawn_blocking(move || {
            restore_session_cookies(restore, service_state)
        })
        .await
        .map_err(|_| "恢复服务会话失败")??;
    }
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        let _ = service.close();
        return Err("服务打开已取消".into());
    }
    service
        .navigate(destination)
        .map_err(|_| "无法载入校园服务页面".to_string())?;
    Ok(window_label)
}

#[cfg(not(mobile))]
#[tauri::command]
async fn clear_local_session(
    window: WebviewWindow<Wry>,
    app: AppHandle,
) -> Result<LocalStateView, String> {
    trusted_local_main(&window)?;
    begin_session_change()?;
    browser_data::cancel_all();
    let _serial = SESSION_OPERATIONS.lock().await;
    let durable = {
        let _guard = SESSION_WRITE.lock().map_err(|_| "会话保存锁不可用")?;
        let current = read_state(&app).unwrap_or_default();
        let durable = durable_non_account_data(&current.data);
        let mut bytes = serde_json::to_vec(&durable).map_err(|error| error.to_string())?;
        if bytes.len() > 512 * 1024 {
            bytes.fill(0);
            return Err("本地应用数据超过安全上限".into());
        }
        let result = write_encrypted_file(&app_data_path(&app)?, &bytes);
        bytes.fill(0);
        result?;
        let path = session_path(&app)?;
        match fs::remove_file(path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err("无法清除本地加密会话".into()),
        }
        durable
    };
    for (label, remote) in app.webview_windows() {
        if label != "main" {
            let _ = remote.clear_all_browsing_data();
            let _ = remote.close();
        }
    }
    let view = LocalStateView::from(&StoredState {
        data: durable,
        ..StoredState::default()
    });
    Ok(view)
}

#[tauri::command]
async fn authenticate_password(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    username: String,
    password: String,
    remember: bool,
) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let revision = begin_session_change()?;
    browser_data::cancel_all();
    let _serial = SESSION_OPERATIONS.lock().await;
    let mut state = read_state(&app)?;
    let previous_profile = state.profile.clone();
    let result = auth::password(&mut state, &username, &password, remember).await?;
    if result["requiresSecondAuth"] != true && !state.cookies.iter().any(is_auth_cookie) {
        return Err("CAS未返回有效校园会话，请在官方认证页完成登录".into());
    }
    retain_verified_account_data(&mut state, previous_profile.as_ref());
    write_current_state(&app, &state, revision)?;
    Ok(json!({"result": result, "state": LocalStateView::from(&state)}))
}

#[tauri::command]
async fn second_auth_captcha(window: WebviewWindow<Wry>, app: AppHandle) -> Result<String, String> {
    trusted_local_main(&window)?;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let _serial = SESSION_OPERATIONS.lock().await;
    let mut state = read_state(&app)?;
    let value = auth::captcha(&mut state).await?;
    write_current_state(&app, &state, revision)?;
    Ok(value)
}

#[tauri::command]
async fn request_second_auth_sms(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    code: String,
) -> Result<(), String> {
    trusted_local_main(&window)?;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let _serial = SESSION_OPERATIONS.lock().await;
    let mut state = read_state(&app)?;
    auth::request_sms(&mut state, &code).await?;
    write_current_state(&app, &state, revision)
}

#[tauri::command]
async fn submit_second_auth_sms(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    code: String,
    remember: bool,
) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let _serial = SESSION_OPERATIONS.lock().await;
    let mut state = read_state(&app)?;
    let result = auth::submit_sms(&mut state, &code, remember).await;
    write_current_state(&app, &state, revision)?;
    let result = result?;
    if !state.cookies.iter().any(is_auth_cookie) {
        return Err("二次认证后未获得有效校园会话".into());
    }
    Ok(json!({"result": result, "state": LocalStateView::from(&state)}))
}

#[tauri::command]
async fn refresh_portal_session(
    window: WebviewWindow<Wry>,
    app: AppHandle,
) -> Result<LocalStateView, String> {
    trusted_local_main(&window)?;
    let mut changes = SESSION_CHANGES.subscribe();
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let _serial = SESSION_OPERATIONS.lock().await;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("会话验活已取消".into());
    }
    let original = read_state(&app)?;
    if offline_smoke_enabled() {
        return Ok(LocalStateView::from(&original));
    }
    let mut state = original.clone();
    let error = tokio::select! {
        biased;
        _ = changes.changed() => return Err("会话验活已取消".into()),
        result = auth::refresh(&mut state, revision) => result?,
    };
    if error.is_some() {
        // Discard every cookie/profile change made by the failed exchange.
        // Keep the original encrypted cache, but revoke the rejected login.
        state = original;
        state.cookies.clear();
        state.credentials = None;
        state.second_auth = None;
    }
    write_current_state(&app, &state, revision)?;
    let mut view = LocalStateView::from(&state);
    view.sync_error = error.map(str::to_owned);
    Ok(view)
}

#[tauri::command]
async fn set_access_mode(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    mode: String,
) -> Result<LocalStateView, String> {
    trusted_local_main(&window)?;
    if !matches!(mode.as_str(), "auto" | "direct" | "webvpn") {
        return Err("网络线路设置无效".into());
    }
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    state.access_mode = mode.clone();
    state.campus_probed = None;
    state.portal_via_gateway = false;
    state.vpn_on = mode == "webvpn";
    write_current_state(&app, &state, revision)?;
    Ok(LocalStateView::from(&state))
}

#[tauri::command]
async fn save_data(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    data: serde_json::Value,
) -> Result<LocalStateView, String> {
    trusted_local_main(&window)?;
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    state.data = merge_user_mutable_data(&state.data, &data);
    if serde_json::to_vec(&state.data)
        .map_err(|error| error.to_string())?
        .len()
        > 512 * 1024
    {
        return Err("本地数据超过保存上限".into());
    }
    write_current_state(&app, &state, revision)?;
    Ok(LocalStateView::from(&state))
}

#[tauri::command]
async fn portal_dashboard(window: WebviewWindow<Wry>, app: AppHandle) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    if !state.cookies.iter().any(is_auth_cookie) {
        return Err("请先登录学校统一身份认证".into());
    }
    let fresh = portal::dashboard(&mut state).await;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("门户同步已取消".into());
    }
    let output = match fresh {
        Ok(value) => merge_dashboard_data(&mut state.data, value),
        Err(error) => {
            let cache = state.data.get("portalCache").cloned().unwrap_or(json!({}));
            let mut value = cache.as_object().cloned().unwrap_or_default();
            value.insert("errors".into(), json!({"dashboard": error}));
            value.insert(
                "staleFields".into(),
                json!(["apps", "news", "todos", "dataCards", "hotSearches"]),
            );
            Value::Object(value)
        }
    };
    write_current_state(&app, &state, revision)?;
    Ok(output)
}

#[tauri::command]
async fn portal_week(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    start_iso: String,
) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    if !state.cookies.iter().any(is_auth_cookie) {
        return Err("请先登录学校统一身份认证".into());
    }
    let result = portal::week(&mut state, &start_iso).await;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("课表同步已取消".into());
    }
    if let Ok(value) = &result {
        let mut data = state.data.as_object().cloned().unwrap_or_default();
        let mut weeks = data
            .get("weekCache")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        weeks.insert(start_iso, value.clone());
        data.insert("weekCache".into(), Value::Object(weeks));
        state.data = Value::Object(data);
    }
    write_current_state(&app, &state, revision)?;
    result
}

#[tauri::command]
async fn portal_grades(window: WebviewWindow<Wry>, app: AppHandle) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    if !state.cookies.iter().any(is_auth_cookie) {
        return Err("请先登录学校统一身份认证".into());
    }
    let result = portal::grades(&mut state)
        .await
        .map(|report| portal::merge_grade_cache(report, &state.data["gradeCache"]));
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("成绩同步已取消".into());
    }
    if let Ok(value) = &result {
        let mut data = state.data.as_object().cloned().unwrap_or_default();
        data.insert("gradeCache".into(), value.clone());
        state.data = Value::Object(data);
    }
    write_current_state(&app, &state, revision)?;
    result
}

#[tauri::command]
async fn collect_browser_data(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    label: String,
    target: String,
    args: serde_json::Value,
) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let report = browser_data::collect(&app, &label, &target, args).await?;
    if target == "grades" {
        let normalized = portal::browser_grade_report(&report)?;
        let _serial = SESSION_OPERATIONS.lock().await;
        if revision != SESSION_REVISION.load(Ordering::SeqCst) {
            return Err("成绩同步已取消".into());
        }
        let mut state = read_state(&app)?;
        if state.profile.is_some() {
            let merged = portal::merge_grade_cache(normalized, &state.data["gradeCache"]);
            let mut data = state.data.as_object().cloned().unwrap_or_default();
            data.insert("gradeCache".into(), merged);
            state.data = Value::Object(data);
            write_current_state(&app, &state, revision)?;
        }
    }
    Ok(report)
}

#[tauri::command]
fn cancel_browser_data(window: WebviewWindow<Wry>, label: String) -> Result<(), String> {
    trusted_local_main(&window)?;
    browser_data::cancel(&label);
    Ok(())
}

#[cfg(not(mobile))]
#[tauri::command]
async fn close_service_window(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    label: String,
) -> Result<(), String> {
    trusted_local_main(&window)?;
    if !label.starts_with("service-") {
        return Err("服务窗口标识无效".into());
    }
    browser_data::cancel(&label);
    app.get_webview_window(&label)
        .ok_or("服务窗口已关闭")?
        .close()
        .map_err(|_| "无法关闭服务窗口".into())
}

#[tauri::command]
async fn portal_apps(window: WebviewWindow<Wry>, app: AppHandle) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    let result = portal::apps(&mut state).await;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("应用目录同步已取消".into());
    }
    write_current_state(&app, &state, revision)?;
    result
}

#[tauri::command]
async fn portal_news(window: WebviewWindow<Wry>, app: AppHandle) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    let result = portal::news(&mut state).await;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("资讯同步已取消".into());
    }
    write_current_state(&app, &state, revision)?;
    result
}

#[tauri::command]
async fn portal_todos(window: WebviewWindow<Wry>, app: AppHandle) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    let result = portal::todos(&mut state).await;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("待办同步已取消".into());
    }
    write_current_state(&app, &state, revision)?;
    result
}

#[cfg(not(mobile))]
#[tauri::command]
fn get_system_accent(window: WebviewWindow<Wry>) -> Result<Value, String> {
    trusted_local_main(&window)?;
    Ok(json!({ "accent": "#3553A2" }))
}

#[tauri::command]
async fn portal_hot_search(window: WebviewWindow<Wry>, app: AppHandle) -> Result<Value, String> {
    trusted_local_main(&window)?;
    let _serial = SESSION_OPERATIONS.lock().await;
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let mut state = read_state(&app)?;
    let result = portal::hot_search(&mut state).await;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("热搜同步已取消".into());
    }
    write_current_state(&app, &state, revision)?;
    result
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(mobile_session::init())
        .invoke_handler(tauri::generate_handler![
            load_local_state,
            open_cas_login,
            capture_login_state,
            authenticate_password,
            second_auth_captcha,
            request_second_auth_sms,
            submit_second_auth_sms,
            refresh_portal_session,
            set_access_mode,
            save_data,
            portal_dashboard,
            portal_week,
            portal_grades,
            portal_apps,
            portal_news,
            portal_todos,
            portal_hot_search,
            get_system_accent,
            collect_browser_data,
            cancel_browser_data,
            close_service_window,
            open_service,
            clear_local_session
        ])
        .run(tauri::generate_context!())
        .expect("智慧东大启动失败");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(not(mobile))]
    #[test]
    fn toolbar_custom_navigation_only_closes_or_opens_allowlisted_urls() {
        assert_eq!(
            service_toolbar_action(&Url::parse("neu-portal-action://close").unwrap()),
            Some(ServiceToolbarAction::Close)
        );
        assert_eq!(
            service_toolbar_action(
                &Url::parse(
                    "neu-portal-action://external?url=https%3A%2F%2Fpersonal.neu.edu.cn%2Fportal"
                )
                .unwrap()
            ),
            Some(ServiceToolbarAction::OpenExternal(
                Url::parse("https://personal.neu.edu.cn/portal").unwrap()
            ))
        );
        assert_eq!(
            service_toolbar_action(
                &Url::parse("neu-portal-action://external?url=https%3A%2F%2Fevil.invalid%2F")
                    .unwrap()
            ),
            None
        );
        assert_eq!(
            service_toolbar_action(&Url::parse("neu-portal-action://other").unwrap()),
            None
        );
    }

    #[test]
    fn service_browser_keeps_identity_origins_on_https() {
        for host in [
            "pass.neu.edu.cn",
            "personal.neu.edu.cn",
            "webvpn.neu.edu.cn",
        ] {
            assert!(is_allowed_service_url(&format!("https://{host}/")));
            for authority in [
                host.to_owned(),
                host.to_ascii_uppercase(),
                format!("{host}."),
            ] {
                assert!(
                    !is_allowed_service_url(&format!("http://{authority}/")),
                    "identity origin must require HTTPS: {authority}"
                );
            }
        }
        assert!(is_allowed_service_url("http://ipgw.neu.edu.cn:8800/"));
        assert!(is_allowed_service_url("http://jwxt.neu.edu.cn/"));
        assert!(!is_allowed_service_url("http://ipgw.neu.edu.cn:8801/"));
    }

    #[test]
    fn service_urls_are_restricted_to_catalog_domains_and_known_legacy_hosts() {
        assert!(is_allowed_service_url("https://ehall.neu.edu.cn/service"));
        assert!(is_allowed_service_url("https://neu.edu.cn/"));
        assert!(is_allowed_service_url("https://www.icourse163.org/learn"));
        assert!(is_allowed_service_url("https://mooc1.chaoxing.com/visit"));
        assert!(!is_allowed_service_url("https://evilchaoxing.com/"));
        assert!(is_allowed_service_url("https://www.moe.gov.cn/"));
        assert!(is_allowed_service_url("https://scholar.edu.cn/"));
        assert!(is_allowed_service_url("http://210.30.202.96:8080/jwapp"));
        assert!(!is_allowed_service_url(
            "https://neu.edu.cn.attacker.invalid/"
        ));
        assert!(!is_allowed_service_url("https://evilneu.edu.cn/"));
        assert!(!is_allowed_service_url("https://attacker.gov.cn/"));
        assert!(!is_allowed_service_url("http://127.0.0.1:1420/"));
        assert!(!is_allowed_service_url("http://210.30.202.96:8081/"));
        assert!(!is_allowed_service_url("javascript:alert(1)"));
        assert!(!is_allowed_service_url(
            "https://user:secret@personal.neu.edu.cn/"
        ));
    }

    #[test]
    fn portal_redirects_require_https_and_real_neu_domain_boundaries() {
        assert!(is_trusted_portal_url(
            &Url::parse("https://pass.neu.edu.cn/tpass/login").unwrap()
        ));
        assert!(is_trusted_portal_url(
            &Url::parse("https://personal.neu.edu.cn/portal").unwrap()
        ));
        assert!(!is_trusted_portal_url(
            &Url::parse("https://personal.neu.edu.cn.attacker.invalid/").unwrap()
        ));
        assert!(!is_trusted_portal_url(
            &Url::parse("http://personal.neu.edu.cn/portal").unwrap()
        ));
        assert!(!is_trusted_portal_url(
            &Url::parse("https://example.com/").unwrap()
        ));
    }

    #[test]
    fn authentication_navigation_requires_standard_https_origins() {
        for raw in [
            "https://pass.neu.edu.cn/tpass/login",
            "https://personal.neu.edu.cn:443/portal",
            "https://webvpn.neu.edu.cn/",
        ] {
            assert!(is_trusted_portal_url(&Url::parse(raw).unwrap()), "{raw}");
        }
        for raw in [
            "https://pass.neu.edu.cn:4443/tpass/login",
            "https://personal.neu.edu.cn:8443/portal",
            "https://webvpn.neu.edu.cn:4443/",
            "http://jwxt.neu.edu.cn/",
            "https://user:secret@pass.neu.edu.cn/",
            "https://www.icourse163.org/",
        ] {
            assert!(!is_trusted_portal_url(&Url::parse(raw).unwrap()), "{raw}");
        }
    }

    #[test]
    fn cookie_reuse_preserves_host_path_security_and_expiry() {
        let origin = Url::parse("https://pass.neu.edu.cn/tpass/login").unwrap();
        let mut state = StoredState::default();
        absorb_response_cookie(
            &mut state,
            &origin,
            "CASTGC=cas; Path=/tpass; Secure; HttpOnly; SameSite=Lax",
        );
        absorb_response_cookie(
            &mut state,
            &origin,
            "shared=parent; Domain=neu.edu.cn; Path=/; Secure",
        );
        absorb_response_cookie(
            &mut state,
            &origin,
            "bad=foreign; Domain=attacker.invalid; Path=/",
        );
        assert_eq!(state.cookies.len(), 2);
        assert_eq!(state.cookie_response_revisions.len(), 2);
        assert_eq!(
            cookie_header_for_url(&state, &origin).as_deref(),
            Some("CASTGC=cas; shared=parent")
        );
        assert_eq!(
            cookie_header_for_url(
                &state,
                &Url::parse("https://personal.neu.edu.cn/portal").unwrap()
            )
            .as_deref(),
            Some("shared=parent")
        );
        assert_eq!(
            cookie_header_for_url(
                &state,
                &Url::parse("https://pass.neu.edu.cn/tpassX").unwrap()
            )
            .as_deref(),
            Some("shared=parent")
        );
        assert_eq!(
            cookie_header_for_url(
                &state,
                &Url::parse("https://sub.pass.neu.edu.cn/tpass").unwrap()
            )
            .as_deref(),
            Some("shared=parent")
        );
        assert!(cookie_header_for_url(
            &state,
            &Url::parse("http://pass.neu.edu.cn/tpass").unwrap()
        )
        .is_none());
        assert!(cookie_header_for_url(
            &state,
            &Url::parse("https://neu.edu.cn.attacker.invalid/tpass").unwrap()
        )
        .is_none());
        let roundtrip: StoredState =
            serde_json::from_str(&serde_json::to_string(&state).unwrap()).unwrap();
        let mut expected = state.clone();
        expected.cookie_response_revisions.clear();
        assert_eq!(roundtrip, expected);
        assert!(state.cookies[0].host_only && state.cookies[0].http_only);
        assert_eq!(state.cookies[0].same_site.as_deref(), Some("Lax"));
        let expired_key = (
            "CASTGC".to_string(),
            Some("pass.neu.edu.cn".to_string()),
            "/tpass".to_string(),
        );
        let prior_revision = state.cookie_response_revisions[&expired_key];
        absorb_response_cookie(
            &mut state,
            &origin,
            "CASTGC=expired; Path=/tpass; Secure; Max-Age=0",
        );
        assert!(state.cookie_response_revisions[&expired_key] > prior_revision);
        assert_eq!(
            cookie_header_for_url(&state, &origin).as_deref(),
            Some("shared=parent")
        );
    }

    #[test]
    fn every_bundled_service_is_openable_and_auth_targets_the_portal() {
        let catalog: Vec<serde_json::Value> = serde_json::from_str(SERVICE_CATALOG).unwrap();
        for service in catalog {
            let raw = service["url"].as_str().unwrap();
            assert!(is_allowed_service_url(raw), "unopenable service: {raw}");
        }
        assert!(portal_hosts().contains(&"pass.neu.edu.cn".to_string()));
        let cas = Url::parse(CAS_LOGIN_URL).unwrap();
        assert!(cas.query_pairs().any(|(key, value)| key == "service"
            && value.starts_with("https://personal.neu.edu.cn/portal/")));
    }

    #[test]
    fn profile_parser_handles_nested_objects_and_escaped_braces() {
        let html = r#"<script>window.userInfoDSL = {"uid":42,"name":"Alice {A}","xgh":"20250001","depart":"计算机学院"};</script>"#;
        let profile = profile_from_html(html).unwrap();
        assert_eq!(profile.uid, "42");
        assert_eq!(profile.name, "Alice {A}");
        assert_eq!(profile.xgh, "20250001");
        assert!(profile_from_html("window.userInfoDSL = {\"notice\":true}").is_none());
    }

    #[test]
    fn local_state_response_never_contains_cookie_values() {
        let state = StoredState {
            cookies: vec![StoredCookie {
                name: "CASTGC".into(),
                value: "never-return-this".into(),
                domain: None,
                path: "/".into(),
                secure: true,
                http_only: true,
                host_scope: "pass.neu.edu.cn".into(),
                host_only: true,
                expires: None,
                same_site: None,
            }],
            profile: Some(Profile {
                name: "东大学子".into(),
                ..Profile::default()
            }),
            ..StoredState::default()
        };
        let view = serde_json::to_string(&LocalStateView::from(&state)).unwrap();
        assert!(view.contains("东大学子"));
        assert!(view.contains("hasSession"));
        assert!(!view.contains("CASTGC"));
        assert!(!view.contains("never-return-this"));
    }

    #[test]
    fn recovery_does_not_publish_a_cached_identity_or_secrets() {
        let mut state = StoredState {
            profile: Some(Profile {
                uid: "fixture-private".into(),
                xgh: "0042".into(),
                ..Default::default()
            }),
            credentials: Some(auth::Credentials {
                username: "0042".into(),
                password: "fixture-secret".into(),
            }),
            data: json!({"gradeCache":["fixture-private"],"preferences":{"theme":"dark"},
                         "portalCache":{"profile":{"uid":"fixture-private"},"apps":["public"]}}),
            ..Default::default()
        };
        let pending = LocalStateView::from(&state);
        assert!(!pending.has_session);
        assert_eq!(pending.recovery, Some(Recovery::Pending));
        assert!(pending.profile.is_none());
        assert_eq!(pending.data["preferences"]["theme"], "dark");
        assert_eq!(pending.data["portalCache"]["apps"], json!(["public"]));
        let output = serde_json::to_string(&pending).unwrap();
        for secret in [
            "0042",
            "fixture-private",
            "fixture-secret",
            "credentials",
            "password",
        ] {
            assert!(!output.contains(secret));
        }
        state.second_auth = Some("pending".into());
        assert_eq!(
            LocalStateView::from(&state).recovery,
            Some(Recovery::Manual)
        );
        state.second_auth = None;
        state.profile = None;
        assert_eq!(
            LocalStateView::from(&state).recovery,
            Some(Recovery::Manual)
        );
        state.credentials = None;
        assert_eq!(LocalStateView::from(&state).recovery, None);
    }

    #[test]
    fn logout_and_account_switch_keep_only_nonsensitive_app_data() {
        let source = json!({
            "preferences": {"theme": "dark"},
            "events": [{"id": "local", "name": "日程"}],
            "appsCache": [{"name": "教务"}],
            "gradeCache": {"score": 99},
            "learning": {"courses": ["private"]},
            "portalCache": {"apps": [{"name": "应用"}], "hotSearches": ["图书馆"], "dataCards": [{"value": 123}]}
        });
        let retained = durable_non_account_data(&source);
        assert_eq!(retained["preferences"]["theme"], "dark");
        assert_eq!(retained["events"][0]["id"], "local");
        assert_eq!(retained["portalCache"]["apps"][0]["name"], "应用");
        assert!(retained.get("gradeCache").is_none());
        assert!(retained.get("learning").is_none());
        assert!(retained["portalCache"].get("dataCards").is_none());
    }

    #[test]
    fn user_data_writes_merge_only_device_preferences_and_events() {
        let current = json!({
            "preferences": {"theme": "light", "accent": "blue"},
            "events": [{"id": "old"}],
            "portalCache": {"profile": {"name": "account A"}},
            "gradeCache": {"account": "A"},
            "learning": {"account": "A"}
        });
        let incoming = json!({
            "preferences": {"theme": "dark"},
            "events": [],
            "portalCache": {"profile": {"name": "account B"}},
            "gradeCache": {"account": "B"},
            "learning": {"account": "B"}
        });
        let merged = merge_user_mutable_data(&current, &incoming);
        assert_eq!(merged["preferences"]["theme"], "dark");
        assert_eq!(merged["preferences"]["accent"], "blue");
        assert!(merged["events"].as_array().unwrap().is_empty());
        assert_eq!(merged["portalCache"]["profile"]["name"], "account A");
        assert_eq!(merged["gradeCache"]["account"], "A");
        assert_eq!(merged["learning"]["account"], "A");
    }

    #[test]
    fn captured_profiles_control_cache_and_credential_ownership() {
        let mut previous = StoredState {
            profile: Some(Profile {
                uid: "A".into(),
                xgh: "42".into(),
                ..Profile::default()
            }),
            credentials: Some(auth::Credentials {
                username: "42".into(),
                password: "fixture".into(),
            }),
            data: json!({"preferences": {"theme": "dark"}, "gradeCache": {"owner": "A"},
                "portalCache": {"profile": {"uid": "A"}, "dataCards": ["A"], "apps": ["public"]}}),
            ..StoredState::default()
        };
        absorb_response_cookie(
            &mut previous,
            &Url::parse("https://pass.neu.edu.cn/tpass/login").unwrap(),
            "CASTGC=original; Path=/tpass; Secure; HttpOnly",
        );
        for rotated in [false, true] {
            for identity in [Some("A"), Some("B"), None] {
                let mut cookies = previous.cookies.clone();
                if rotated {
                    cookies[0].value = "rotated".into();
                }
                let mut captured = state_after_capture(previous.clone(), cookies.clone());
                let profile = Profile {
                    uid: identity.unwrap_or_default().into(),
                    xgh: "42".into(),
                    ..Profile::default()
                };
                accept_captured_profile(&mut captured, &previous, profile.clone());
                assert_eq!(captured.profile.as_ref(), Some(&profile));
                assert_eq!(
                    captured.cookies, cookies,
                    "keep new ticket, not the old one"
                );
                assert_eq!(captured.data["preferences"]["theme"], "dark");
                assert_eq!(captured.data["portalCache"]["apps"], json!(["public"]));
                if identity == Some("A") {
                    assert_eq!(captured.data, previous.data);
                    assert_eq!(captured.credentials, previous.credentials);
                } else {
                    assert!(captured.data.get("gradeCache").is_none());
                    assert!(captured.data["portalCache"].get("profile").is_none());
                    assert!(captured.data["portalCache"].get("dataCards").is_none());
                    assert!(captured.credentials.is_none());
                }
            }
        }
    }

    #[test]
    fn authentication_cache_follows_verified_profile_not_submitted_username() {
        let previous = Profile {
            uid: "A".into(),
            xgh: "42".into(),
            ..Profile::default()
        };
        for next in [
            Some(previous.clone()),
            Some(Profile {
                uid: "B".into(),
                xgh: "42".into(),
                ..Profile::default()
            }),
            None,
        ] {
            let same = next.as_ref() == Some(&previous);
            let mut state = StoredState {
                profile: next,
                data: json!({"events": [], "gradeCache": ["A"]}),
                ..StoredState::default()
            };
            retain_verified_account_data(&mut state, Some(&previous));
            assert_eq!(state.data.get("gradeCache").is_some(), same);
            assert_eq!(state.data["events"], json!([]));
        }
    }

    #[test]
    fn offline_sync_retains_only_the_same_accounts_cached_profile() {
        let mut previous = StoredState::default();
        absorb_response_cookie(
            &mut previous,
            &Url::parse("https://pass.neu.edu.cn/tpass/login").unwrap(),
            "CASTGC=same-account; Path=/tpass; Secure; HttpOnly",
        );
        previous.profile = Some(Profile {
            name: "Cached user".into(),
            ..Profile::default()
        });
        let mut cookies = previous.cookies.clone();
        assert_eq!(
            state_after_capture(previous.clone(), cookies.clone()).profile,
            previous.profile
        );
        cookies[0].value = "another-account".into();
        assert!(state_after_capture(previous, cookies).profile.is_none());
        let mut unrelated = StoredState::default();
        absorb_response_cookie(
            &mut unrelated,
            &Url::parse("https://jwxt.neu.edu.cn/").unwrap(),
            "SESS_ID=service-only; Path=/",
        );
        assert!(!LocalStateView::from(&unrelated).has_session);
    }

    #[test]
    fn windows_dpapi_protects_and_rejects_modified_session_bytes() {
        let plaintext = br#"{"cookies":[],"profile":null}"#;
        let encrypted = dpapi_protect(plaintext).expect("Windows DPAPI should be available");
        assert_ne!(encrypted, plaintext);
        assert_eq!(dpapi_unprotect(&encrypted).unwrap(), plaintext);
        let mut tampered = encrypted;
        let last = tampered.len() - 1;
        tampered[last] ^= 0x40;
        assert!(dpapi_unprotect(&tampered).is_err());
    }
}
