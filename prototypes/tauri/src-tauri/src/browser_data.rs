//! Fixed-script browser collection. The caller must authorize its invoking local main
//! window before calling `collect`; an AppHandle cannot establish caller identity.
//! Call `cancel(label)` before navigation/close and `cancel_all()` before logout or
//! account changes. Remote windows must have no Tauri IPC capabilities.
mod bridge;
mod learning;
mod native;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use url::Url;

use bridge::Collection;
pub use bridge::{cancel, cancel_all};

const GRADES: &str = include_str!("../../../../assets/bridges/grades.js");
const CARD: &str = include_str!("../../../../assets/bridges/card.js");
const CG: &str = include_str!("../../assets/bridges/cg.js");
const MAX_REPORT_BYTES: usize = 8 * 1024 * 1024;
const MAX_COURSES: usize = 1000;
const MAX_ASSIGNMENTS: usize = 20_000;

/// `target`: grades | card | cg | mooc | chaoxing. Only `month` (YYYY-MM)
/// and `previous` (same-account MOOC report) are consumed from `args`.
/// No caller-supplied script, HTTP URL, token, or root URL is executed.
/// Reports retain the Flutter bridge shapes, including partial-failure metadata.
pub async fn collect(
    app: &AppHandle,
    label: &str,
    target: &str,
    args: Value,
) -> Result<Value, String> {
    if !matches!(target, "grades" | "card" | "cg" | "mooc" | "chaoxing") {
        return Err("不支持的同步类型".into());
    }
    let main = app.get_webview_window("main").ok_or("本地主窗口已关闭")?;
    crate::trusted_local_main(&main)?;
    if label == "main" {
        return Err("不能在应用主窗口采集业务数据".into());
    }
    #[cfg(not(mobile))]
    let window = app.get_webview_window(label).ok_or("业务窗口已关闭")?;
    #[cfg(not(mobile))]
    let url = window.url().map_err(|_| "无法读取业务窗口地址")?;
    #[cfg(mobile)]
    let (window, url) = {
        if label != "service-native" {
            return Err("服务窗口标识无效".into());
        }
        let url = crate::mobile_session::service_url(app).await?;
        (main, url)
    };
    let arguments = arguments(target, &url, &args)?;
    let collection = Collection::start(window, label, url.as_str()).await?;
    // Dropping this future cancels the token, including command/runtime shutdown.
    let result = tokio::time::timeout(std::time::Duration::from_secs(600), async {
        let report = match target {
            "grades" => collection.parse(GRADES, arguments).await?,
            "card" => collection.parse(CARD, arguments).await?,
            "cg" => collection.parse(CG, arguments).await?,
            _ => learning::collect(&collection, target, args.get("previous")).await?,
        };
        collection.check().await?;
        validate_report(&report)?;
        Ok(report)
    })
    .await
    .map_err(|_| "同步超时，请稍后重试".to_string())?;
    result
}

fn arguments(target: &str, url: &Url, args: &Value) -> Result<Value, String> {
    if !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return Err("业务页面地址不受信任".into());
    }
    let host = url.host_str().unwrap_or("");
    let expected = match target {
        "grades" => "jwxt.neu.edu.cn",
        "card" => "ecard.neu.edu.cn",
        "cg" => "neucsecg.neu.edu.cn",
        _ => "",
    };
    // WebVPN routes are restricted to the encrypted host of the selected target.
    let marker = match target {
        "grades" => "/jwapp/",
        "card" => "/selfsearch/",
        "cg" => "/assignment/",
        _ => "",
    };
    let prefix = if host == "webvpn.neu.edu.cn" && !marker.is_empty() {
        if url.scheme() != "https" {
            return Err("网关需要 HTTPS".into());
        }
        let Some((prefix, _)) = url.path().split_once(marker) else {
            return Err("请进入业务系统后同步".into());
        };
        // Known Wengine AES-CFB host ciphertexts, not caller-controlled URLs.
        let encrypted = match target {
            "grades" => "62304135386136393339346365373340baf6bc2bc4cb43c8bc1d6f66c806db",
            "card" => "62304135386136393339346365373340b5e2a52d8e8b48d8e7566e77934bd689",
            "cg" => "62304135386136393339346365373340bee4b13c99c045dabc166e66c800d1923982a3",
            _ => unreachable!(),
        };
        if prefix != format!("/http/{encrypted}") && prefix != format!("/https/{encrypted}") {
            return Err("网关业务地址不匹配".into());
        }
        prefix.to_string()
    } else {
        let valid = match target {
            "mooc" | "chaoxing" => learning::accepts(target, url),
            _ => host == expected,
        };
        if !valid {
            return Err("当前页面与同步类型不匹配".into());
        }
        String::new()
    };
    match target {
        "card" => {
            let month = args
                .get("month")
                .and_then(Value::as_str)
                .ok_or("请选择流水月份 YYYY-MM")?;
            if !valid_month(month) {
                return Err("流水月份格式应为 YYYY-MM".into());
            }
            Ok(json!({"month": month}))
        }
        "cg" => {
            let mut root = url.clone();
            root.set_path(&format!("{prefix}/assignment/index.jsp"));
            root.set_query(None);
            root.set_fragment(None);
            Ok(
                json!({"rootURL": root.as_str(), "originalRootURL": "http://neucsecg.neu.edu.cn/assignment/index.jsp"}),
            )
        }
        _ => Ok(json!({})),
    }
}

fn valid_month(month: &str) -> bool {
    month.len() == 7
        && month.is_ascii()
        && month.as_bytes()[4] == b'-'
        && month[..4].bytes().all(|c| c.is_ascii_digit())
        && month[5..].bytes().all(|c| c.is_ascii_digit())
        && month[..4]
            .parse::<u16>()
            .is_ok_and(|n| (1900..=9999).contains(&n))
        && month[5..]
            .parse::<u8>()
            .is_ok_and(|n| (1..=12).contains(&n))
}

fn validate_report(report: &Value) -> Result<(), String> {
    if !report.is_object() {
        return Err("网页返回格式异常".into());
    }
    if let Some(error) = report.get("error").and_then(Value::as_str) {
        return Err(error.into());
    }
    for (field, limit) in [
        ("courses", MAX_COURSES),
        ("assignments", MAX_ASSIGNMENTS),
        ("warnings", 1000),
    ] {
        if report
            .get(field)
            .and_then(Value::as_array)
            .is_some_and(|rows| rows.len() > limit)
        {
            return Err(format!("{field}超过单次同步上限，请在网页查看"));
        }
    }
    if serde_json::to_vec(report)
        .map_err(|_| "报告序列化失败")?
        .len()
        > MAX_REPORT_BYTES
    {
        return Err("同步报告过大，请在网页查看".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_data_targets_and_arguments_are_fixed() {
        let cg = Url::parse("http://neucsecg.neu.edu.cn/assignment/test.jsp?x=1").unwrap();
        let value = arguments(
            "cg",
            &cg,
            &json!({"rootURL":"https://evil.test/", "script":"evil()"}),
        )
        .unwrap();
        assert_eq!(
            value["rootURL"],
            "http://neucsecg.neu.edu.cn/assignment/index.jsp"
        );
        assert!(arguments(
            "mooc",
            &Url::parse("https://icourse163.org.evil.test/").unwrap(),
            &json!({})
        )
        .is_err());
        assert!(arguments(
            "grades",
            &Url::parse("https://webvpn.neu.edu.cn/https/evil/jwapp/").unwrap(),
            &json!({})
        )
        .is_err());
    }
    #[test]
    fn browser_data_month_and_report_limits() {
        for valid in ["2026-02", "2024-12"] {
            assert!(valid_month(valid));
        }
        for invalid in ["2026-00", "2026-13", "2026-2", "0000-12", "汉字-01"] {
            assert!(!valid_month(invalid));
        }
        assert!(validate_report(&json!({"error":"expired"})).is_err());
        assert!(validate_report(&json!({"assignments":vec![0; MAX_ASSIGNMENTS+1]})).is_err());
    }
}
