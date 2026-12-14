use serde::{Deserialize, Serialize};
#[cfg(mobile)]
use std::sync::atomic::Ordering;
use tauri::{
    plugin::{Builder, TauriPlugin},
    Wry,
};
#[cfg(mobile)]
use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::{cookie_applies_to_host, cookie_domain_allowed, cookie_is_current, StoredCookie};
#[cfg(any(mobile, test))]
use crate::{
    durable_non_account_data, is_auth_cookie, LocalStateView as MobileLocalState, StoredState,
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

fn cookie_storage_scope_allowed(cookie: &StoredCookie) -> bool {
    let scope = cookie.host_scope.trim_start_matches('.');
    cookie_domain_allowed(scope)
        && cookie.domain.as_deref().is_none_or(|domain| {
            let domain = domain.trim_start_matches('.');
            cookie_domain_allowed(domain) && domain.eq_ignore_ascii_case(scope)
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
    // Keep the native account binding. LocalStateView redacts expired sessions.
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
pub(crate) async fn service_url(app: &AppHandle) -> Result<url::Url, String> {
    #[derive(Deserialize)]
    struct ServiceInfo {
        url: String,
    }
    let plugin = app.state::<NativeSessionPlugin>();
    let info: ServiceInfo = plugin
        .0
        .run_mobile_plugin_async("serviceInfo", ())
        .await
        .map_err(|_| "业务窗口已关闭".to_string())?;
    if !crate::is_allowed_service_url(&info.url) {
        return Err("业务页面地址不受信任".into());
    }
    url::Url::parse(&info.url).map_err(|_| "业务页面地址无效".into())
}

// Private native bridge: no public Tauri command accepts caller-provided scripts.
#[cfg(mobile)]
pub(crate) async fn evaluate_service(app: &AppHandle, script: String) -> Result<String, String> {
    #[derive(Deserialize)]
    struct Evaluation {
        value: String,
    }
    let plugin = app.state::<NativeSessionPlugin>();
    let result: Evaluation = plugin
        .0
        .run_mobile_plugin_async("evaluateService", serde_json::json!({"script": script}))
        .await
        .map_err(|_| "无法执行固定采集脚本，业务页面可能已关闭".to_string())?;
    Ok(result.value)
}

#[cfg(mobile)]
pub(crate) async fn service_cookies(
    window: &WebviewWindow<Wry>,
    urls: &[&str],
) -> Result<Vec<StoredCookie>, String> {
    let plugin = window.app_handle().state::<NativeSessionPlugin>();
    let response: CookieResponse = plugin
        .0
        .run_mobile_plugin_with_webview_async(
            window.as_ref(),
            "readCookies",
            ReadCookiesPayload { urls },
        )
        .await
        .map_err(|_| "无法读取学习平台会话".to_string())?;
    Ok(response.cookies)
}

#[cfg(mobile)]
#[tauri::command]
pub(crate) async fn open_service(
    window: WebviewWindow<Wry>,
    app: AppHandle,
    name: String,
    url: String,
    plugin: State<'_, NativeSessionPlugin>,
) -> Result<String, String> {
    trusted_local_main(&window)?;
    if !crate::is_allowed_service_url(&url) {
        return Err("该地址不在已知校园服务或官方目录范围内".into());
    }
    let revision = SESSION_REVISION.load(Ordering::SeqCst);
    let _serial = crate::SESSION_OPERATIONS.lock().await;
    let (destination, state) = crate::prepare_service_destination(&app, &url, revision).await?;
    crate::browser_data::cancel("service-native");
    if !state.cookies.is_empty() {
        restore_webview_cookies(&plugin, &window, &state.cookies).await?;
    }
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("服务打开已取消".into());
    }
    plugin
        .0
        .run_mobile_plugin_async::<()>(
            "openService",
            serde_json::json!({"name": name, "url": destination.as_str()}),
        )
        .await
        .map_err(|_| "无法打开校园服务页面".to_string())?;
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        let _ = plugin
            .0
            .run_mobile_plugin_async::<()>("closeService", ())
            .await;
        return Err("服务打开已取消".into());
    }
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
    crate::browser_data::cancel(&label);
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
    let revision = crate::begin_session_change()?;
    let _serial = crate::SESSION_OPERATIONS.lock().await;
    let state = read_native_state(&app)?;
    if !state.cookies.is_empty() {
        restore_webview_cookies(&plugin, &window, &state.cookies).await?;
    }
    if revision != SESSION_REVISION.load(Ordering::SeqCst) {
        return Err("认证操作已取消".into());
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
    crate::browser_data::cancel_all();
    let revision = crate::begin_session_change()?;
    let _serial = crate::SESSION_OPERATIONS.lock().await;
    let cookies = read_webview_cookies(&plugin, &window).await?;
    if !cookies.iter().any(is_auth_cookie) {
        return Err("尚未读取到认证票据，请先在学校认证页完成登录".into());
    }
    let previous = read_native_state(&app).unwrap_or_default();
    let mut state = crate::state_after_capture(previous.clone(), cookies);
    let sync = fetch_portal_profile(&mut state).await;
    if let Ok(profile) = &sync {
        crate::accept_captured_profile(&mut state, &previous, profile.clone());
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
    let revision = crate::begin_session_change()?;
    crate::browser_data::cancel_all();
    let _serial = crate::SESSION_OPERATIONS.lock().await;
    // Persist logout before awaiting any WebView callback. A failed or stalled
    // cleanup must never leave a password available for the next cold start.
    let state = read_native_state(&app).unwrap_or_default();
    let cleared = StoredState {
        data: durable_non_account_data(&state.data),
        ..StoredState::default()
    };
    crate::write_current_state(&app, &cleared, revision)?;
    let mut view = MobileLocalState::from(&cleared);
    for command in ["closeService", "closeLogin", "clearCookies"] {
        if plugin
            .0
            .run_mobile_plugin_async::<()>(command, ())
            .await
            .is_err()
        {
            view.sync_error = Some("本机会话已清除，网页数据未完全清理，请重试。".into());
            view.recovery = Some(crate::Recovery::Manual);
        }
    }
    for (label, remote) in app.webview_windows() {
        if label != "main" {
            let _ = remote.close();
        }
    }
    Ok(view)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Profile;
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
