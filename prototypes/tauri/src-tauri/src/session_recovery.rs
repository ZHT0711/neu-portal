//! Native-only decisions. A saved profile is neither a live ticket nor permission
//! to replay an unbound password. Pure rules are also run by test:native-policy.
use url::Url;

pub(crate) fn bound(
    account: &str,
    username: &str,
    has_password: bool,
    pending_challenge: bool,
) -> bool {
    has_password
        && !pending_challenge
        && !account.is_empty()
        && !account.chars().any(char::is_whitespace)
        && account == username
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Reply {
    Portal,
    Login,
    Interactive,
    Unknown,
}

/// Only the original portal, its HTTPS gateway and CAS may tell us that a
/// session expired. A transport failure, service error or arbitrary redirect
/// must never cause a credential submission.
pub(crate) fn classify(status: u16, raw: &str, html: &str) -> Reply {
    let Ok(url) = Url::parse(raw) else {
        return Reply::Unknown;
    };
    if url.scheme() != "https"
        || url.port_or_known_default() != Some(443)
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Reply::Unknown;
    }
    let cas = url.host_str() == Some("pass.neu.edu.cn") && url.path() == "/tpass/login";
    let portal = url.host_str() == Some("personal.neu.edu.cn")
        && (url.path() == "/portal" || url.path().starts_with("/portal/"));
    if !(cas || portal) || !(status == 401 || (200..300).contains(&status)) {
        return Reply::Unknown;
    }
    if html.contains("second_auth_form")
        || html.contains("当前设备需进行身份验证")
        || html.contains("name=\"captcha\"")
        || html.contains("name='captcha'")
        || html.contains("name=\"scendAuthCode\"")
        || html.contains("name='scendAuthCode'")
    {
        return Reply::Interactive;
    }
    let form = (html.contains("name=\"lt\"") || html.contains("name='lt'"))
        && html.contains("execution")
        && (html.contains("password") || html.contains("用户名"));
    if status == 401 || cas || form {
        Reply::Login
    } else {
        Reply::Portal
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const PORTAL: &str = "https://personal.neu.edu.cn/portal";
    const CAS: &str = "https://pass.neu.edu.cn/tpass/login";
    const LOGIN: &str = r#"<input name='lt'><input name="execution"><input type="password">"#;

    #[test]
    fn only_exact_verified_bindings_are_eligible() {
        assert!(bound("0042", "0042", true, false));
        for (account, candidate) in [
            ("", ""),
            ("  ", "  "),
            ("0042", "42"),
            ("A", "B"),
            ("A", ""),
            (" A", " A"),
        ] {
            assert!(!bound(account, candidate, true, false));
        }
        assert!(!bound("42", "42", false, false));
        assert!(!bound("42", "42", true, true));
    }

    #[test]
    fn only_confirmed_login_responses_allow_a_single_recovery() {
        assert_eq!(classify(200, PORTAL, "profile"), Reply::Portal);
        assert_eq!(classify(401, PORTAL, ""), Reply::Login);
        assert_eq!(classify(200, PORTAL, LOGIN), Reply::Login);
        assert_eq!(classify(200, CAS, LOGIN), Reply::Login);
        for challenge in [
            "second_auth_form",
            "当前设备需进行身份验证",
            "<input name='captcha'>",
        ] {
            assert_eq!(classify(200, CAS, challenge), Reply::Interactive);
        }
        for status in [302, 403, 408, 429, 500, 502, 503, 504] {
            assert_eq!(classify(status, CAS, LOGIN), Reply::Unknown);
        }
        for url in [
            "http://pass.neu.edu.cn/tpass/login",
            "https://pass.neu.edu.cn/help",
            "https://pass.neu.edu.cn:9443/tpass/login",
            "https://example.invalid/?pass.neu.edu.cn",
            "https://a@personal.neu.edu.cn/portal",
            "https://personal.neu.edu.cn.example.invalid/portal",
            "https://webvpn.neu.edu.cn/login",
            "https://webvpn.neu.edu.cn/https/fake/portal",
            "https://personal.neu.edu.cn/unrelated",
        ] {
            assert_eq!(classify(401, url, LOGIN), Reply::Unknown);
        }
    }
}
