//! Reads the selected service WebView's native CookieManager, never document.cookie.
use crate::StoredCookie;
use tauri::WebviewWindow;

fn domain_allowed(target: &str, domain: &str) -> bool {
    match target {
        "mooc" => matches!(domain, "icourse163.org" | "www.icourse163.org"),
        "chaoxing" => domain == "chaoxing.com" || domain.ends_with(".chaoxing.com"),
        _ => false,
    }
}

#[cfg(windows)]
pub(super) async fn capture(
    window: WebviewWindow,
    target: &'static str,
) -> Result<Vec<StoredCookie>, String> {
    use webview2_com::{
        take_pwstr, GetCookiesCompletedHandler, Microsoft::Web::WebView2::Win32::*,
    };
    use windows::core::{Interface, BOOL, PCWSTR, PWSTR};
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let sender = std::sync::Arc::new(std::sync::Mutex::new(Some(sender)));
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
                                        if !domain_allowed(target, &domain) {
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
                                        if crate::cookie_is_current(&cookie) {
                                            saved.push(cookie);
                                        }
                                    }
                                }
                                Ok(saved)
                            })();
                            if let Some(sender) =
                                callback_sender.lock().ok().and_then(|mut s| s.take())
                            {
                                let _ = sender
                                    .send(result.map_err(|_| "读取平台 Cookie 失败".to_string()));
                            }
                            Ok(())
                        })),
                    )
                }
            })();
            if setup.is_err() {
                if let Some(sender) = sender.lock().ok().and_then(|mut s| s.take()) {
                    let _ = sender.send(Err("无法读取平台认证窗口".to_string()));
                }
            }
        })
        .map_err(|_| "无法访问平台认证窗口".to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(10), receiver)
        .await
        .map_err(|_| "平台 Cookie 读取超时".to_string())?
        .map_err(|_| "平台 Cookie 回调已关闭".to_string())?
}

#[cfg(mobile)]
pub(super) async fn capture(
    window: WebviewWindow,
    target: &'static str,
) -> Result<Vec<StoredCookie>, String> {
    let urls: &[&str] = match target {
        "mooc" => &["https://www.icourse163.org/"],
        "chaoxing" => &[
            "https://mooc1-api.chaoxing.com/",
            "https://mooc1.chaoxing.com/",
            "https://i.chaoxing.com/",
            "https://passport2.chaoxing.com/",
        ],
        _ => return Err("不支持的学习平台".into()),
    };
    let cookies = crate::mobile_session::service_cookies(&window, urls).await?;
    Ok(cookies
        .into_iter()
        .filter(|cookie| {
            let domain = cookie
                .domain
                .as_deref()
                .unwrap_or(&cookie.host_scope)
                .trim_start_matches('.')
                .to_ascii_lowercase();
            domain_allowed(target, &domain)
                && crate::cookie_is_current(cookie)
                && !cookie.name.is_empty()
                && !cookie.value.is_empty()
                && cookie.value.len() <= 16_384
                && cookie.path.starts_with('/')
        })
        .collect())
}

#[cfg(all(not(windows), not(mobile)))]
pub(super) async fn capture(
    _window: WebviewWindow,
    _target: &'static str,
) -> Result<Vec<StoredCookie>, String> {
    Err("当前平台需要原生学习平台 Cookie 桥".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_data_native_cookie_domains_do_not_cross_platforms() {
        assert!(domain_allowed("mooc", "icourse163.org"));
        assert!(domain_allowed("chaoxing", "mooc1-api.chaoxing.com"));
        for host in [
            "chaoxing.com.evil.test",
            "fakechaoxing.com",
            "neu.edu.cn",
            "icourse163.org",
        ] {
            assert!(!domain_allowed("chaoxing", host));
        }
        assert!(!domain_allowed("mooc", "other.icourse163.org"));
    }
}
