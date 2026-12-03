use serde::{Deserialize, Serialize};
#[cfg(mobile)]
use std::sync::atomic::Ordering;
use tauri::{
    plugin::{Builder, TauriPlugin},
    Wry,
};
#[cfg(mobile)]
use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::{
    cookie_applies_to_host, cookie_domain_allowed, cookie_is_current, is_auth_cookie, Profile,
    StoredCookie, StoredState,
};
#[cfg(mobile)]
use crate::{
    fetch_portal_profile, trusted_local_main, CAS_LOGIN_URL, MAX_SESSION_FILE_BYTES,
    SESSION_REVISION,
};

const CAPTURE_URLS: &[&str] = &[
    "https://pass.neu.edu.cn/tpass/login",
    "https://personal.neu.edu.cn/portal",
    "https://webvpn.neu.edu.cn/",
    "https://portal.neu.edu.cn/tp_up/",
    "https://jwxt.neu.edu.cn/",
    "https://ecard.neu.edu.cn/",
    "https://neucsecg.neu.edu.cn/",
    "https://www.icourse163.org/",
    "https://mooc1.chaoxing.com/",
];

#[derive(Clone)]
pub(crate) struct NativeSessionPlugin(pub tauri::plugin::PluginHandle<Wry>);

#[derive(Debug, Deserialize)]
struct SessionResponse {
    session: Option<String>,
}

#[cfg(mobile)]
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccentResponse {
    pub(crate) accent: String,
}

#[derive(Debug, Deserialize)]
struct CookieResponse {
    cookies: Vec<StoredCookie>,
}

#[derive(Debug, Serialize)]
struct SessionPayload<'a> {
    session: &'a str,
}

#[derive(Debug, Serialize)]
struct ReadCookiesPayload<'a> {
    urls: &'a [&'a str],
}

#[derive(Debug, Serialize)]
struct CookiesPayload<'a> {
    cookies: &'a [StoredCookie],
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MobileLocalState {
    has_session: bool,
    profile: Option<Profile>,
    sync_error: Option<String>,
    data: serde_json::Value,
    access_mode: String,
    vpn_on: bool,
}

impl From<&StoredState> for MobileLocalState {
    fn from(state: &StoredState) -> Self {
        Self {
            has_session: state.cookies.iter().any(is_auth_cookie),
            profile: state.profile.clone(),
            sync_error: None,
            data: state.data.clone(),
            access_mode: if state.access_mode.is_empty() {
                "auto".into()
            } else {
                state.access_mode.clone()
            },
            vpn_on: state.vpn_on,
        }
    }
}

#[cfg(target_os = "ios")]
unsafe fn init_session_cookies_plugin() -> *const std::ffi::c_void {
    extern "C" {
        fn init_plugin_session_cookies() -> *const std::ffi::c_void;
    }
    init_plugin_session_cookies()
}

pub(crate) fn init() -> TauriPlugin<Wry> {
    Builder::new("session_cookie_bridge")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle =
                api.register_android_plugin("cn.neu.portal.desktop", "SessionCookiesPlugin")?;
            #[cfg(target_os = "ios")]
            let handle = api.register_ios_plugin(init_session_cookies_plugin)?;
            #[cfg(mobile)]
            app.manage(NativeSessionPlugin(handle));
            #[cfg(not(mobile))]
            let _ = (app, api);
            Ok(())
        })
        .build()
}

fn reject_untrusted_cookies(cookies: Vec<StoredCookie>) -> Vec<StoredCookie> {
    cookies
        .into_iter()
        .filter(|cookie| {
            !cookie.name.is_empty()
                && cookie
                    .name
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b))
                && !cookie.value.is_empty()
                && cookie.value.len() <= 16_384
                && !cookie
                    .value
                    .bytes()
                    .any(|b| b == b';' || b == b'\r' || b == b'\n' || b < 0x20)
                && cookie.path.starts_with('/')
                && cookie_storage_scope_allowed(cookie)
                && cookie_is_current(cookie)
                && [
                    "pass.neu.edu.cn",
                    "personal.neu.edu.cn",
                    "webvpn.neu.edu.cn",
                    "portal.neu.edu.cn",
                    "jwxt.neu.edu.cn",
                    "ecard.neu.edu.cn",
                    "neucsecg.neu.edu.cn",
                    "www.icourse163.org",
                    "mooc1.chaoxing.com",
                ]
                .iter()
                .any(|host| cookie_applies_to_host(cookie, host))
        })
        .collect()
}

fn durable_non_account_data(data: &serde_json::Value) -> serde_json::Value {
    let Some(object) = data.as_object() else {
        return serde_json::json!({});
    };
    let mut kept = serde_json::Map::new();
    for key in [
        "preferences",
        "events",
        "localEvents",
        "plannerEvents",
        "appsCache",
        "apps",
    ] {
        if let Some(value) = object.get(key) {
            kept.insert(key.into(), value.clone());
        }
    }
    if let Some(cache) = object
        .get("portalCache")
        .and_then(serde_json::Value::as_object)
    {
        let mut public = serde_json::Map::new();
        for key in ["apps", "news", "hotSearches"] {
            if let Some(value) = cache.get(key) {
                public.insert(key.into(), value.clone());
            }
        }
        if !public.is_empty() {
            kept.insert("portalCache".into(), serde_json::Value::Object(public));
        }
    }
    serde_json::Value::Object(kept)
}

fn cookie_storage_scope_allowed(cookie: &StoredCookie) -> bool {
    let scope = cookie.host_scope.trim_start_matches('.');
    cookie_domain_allowed(scope)
        && cookie.domain.as_deref().is_none_or(|domain| {
            let domain = domain.trim_start_matches('.');
            cookie_domain_allowed(domain) && domain.eq_ignore_ascii_case(scope)
        })
}

fn preserve_same_account(previous: &StoredState, cookies: &[StoredCookie]) -> bool {
    let old_auth: Vec<_> = previous
        .cookies
        .iter()
        .filter(|c| is_auth_cookie(c))
        .collect();
    let new_auth: Vec<_> = cookies.iter().filter(|c| is_auth_cookie(c)).collect();
    !old_auth.is_empty()
        && old_auth.len() == new_auth.len()
        && old_auth.iter().all(|old| {
            new_auth.iter().any(|new| {
                old.name == new.name
                    && old.value == new.value
                    && old.domain == new.domain
                    && old.path == new.path
                    && old.host_only == new.host_only
            })
        })
}

#[cfg(mobile)]
#[tauri::command]
pub(crate) fn get_system_accent(
    window: WebviewWindow<Wry>,
    app: AppHandle,
) -> Result<AccentResponse, String> {
    trusted_local_main(&window)?;
    let response: AccentResponse = app
        .state::<NativeSessionPlugin>()
        .0
        .run_mobile_plugin("systemAccent", ())
        .map_err(|_| "无法读取系统主题色".to_string())?;
    if !valid_hex_accent(&response.accent) {
        return Err("系统返回的主题色无效".into());
    }
    Ok(response)
}

#[cfg(any(mobile, test))]
fn valid_hex_accent(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
}

#[cfg(test)]
mod accent_tests {
    use super::valid_hex_accent;

    #[test]
    fn dynamic_accent_requires_six_hex_digits() {
        assert!(valid_hex_accent("#3553A2"));
        assert!(valid_hex_accent("#aBcDeF"));
        assert!(!valid_hex_accent("3553A2"));
        assert!(!valid_hex_accent("#3553AG"));
        assert!(!valid_hex_accent("#abc"));
    }
}

#[cfg(mobile)]
pub(crate) fn read_native_state(app: &AppHandle) -> Result<StoredState, String> {
    let plugin = app.state::<NativeSessionPlugin>();
    let response: SessionResponse = plugin
        .0
        .run_mobile_plugin("readSession", ())
        .map_err(|_| "无法读取设备加密会话".to_string())?;
    let Some(mut json) = response.session else {
        return Ok(StoredState::default());
    };
    if json.len() > MAX_SESSION_FILE_BYTES as usize {
        json.clear();
        return Err("设备加密会话尺寸异常".into());
    }
    let decoded = serde_json::from_str::<StoredState>(&json)
        .map_err(|_| "设备加密会话内容无法读取".to_string());
    json.clear();
    let mut state = decoded?;
    state.cookies = reject_untrusted_cookies(state.cookies);
    if !state.cookies.iter().any(is_auth_cookie) {
        state.profile = None;
    }
    if state.access_mode.is_empty() {
        state.access_mode = "auto".into();
    }
    Ok(state)
}

#[cfg(mobile)]
pub(crate) fn write_native_state(app: &AppHandle, state: &StoredState) -> Result<(), String> {
    if state.cookies.len() > 512 {
        return Err("会话 Cookie 数量超出安全上限".into());
    }
    let mut safe_state = state.clone();
    safe_state.cookies = reject_untrusted_cookies(safe_state.cookies);
    let mut session = serde_json::to_string(&safe_state).map_err(|_| "会话序列化失败")?;
    if session.len() > MAX_SESSION_FILE_BYTES as usize {
        session.clear();
        return Err("会话数据超出安全上限".into());
    }
    let plugin = app.state::<NativeSessionPlugin>();
    let result = plugin
        .0
        .run_mobile_plugin::<()>("writeSession", SessionPayload { session: &session })
        .map_err(|_| "设备安全存储写入失败；未使用明文回退".to_string());
    session.clear();
    result
}

#[cfg(mobile)]
async fn read_webview_cookies(
    plugin: &NativeSessionPlugin,
    window: &WebviewWindow<Wry>,
) -> Result<Vec<StoredCookie>, String> {
    let response: CookieResponse = plugin
        .0
        .run_mobile_plugin_with_webview_async(
            window.as_ref(),
            "readCookies",
            ReadCookiesPayload { urls: CAPTURE_URLS },
        )
        .await
        .map_err(|_| "无法安全读取校园 WebView 会话".to_string())?;
    Ok(reject_untrusted_cookies(response.cookies))
}

#[cfg(mobile)]
async fn restore_webview_cookies(
    plugin: &NativeSessionPlugin,
    window: &WebviewWindow<Wry>,
    cookies: &[StoredCookie],
) -> Result<(), String> {
    plugin
        .0
        .run_mobile_plugin_with_webview_async::<()>(
            window.as_ref(),
            "restoreCookies",
            CookiesPayload { cookies },
        )
        .await
        .map_err(|_| "无法恢复校园 WebView 会话".to_string())
}

#[cfg(mobile)]
#[tauri::command]
pub(crate) async fn open_service(
    window: WebviewWindow<Wry>,
    name: String,
    url: String,
    plugin: State<'_, NativeSessionPlugin>,
) -> Result<String, String> {
    trusted_local_main(&window)?;
    if !crate::is_allowed_service_url(&url) {
        return Err("该地址不在已知校园服务或官方目录范围内".into());
    }
    plugin
        .0
        .run_mobile_plugin_async::<()>("openService", serde_json::json!({"name": name, "url": url}))
        .await
        .map_err(|_| "无法打开校园服务页面".to_string())?;
    Ok("service-native".into())
}

#[cfg(mobile)]
#[tauri::command]
pub(crate) async fn close_service_window(
    window: WebviewWindow<Wry>,
    label: String,
    plugin: State<'_, NativeSessionPlugin>,
) -> Result<(), String> {
    trusted_local_main(&window)?;
    if label != "service-native" {
        return Err("服务窗口标识无效".into());
    }
    plugin
        .0
        .run_mobile_plugin_async::<()>("closeService", ())
        .await
        .map_err(|_| "无法关闭校园服务页面".to_string())
}
#[cfg(mobile)]
#[tauri::command]
pub(crate) async fn load_local_state(
    window: WebviewWindow<Wry>,
    app: AppHandle,
) -> Result<MobileLocalState, String> {
    trusted_local_main(&window)?;
    let state = read_native_state(&app)?;
    Ok(MobileLocalState::from(&state))
}

#[cfg(mobile)]
#[tauri::command]
pub(crate) async fn open_cas_login(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    plugin: State<'_, NativeSessionPlugin>,
) -> Result<(), String> {
    trusted_local_main(&window)?;
    let state = read_native_state(&app)?;
    if !state.cookies.is_empty() {
        restore_webview_cookies(&plugin, &window, &state.cookies).await?;
    }
    plugin
        .0
        .run_mobile_plugin_with_webview_async::<()>(
            window.as_ref(),
            "openLogin",
            serde_json::json!({ "url": CAS_LOGIN_URL }),
        )
        .await
        .map_err(|_| "无法打开学校统一认证页".to_string())
}

#[cfg(mobile)]
#[tauri::command]
pub(crate) async fn capture_login_state(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    plugin: State<'_, NativeSessionPlugin>,
) -> Result<MobileLocalState, String> {
    trusted_local_main(&window)?;
    let revision = SESSION_REVISION.fetch_add(1, Ordering::SeqCst) + 1;
    let cookies = read_webview_cookies(&plugin, &window).await?;
    if !cookies.iter().any(is_auth_cookie) {
        return Err("尚未读取到认证票据，请先在学校认证页完成登录".into());
    }
    let previous = read_native_state(&app).unwrap_or_default();
    let same_account = preserve_same_account(&previous, &cookies);
    let mut state = StoredState {
        cookies: cookies.clone(),
        profile: if same_account {
            previous.profile.clone()
        } else {
            None
        },
        credentials: if same_account {
            previous.credentials.clone()
        } else {
            None
        },
        data: if same_account {
            previous.data.clone()
        } else {
            durable_non_account_data(&previous.data)
        },
        ..previous.clone()
    };
    let sync = fetch_portal_profile(&mut state).await;
    if let Ok(profile) = &sync {
        if !same_account
            && previous
                .profile
                .as_ref()
                .is_some_and(|old| crate::same_profile_account(old, profile))
        {
            // Cookie values can rotate during a same-account web login. Restore
            // account-scoped caches only after the fresh profile proves identity.
            state.data = previous.data.clone();
            state.credentials = previous.credentials.clone();
        }
        state.profile = Some(profile.clone());
    }
    crate::write_current_state(&app, &state, revision)?;
    let _ = restore_webview_cookies(&plugin, &window, &state.cookies).await;
    let _ = plugin
        .0
        .run_mobile_plugin_async::<()>("closeLogin", ())
        .await;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("会话同步已取消".into());
    }
    let mut summary = MobileLocalState::from(&state);
    summary.sync_error = sync.err();
    Ok(summary)
}

#[cfg(mobile)]
#[tauri::command]
pub(crate) async fn clear_local_session(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    plugin: State<'_, NativeSessionPlugin>,
) -> Result<MobileLocalState, String> {
    trusted_local_main(&window)?;
    crate::SESSION_REVISION.fetch_add(1, Ordering::SeqCst);
    crate::browser_data::cancel_all();
    let _serial = crate::SESSION_OPERATIONS.lock().await;
    let _guard = crate::SESSION_WRITE
        .lock()
        .map_err(|_| "会话保存锁不可用")?;
    let state = read_native_state(&app).unwrap_or_default();
    plugin
        .0
        .run_mobile_plugin_with_webview::<()>(
            window.as_ref(),
            "clearCookies",
            CookiesPayload {
                cookies: &state.cookies,
            },
        )
        .map_err(|_| "无法清除校园 WebView Cookie".to_string())?;
    let durable = durable_non_account_data(&state.data);
    let cleared = StoredState {
        data: durable,
        ..StoredState::default()
    };
    write_native_state(&app, &cleared)?;
    let _ = plugin.0.run_mobile_plugin::<()>("closeService", ());
    let _ = plugin.0.run_mobile_plugin::<()>("closeLogin", ());
    for (label, remote) in app.webview_windows() {
        if label != "main" {
            let _ = remote.close();
        }
    }
    Ok(MobileLocalState::from(&cleared))
}

#[cfg(test)]
mod tests {
    use super::*;
    use url::Url;

    fn cookie(name: &str, value: &str, host: &str) -> StoredCookie {
        StoredCookie {
            name: name.into(),
            value: value.into(),
            domain: Some(host.into()),
            path: "/".into(),
            secure: true,
            http_only: true,
            host_scope: host.into(),
            host_only: true,
            expires: None,
            same_site: None,
        }
    }

    #[test]
    fn profile_identity_uses_uid_when_available_and_xgh_as_fallback() {
        let old = Profile {
            uid: "uid-1".into(),
            xgh: "xgh-1".into(),
            ..Profile::default()
        };
        assert!(crate::same_profile_account(
            &old,
            &Profile {
                uid: "uid-1".into(),
                xgh: "different".into(),
                ..Profile::default()
            }
        ));
        assert!(!crate::same_profile_account(
            &old,
            &Profile {
                uid: "uid-2".into(),
                xgh: "xgh-1".into(),
                ..Profile::default()
            }
        ));
        let fallback = Profile {
            xgh: "xgh-1".into(),
            ..Profile::default()
        };
        assert!(crate::same_profile_account(
            &fallback,
            &Profile {
                xgh: "xgh-1".into(),
                ..Profile::default()
            }
        ));
    }

    #[test]
    fn login_identity_accepts_uid_or_student_number() {
        let profile = Profile {
            uid: "uid-1".into(),
            xgh: "20260042".into(),
            ..Profile::default()
        };
        assert!(crate::profile_matches_login(&profile, "uid-1"));
        assert!(crate::profile_matches_login(&profile, "20260042"));
        assert!(!crate::profile_matches_login(&profile, "other"));
    }

    #[test]
    fn native_cookie_fixture_keeps_only_current_scoped_safe_records() {
        let good = cookie("CASTGC", "opaque-ticket", "pass.neu.edu.cn");
        let mut invalid_name = cookie("bad name", "opaque-ticket", "pass.neu.edu.cn");
        let mut invalid_value = cookie("CASTGC", "ticket; Path=/", "pass.neu.edu.cn");
        let foreign = cookie("CASTGC", "opaque-ticket", "neu.edu.cn.attacker.invalid");
        invalid_name.host_scope = "pass.neu.edu.cn".into();
        invalid_value.host_scope = "pass.neu.edu.cn".into();
        let accepted =
            reject_untrusted_cookies(vec![good.clone(), invalid_name, invalid_value, foreign]);
        assert_eq!(accepted, vec![good]);
        assert!(crate::is_neu_host("pass.neu.edu.cn"));
        assert!(!crate::is_neu_host("neu.edu.cn.attacker.invalid"));
    }

    #[test]
    fn native_snapshot_has_no_plaintext_cookie_or_credential_fields() {
        let mut state = StoredState::default();
        state
            .cookies
            .push(cookie("CASTGC", "private-ticket", "pass.neu.edu.cn"));
        state.credentials = Some(crate::auth::Credentials::default());
        let view = serde_json::to_value(MobileLocalState::from(&state)).unwrap();
        let summary = view.to_string();
        assert_eq!(view["hasSession"], true);
        assert!(view["syncError"].is_null());
        assert_eq!(view["accessMode"], "auto");
        assert_eq!(view["vpnOn"], false);
        let retained = durable_non_account_data(&serde_json::json!({
            "preferences": {"theme": "dark"},
            "credentials": {"password": "do-not-retain"},
            "portalCache": {"apps": ["local"], "dataCards": ["private"]}
        }));
        assert_eq!(retained["preferences"]["theme"], "dark");
        assert_eq!(retained["portalCache"]["apps"][0], "local");
        assert!(retained.get("credentials").is_none());
        assert!(retained["portalCache"].get("dataCards").is_none());
        assert!(!summary.contains("private-ticket"));
        assert!(!summary.contains("CASTGC"));
        assert!(!summary.contains("credentials"));
    }

    #[test]
    fn mobile_auth_cookie_fixture_is_restricted_to_expected_hosts() {
        let pass = cookie("CASTGC", "ticket", "pass.neu.edu.cn");
        assert!(is_auth_cookie(&pass));
        let bad = cookie("CASTGC", "ticket", "pass.neu.edu.cn.attacker.invalid");
        assert!(!is_auth_cookie(&bad));
        let mismatch = StoredCookie {
            domain: Some("attacker.invalid".into()),
            ..pass.clone()
        };
        assert!(!cookie_storage_scope_allowed(&mismatch));
        assert!(Url::parse("https://pass.neu.edu.cn/tpass/login").is_ok());
    }
}
