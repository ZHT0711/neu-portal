//! Portal payload adapters. Transport owns routing, redirects and session recovery.
use chrono::{Datelike, Duration, Local, NaiveDate, NaiveDateTime, TimeZone, Timelike};
use futures_util::{stream, StreamExt};
use serde_json::{json, Map, Value};
use std::future::Future;
use url::Url;

const PORTAL: &str = "https://personal.neu.edu.cn/portal";
const JWXT: &str = "https://jwxt.neu.edu.cn/";
const CALENDAR: &str = "jwapp/sys/homeapp/api/home/student/schoolCalendars.do";
const SCORES: &str = "jwapp/sys/homeapp/api/home/student/scores.do";

fn text(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

fn dart_text(value: &Value) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Array(items) => format!(
            "[{}]",
            items.iter().map(dart_text).collect::<Vec<_>>().join(", ")
        ),
        Value::Object(items) => format!(
            "{{{}}}",
            items
                .iter()
                .map(|(k, v)| format!("{k}: {}", dart_text(v)))
                .collect::<Vec<_>>()
                .join(", ")
        ),
        _ => text(value),
    }
}

fn number(value: &Value) -> i64 {
    text(value).parse().unwrap_or(0)
}

fn fallback<'a>(value: &'a Value, first: &str, second: &str) -> &'a Value {
    if value[first].is_null() {
        &value[second]
    } else {
        &value[first]
    }
}

fn rows(value: &Value) -> impl Iterator<Item = &Value> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter(|v| v.is_object())
}

fn endpoint(base: &str, path: &str, query: &[(&str, &str)]) -> String {
    let mut url = Url::parse(&format!("{}/{path}", base.trim_end_matches('/')))
        .expect("fixed campus API URL");
    if !query.is_empty() {
        url.query_pairs_mut().extend_pairs(query.iter().copied());
    }
    url.into()
}

fn document_json(document: crate::transport::Document) -> Result<Value, String> {
    let url = Url::parse(&document.url).ok();
    if matches!(document.status, 401 | 403)
        || url.as_ref().is_some_and(|u| {
            u.host_str() == Some("pass.neu.edu.cn")
                || u.path().contains("/tpass/login")
                || u.path().contains("/cas/login")
        })
    {
        return Err("当前线路需要重新认证".into());
    }
    if !(200..300).contains(&document.status) {
        return Err(format!("门户暂时不可用（{}）", document.status));
    }
    if document.text.trim().is_empty() {
        return Err("接口返回为空".into());
    }
    serde_json::from_str(&document.text).map_err(|_| "接口返回格式异常（可能需要重新认证）".into())
}

fn portal_payload(value: Value) -> Result<Value, String> {
    if !value.is_object() {
        return Err("接口返回格式异常".into());
    }
    if let Some(code) = value["e"].as_i64() {
        if code != 0 {
            let message = if value["m"].is_null() {
                "接口错误".into()
            } else {
                text(&value["m"])
            };
            return Err(format!("{message}（代码 {code}）"));
        }
    }
    match value.get("d") {
        None | Some(Value::Null) => Ok(json!({})),
        Some(data) if data.is_object() => Ok(data.clone()),
        _ => Err("接口返回格式异常".into()),
    }
}

async fn api(
    state: &mut crate::StoredState,
    path: &str,
    query: &[(&str, &str)],
) -> Result<Value, String> {
    let url = endpoint(PORTAL, path, query);
    let document = crate::transport::request(state, "GET", &url, None, None, Some(PORTAL)).await?;
    portal_payload(document_json(document)?)
}

fn parse_apps(data: &Value) -> Value {
    Value::Array(
        rows(&data["list"])
            .filter_map(|app| {
                let name = text(&app["name"]);
                if name.is_empty() {
                    return None;
                }
                Some(json!({
                    "name": name, "appId": text(&app["id"]),
                    "url": text(fallback(app, "url", "mobile_url")),
                    "mobileUrl": text(&app["mobile_url"]), "iconUrl": text(&app["icon"]),
                    "desc": text(&app["dsc"]),
                    "category": text(&app["category_name"]).split(',').next().unwrap_or("").trim(),
                    "visits": number(&app["fwl"])
                }))
            })
            .collect(),
    )
}

pub async fn apps(state: &mut crate::StoredState) -> Result<Value, String> {
    Ok(parse_apps(
        &api(
            state,
            "appmarket/frontend/default/getApp",
            &[("limit", "999"), ("type", "all"), ("cate_id", "")],
        )
        .await?,
    ))
}

fn news_category(tabs: &Value) -> (String, String) {
    let list: Vec<_> = rows(&tabs["list"]).collect();
    match list
        .iter()
        .find(|tab| text(&tab["name"]) == "东大要闻")
        .or(list.first())
    {
        Some(tab) => (text(&tab["id"]), text(&tab["name"])),
        None => ("1244bca0563f72ea134e4d78973c6911".into(), "东大要闻".into()),
    }
}

fn parse_news(data: &Value, category: &str) -> Value {
    Value::Array(
        rows(&data["list"])
            .filter_map(|item| {
                let title = text(&item["title"]);
                if title.is_empty() {
                    return None;
                }
                Some(json!({
                    "id": text(fallback(item, "id", "contentid")), "title": title,
                    "date": text(&item["publish_time"]).split(' ').next().unwrap_or(""),
                    "category": category, "url": text(&item["url"]), "picUrl": text(&item["picurl"])
                }))
            })
            .collect(),
    )
}

pub async fn news(state: &mut crate::StoredState) -> Result<Value, String> {
    let tabs = api(
        state,
        "news/frontend/default/tabs",
        &[("system", ""), ("need_num", "1")],
    )
    .await?;
    let (id, name) = news_category(&tabs);
    let data = api(
        state,
        "news/frontend/default/news-list",
        &[
            ("system", ""),
            ("cid", &id),
            ("need_all", "0"),
            ("page", "1"),
            ("pageSize", "12"),
            ("keyword", ""),
            ("year", ""),
            ("month", ""),
            ("publisher", ""),
        ],
    )
    .await?;
    Ok(parse_news(&data, &name))
}

fn parse_todos(data: &Value) -> Value {
    Value::Array(rows(&data["list"]).map(|todo| json!({
        "title": text(&todo["third_app_name"]), "instance": text(&todo["third_inst_name"]),
        "node": todo["node_name"].as_array().and_then(|a| a.last()).map(text).unwrap_or_else(|| "处理中".into()),
        "percent": number(&todo["percent"]),
        "time": text(&todo["inst_created"]).split('.').next().unwrap_or(""),
        "url": text(fallback(todo, "form_mobile_url_view", "form_url_view"))
    })).collect())
}

pub async fn todos(state: &mut crate::StoredState) -> Result<Value, String> {
    Ok(parse_todos(
        &api(
            state,
            "personal/frontend/task/apply",
            &[("type", "all"), ("page", "1"), ("pageSize", "10")],
        )
        .await?,
    ))
}

fn card_items(data: &Value) -> Vec<Value> {
    rows(&data["data"])
        .filter(|item| !text(&item["name"]).is_empty())
        .cloned()
        .collect()
}

fn card_value(detail: &Value) -> String {
    let inner = &detail["data"];
    for candidate in [&inner["value"], &inner["data"], &inner["text"], inner] {
        if candidate.is_null() {
            continue;
        }
        let value = dart_text(candidate);
        // Dart String.length counts UTF-16 code units, not UTF-8 bytes.
        if !value.is_empty() && value.encode_utf16().count() <= 12 {
            return value;
        }
    }
    "—".into()
}

async fn card_detail_jobs<T, F, Fut, O>(items: Vec<T>, run: F) -> Vec<(usize, O)>
where
    F: Fn(T) -> Fut,
    Fut: Future<Output = O>,
{
    stream::iter(items.into_iter().enumerate())
        .map(|(index, item)| {
            let future = run(item);
            async move { (index, future.await) }
        })
        .buffer_unordered(4)
        .collect()
        .await
}

#[cfg(test)]
async fn ordered_card_jobs<T, F, Fut, O>(items: Vec<T>, run: F) -> Vec<O>
where
    F: Fn(T) -> Fut,
    Fut: Future<Output = O>,
{
    let mut completed = card_detail_jobs(items, run).await;
    completed.sort_by_key(|(index, _)| *index);
    completed.into_iter().map(|(_, result)| result).collect()
}

/// Merge only Set-Cookie mutations produced by this fork. Each response receives
/// a process-wide revision before its mutation is recorded, so a stale fork
/// cannot overwrite or resurrect a cookie changed by a later response.
fn merge_cookie_delta(
    target: &mut crate::StoredState,
    baseline: &crate::StoredState,
    fork: &crate::StoredState,
) {
    for (key, revision) in &fork.cookie_response_revisions {
        if baseline.cookie_response_revisions.get(key) == Some(revision)
            || target
                .cookie_response_revisions
                .get(key)
                .is_some_and(|current| current >= revision)
        {
            continue;
        }
        target.cookies.retain(|cookie| {
            !(cookie.name == key.0 && cookie.domain == key.1 && cookie.path == key.2)
        });
        if let Some(cookie) = fork
            .cookies
            .iter()
            .find(|cookie| cookie.name == key.0 && cookie.domain == key.1 && cookie.path == key.2)
        {
            target.cookies.push(cookie.clone());
        }
        target
            .cookie_response_revisions
            .insert(key.clone(), *revision);
    }
}

pub async fn data_cards(state: &mut crate::StoredState) -> Result<Value, String> {
    let items = card_items(
        &api(
            state,
            "personal/frontend/data/items",
            &[("type", "personal_data")],
        )
        .await?,
    );
    let baseline = state.clone();
    let mut completed = card_detail_jobs(items, |item| {
        let mut fork = baseline.clone();
        async move {
            let id = text(&item["id"]);
            let value = if id.is_empty() {
                "—".into()
            } else {
                match api(&mut fork, "personal/frontend/data/detail", &[("id", &id)]).await {
                    Ok(data) => card_value(&data),
                    Err(_) => "—".into(),
                }
            };
            (
                json!({"name": text(&item["name"]), "value": value, "unit": ""}),
                fork,
            )
        }
    })
    .await;
    // Per-response stamps decide conflicting cookie mutations; the final sort
    // below only restores catalog order for the visible cards.
    for (_, (_, fork)) in &completed {
        merge_cookie_delta(state, &baseline, fork);
    }
    completed.sort_by_key(|(index, _)| *index);
    let cards = completed.into_iter().map(|(_, (card, _))| card).collect();
    Ok(Value::Array(cards))
}

fn parse_hot_search(value: &Value) -> Result<Value, String> {
    if !value.is_object() {
        return Err("接口返回格式异常".into());
    }
    if value["e"] != json!(0) {
        return Ok(json!([]));
    }
    let list = value["d"]["list"].as_array();
    Ok(Value::Array(
        list.into_iter()
            .flatten()
            .map(dart_text)
            .filter(|s| !s.is_empty())
            .map(Value::String)
            .collect(),
    ))
}

pub async fn hot_search(state: &mut crate::StoredState) -> Result<Value, String> {
    let url = endpoint(PORTAL, "frontend/search/hot", &[("pageSize", "8")]);
    let document = crate::transport::request(state, "GET", &url, None, None, Some(PORTAL)).await?;
    parse_hot_search(&document_json(document)?)
}

fn dashboard_field(
    out: &mut Map<String, Value>,
    errors: &mut Map<String, Value>,
    key: &str,
    result: Result<Value, String>,
) {
    match result {
        Ok(value) => {
            out.insert(key.into(), value);
        }
        Err(error) => {
            errors.insert(key.into(), Value::String(error));
        }
    }
}

async fn dashboard_job(
    key: &'static str,
    baseline: crate::StoredState,
) -> (&'static str, Result<Value, String>, crate::StoredState) {
    let mut fork = baseline;
    let result = match key {
        "apps" => apps(&mut fork).await,
        "news" => news(&mut fork).await,
        "todos" => todos(&mut fork).await,
        "dataCards" => data_cards(&mut fork).await,
        "hotSearches" => hot_search(&mut fork).await,
        _ => unreachable!(),
    };
    (key, result, fork)
}

pub async fn dashboard(state: &mut crate::StoredState) -> Result<Value, String> {
    // Keep the five reads concurrent, but merge each fork as it completes.
    // Cookie rotations/deletions are response-order state, not catalog-order
    // state; merging a fixed join tuple could let an older response overwrite
    // a later refresh or resurrect a cookie deleted by a later response.
    let baseline = state.clone();
    let jobs = futures_util::stream::FuturesUnordered::new();
    jobs.push(dashboard_job("apps", baseline.clone()));
    jobs.push(dashboard_job("news", baseline.clone()));
    jobs.push(dashboard_job("todos", baseline.clone()));
    jobs.push(dashboard_job("dataCards", baseline.clone()));
    jobs.push(dashboard_job("hotSearches", baseline.clone()));
    let mut completed = jobs.collect::<Vec<_>>().await;
    let mut out = Map::new();
    let mut errors = Map::new();
    if let Some(profile) = &state.profile {
        out.insert(
            "profile".into(),
            serde_json::to_value(profile).map_err(|e| e.to_string())?,
        );
    }
    for (key, result, fork) in completed.drain(..) {
        merge_cookie_delta(state, &baseline, &fork);
        dashboard_field(&mut out, &mut errors, key, result);
    }
    out.insert("errors".into(), Value::Object(errors));
    Ok(Value::Object(out))
}

fn week_bounds(start: &str) -> Result<(NaiveDate, i64, i64), String> {
    let date = NaiveDate::parse_from_str(start, "%Y-%m-%d")
        .map_err(|_| "日期格式应为 YYYY-MM-DD".to_string())?;
    let sunday = date
        .checked_sub_signed(Duration::days(date.weekday().num_days_from_sunday().into()))
        .ok_or_else(|| "日期超出范围".to_string())?;
    let next = sunday
        .checked_add_signed(Duration::days(7))
        .ok_or_else(|| "日期超出范围".to_string())?;
    let local = |date: NaiveDate| {
        Local
            .from_local_datetime(&date.and_hms_opt(0, 0, 0).unwrap())
            .earliest()
            .map(|dt| dt.timestamp_millis())
            .ok_or_else(|| "日期超出本地时区范围".to_string())
    };
    Ok((sunday, local(sunday)?, local(next)? - 1000))
}

fn event_time(value: &Value) -> Option<NaiveDateTime> {
    let value = text(value);
    NaiveDateTime::parse_from_str(&value, "%Y-%m-%d %H:%M:%S%.f")
        .or_else(|_| NaiveDateTime::parse_from_str(&value, "%Y-%m-%dT%H:%M:%S%.f"))
        .or_else(|_| chrono::DateTime::parse_from_rfc3339(&value).map(|date| date.naive_local()))
        .ok()
}

fn collection_values(value: &Value) -> Vec<&Value> {
    match value {
        Value::Array(list) => list.iter().collect(),
        Value::Object(map) => map.values().collect(),
        _ => Vec::new(),
    }
}

fn parse_week(data: &Value) -> Value {
    let mut out = Vec::new();
    if let Some(days) = data["data"]["day"].as_object() {
        for (date, slots) in days {
            let Ok(day) = NaiveDate::parse_from_str(date, "%Y-%m-%d") else {
                continue;
            };
            for slot in collection_values(slots) {
                if !(slot.is_array()
                    || slot
                        .as_object()
                        .is_some_and(|map| map.values().any(Value::is_object)))
                {
                    continue;
                }
                for event in collection_values(slot) {
                    let name = text(&event["con"]);
                    if !event.is_object() || name.is_empty() {
                        continue;
                    }
                    let (Some(start), Some(end)) =
                        (event_time(&event["start_time"]), event_time(&event["end"]))
                    else {
                        continue;
                    };
                    let room = text(&event["location"]).trim().to_string();
                    out.push(json!({
                        "date": day.to_string(),
                        "slot": {"weekday": day.weekday().number_from_monday(),
                            "startMinutes": start.hour() * 60 + start.minute(),
                            "endMinutes": end.hour() * 60 + end.minute(),
                            "name": name, "room": if room.is_empty() { "待定" } else { &room },
                            "teacher": "", "kind": "course", "weekStart": 1, "weekEnd": 99}
                    }));
                }
            }
        }
    }
    Value::Array(out)
}

pub async fn week(state: &mut crate::StoredState, start: &str) -> Result<Value, String> {
    let (_, start, end) = week_bounds(start)?;
    let data = api(
        state,
        "schedule/frontend/default/week-list",
        &[
            ("calendar_id", "0"),
            ("classify[]", "1"),
            ("classify[]", "2"),
            ("classify[]", "3"),
            ("classify[]", "4"),
            ("classify[]", "5"),
            ("classify[]", "6"),
            ("start", &start.to_string()),
            ("end", &end.to_string()),
        ],
    )
    .await?;
    Ok(parse_week(&data))
}

fn validate_academic(value: &Value) -> Result<(), String> {
    if value.is_object()
        && (matches!(text(&value["code"]).as_str(), "0" | "200") || value["success"] == true)
    {
        return Ok(());
    }
    let message = fallback(value, "msg", "message");
    Err(if !value.is_object() {
        "教务返回格式异常".into()
    } else if message.is_null() {
        "教务数据读取失败".into()
    } else {
        text(message)
    })
}

fn academic_records(value: &Value) -> Vec<&Value> {
    if value.is_array() {
        return rows(value).collect();
    }
    if let Some(map) = value.as_object() {
        for key in ["datas", "data", "rows", "list"] {
            if let Some(value) = map.get(key) {
                return academic_records(value);
            }
        }
    }
    Vec::new()
}

fn finite_number(value: &Value) -> Option<f64> {
    text(value)
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite())
}

fn parse_semester(payload: &Value, code: &str, name: &str, current: bool) -> Result<Value, String> {
    validate_academic(payload)?;
    let courses: Vec<_> = academic_records(payload).into_iter().filter_map(|course| {
        let name = text(&course["courseName"]);
        if name.is_empty() { return None; }
        let score = finite_number(&course["score"]);
        Some(json!({
            "name": name, "credit": finite_number(&course["credit"]).unwrap_or(0.0),
            "category": text(&course["courseType"]), "score": score,
            "scoreRaw": if score.is_some() { String::new() } else { text(&course["score"]).trim().to_string() }
        }))
    }).collect();
    Ok(json!({"name": name, "termCode": code, "current": current, "courses": courses}))
}

fn grade_report(
    semesters: Vec<Value>,
    failed: Vec<String>,
    errors: Map<String, Value>,
) -> Result<Value, String> {
    if semesters.is_empty() {
        return Err("本次未读取到成绩，请重试或在教务网页同步".into());
    }
    Ok(json!({"semesters": semesters, "failedTerms": failed, "termErrors": errors}))
}

pub(crate) fn merge_grade_cache(mut report: Value, previous: &Value) -> Value {
    let failed = report["failedTerms"].as_array().cloned().unwrap_or_default();
    if let Some(semesters) = report["semesters"].as_array_mut() {
        for old in previous["semesters"].as_array().into_iter().flatten() {
            let code = &old["termCode"];
            if code.is_string()
                && failed.contains(code)
                && !semesters.iter().any(|term| term["termCode"] == *code)
            {
                semesters.push(old.clone());
            }
        }
    }
    report
}

pub(crate) fn browser_grade_report(raw: &Value) -> Result<Value, String> {
    let mut semesters = Vec::new();
    let mut failed = Vec::new();
    let mut errors = Map::new();
    for term in raw["semesters"].as_array().into_iter().flatten() {
        let code = text(&term["code"]);
        if code.is_empty() {
            continue;
        }
        match parse_semester(
            &term["response"],
            &code,
            &text(&term["name"]),
            term["current"] == true,
        ) {
            Ok(semester) => semesters.push(semester),
            Err(error) => {
                failed.push(code.clone());
                errors.insert(code, Value::String(error));
            }
        }
    }
    grade_report(semesters, failed, errors)
}

async fn academic_get(
    state: &mut crate::StoredState,
    path: &str,
    query: &[(&str, &str)],
) -> Result<Value, String> {
    let url = endpoint(JWXT, path, query);
    document_json(crate::transport::request(state, "GET", &url, None, None, Some(JWXT)).await?)
}

pub async fn grades(state: &mut crate::StoredState) -> Result<Value, String> {
    crate::transport::prepare_internal(state).await?;
    // Transport follows the CAS redirects and absorbs the jwapp session cookie.
    let landing = crate::transport::request(state, "GET", JWXT, None, None, Some(PORTAL)).await?;
    if !(200..300).contains(&landing.status) {
        return Err(format!("教务认证失败（{}）", landing.status));
    }
    let calendar = academic_get(state, CALENDAR, &[]).await?;
    validate_academic(&calendar)?;
    let mut semesters = Vec::new();
    let mut failed = Vec::new();
    let mut errors = Map::new();
    for term in academic_records(&calendar) {
        let code = text(&term["itemCode"]).trim().to_string();
        if code.is_empty() {
            continue;
        }
        let name = if term["itemName"].is_null() {
            code.clone()
        } else {
            text(&term["itemName"])
        };
        let current = matches!(text(&term["selected"]).as_str(), "true" | "1");
        let result = match academic_get(state, SCORES, &[("termCode", &code)]).await {
            Ok(payload) => parse_semester(&payload, &code, &name, current),
            Err(error) => Err(error),
        };
        match result {
            Ok(semester) => semesters.push(semester),
            Err(error) => {
                failed.push(code.clone());
                errors.insert(code, Value::String(error));
            }
        }
    }
    grade_report(semesters, failed, errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        cell::Cell,
        pin::pin,
        rc::Rc,
        task::{Context, Poll},
    };

    fn run<F: Future>(future: F) -> F::Output {
        let mut future = pin!(future);
        let waker = futures_util::task::noop_waker();
        let mut context = Context::from_waker(&waker);
        loop {
            if let Poll::Ready(value) = future.as_mut().poll(&mut context) {
                return value;
            }
        }
    }

    fn document(status: u16, url: &str, body: &str) -> crate::transport::Document {
        crate::transport::Document {
            status,
            url: url.into(),
            text: body.into(),
            bytes: body.as_bytes().to_vec(),
        }
    }

    #[test]
    fn portal_envelope_and_authentication_errors() {
        let data = document_json(document(200, PORTAL, r#"{"e":0,"d":{"list":[1]}}"#)).unwrap();
        assert_eq!(portal_payload(data).unwrap(), json!({"list":[1]}));
        assert_eq!(portal_payload(json!({"e":0})).unwrap(), json!({}));
        assert!(portal_payload(json!({"e":7,"m":"会话失效"}))
            .unwrap_err()
            .contains("会话失效"));
        assert!(portal_payload(json!([])).is_err());
        assert!(portal_payload(json!({"d":[]})).is_err());
        for (status, url, body) in [
            (401, PORTAL, "{}"),
            (403, PORTAL, "{}"),
            (200, "https://pass.neu.edu.cn/tpass/login", "{}"),
            (503, PORTAL, "{}"),
            (200, PORTAL, ""),
            (200, PORTAL, "<html>login</html>"),
        ] {
            assert!(document_json(document(status, url, body)).is_err());
        }
    }

    #[test]
    fn apps_fixture_preserves_fields_and_mobile_fallback() {
        let parsed = parse_apps(&json!({"list":[null, {"name":""}, {
            "id":42, "name":"教务", "mobile_url":"https://m.neu.edu.cn", "icon":"/icon",
            "dsc":"成绩", "category_name":" 学习 ,事务", "fwl":"120"
        }, {"name":"空地址", "url":"", "mobile_url":"mobile", "fwl":"bad"}]}));
        assert_eq!(
            parsed,
            json!([
                {"appId":"42","name":"教务","url":"https://m.neu.edu.cn","mobileUrl":"https://m.neu.edu.cn",
                 "iconUrl":"/icon","desc":"成绩","category":"学习","visits":120},
                {"appId":"","name":"空地址","url":"","mobileUrl":"mobile","iconUrl":"","desc":"","category":"","visits":0}
            ])
        );
        assert_eq!(parse_apps(&json!({})), json!([]));
    }

    #[test]
    fn news_tabs_and_items_fixtures() {
        assert_eq!(
            news_category(&json!({})),
            ("1244bca0563f72ea134e4d78973c6911".into(), "东大要闻".into())
        );
        assert_eq!(
            news_category(&json!({"list":[{"id":"a","name":"公告"},{"id":"b","name":"东大要闻"}]})),
            ("b".into(), "东大要闻".into())
        );
        assert_eq!(
            news_category(&json!({"list":[{"id":"a","name":"公告"}]})),
            ("a".into(), "公告".into())
        );
        assert_eq!(
            parse_news(
                &json!({"list":[null, {"title":""}, {
                    "contentid":12, "title":"校园新闻", "publish_time":"2026-12-03 10:00:00", "url":"/news", "picurl":"/pic"
                }]}),
                "东大要闻"
            ),
            json!([{"id":"12","title":"校园新闻","date":"2026-12-03","category":"东大要闻","url":"/news","picUrl":"/pic"}])
        );
    }

    #[test]
    fn todos_fixture_defaults_and_last_node() {
        assert_eq!(
            parse_todos(&json!({"list":[{
            "third_app_name":"请假", "third_inst_name":"申请1", "node_name":["提交","审批"],
            "percent":"50", "inst_created":"2026-12-03 10:20:00.123", "form_url_view":"/form"
        }, {"node_name":[]}]})),
            json!([
                {"title":"请假","instance":"申请1","node":"审批","percent":50,"time":"2026-12-03 10:20:00","url":"/form"},
                {"title":"","instance":"","node":"处理中","percent":0,"time":"","url":""}
            ])
        );
    }

    #[test]
    fn data_card_items_and_detail_fixtures() {
        assert_eq!(
            card_items(&json!({"data":[null, {"name":""}, {"id":1,"name":"余额"}]})),
            vec![json!({"id":1,"name":"余额"})]
        );
        for (fixture, expected) in [
            (json!({"data":{"value":123.5}}), "123.5"),
            (
                json!({"data":{"value":"", "data":"1234567890123", "text":"有效"}}),
                "有效",
            ),
            (
                json!({"data":"九个中文字也不是字节"}),
                "九个中文字也不是字节",
            ),
            (json!({"data":false}), "false"),
            (json!({"data":{"x":1}}), "{x: 1}"),
            (json!({"data":"1234567890123"}), "—"),
            (json!({"data":"😀😀😀😀😀😀😀"}), "—"),
            (json!({}), "—"),
        ] {
            assert_eq!(card_value(&fixture), expected);
        }
    }

    #[test]
    fn hot_search_fixture_filters_only_empty_values() {
        assert_eq!(
            parse_hot_search(&json!({"e":0,"d":{"list":["课表","",12,null]}})).unwrap(),
            json!(["课表", "12", "null"])
        );
        assert_eq!(parse_hot_search(&json!({"e":9})).unwrap(), json!([]));
        assert!(parse_hot_search(&json!([])).is_err());
    }

    #[test]
    fn dashboard_partial_failure_omits_failed_field() {
        let mut out = Map::new();
        let mut errors = Map::new();
        dashboard_field(&mut out, &mut errors, "apps", Ok(json!([])));
        dashboard_field(&mut out, &mut errors, "news", Err("离线".into()));
        assert_eq!(Value::Object(out), json!({"apps":[]}));
        assert_eq!(Value::Object(errors), json!({"news":"离线"}));
    }

    #[test]
    fn week_fixture_accepts_both_nested_slot_shapes() {
        let parsed = parse_week(&json!({"data":{"day":{
            "2026-12-03":[{"1":{"con":"数学","start_time":"2026-12-03 08:30:00","end":"2026-12-03 09:15:00","location":"  A101  "}},
                [{"con":"英语","start_time":"2026-12-03T10:00:00","end":"2026-12-03T10:45:00","location":" "}],
                {"1":{"con":"坏日期","start_time":"bad","end":"bad"}}, {"1":{"con":""}}],
            "2026-12-04":{"0":{"1":{"con":"物理","start_time":"2026-12-04 13:30:00","end":"2026-12-04 14:15:00"}}},
            "bad":[[{"con":"忽略"}]]
        }}}));
        let events = parsed.as_array().unwrap();
        assert_eq!(events.len(), 3);
        assert_eq!(
            events[0],
            json!({"date":"2026-12-03","slot":{
                "weekday":4,"startMinutes":510,"endMinutes":555,"name":"数学","room":"A101",
                "teacher":"","kind":"course","weekStart":1,"weekEnd":99
            }})
        );
        assert_eq!(events[1]["slot"]["room"], "待定");
        assert_eq!(events[2]["slot"]["weekday"], 5);
    }

    #[test]
    fn week_bounds_sunday_and_exact_encoded_query() {
        let (sunday, start, end) = week_bounds("2026-12-03").unwrap();
        assert_eq!(sunday.to_string(), "2026-11-29");
        assert_eq!(week_bounds("2026-11-29").unwrap().1, start);
        assert_eq!(end - start, 7 * 86400 * 1000 - 1000);
        assert!(week_bounds("2026-02-30").is_err());
        let url = endpoint(
            PORTAL,
            "schedule/frontend/default/week-list",
            &[
                ("calendar_id", "0"),
                ("classify[]", "1"),
                ("classify[]", "2"),
                ("start", "1"),
                ("end", "2"),
            ],
        );
        let pairs: Vec<_> = Url::parse(&url)
            .unwrap()
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        assert_eq!(
            pairs,
            vec![
                ("calendar_id".into(), "0".into()),
                ("classify[]".into(), "1".into()),
                ("classify[]".into(), "2".into()),
                ("start".into(), "1".into()),
                ("end".into(), "2".into())
            ]
        );
        assert!(endpoint(JWXT, SCORES, &[("termCode", "2026/春 &1")])
            .ends_with("?termCode=2026%2F%E6%98%A5+%261"));
    }

    #[test]
    fn academic_calendar_and_scores_all_supported_wrappers() {
        for key in ["datas", "data", "rows", "list"] {
            let mut value = json!({"code":200});
            value[key] =
                json!({"rows":[null, {"itemCode":"2026-1","itemName":"秋季","selected":true}]});
            validate_academic(&value).unwrap();
            assert_eq!(academic_records(&value)[0]["itemCode"], "2026-1");
        }
        for value in [
            json!({"code":"0"}),
            json!({"code":200}),
            json!({"success":true}),
        ] {
            validate_academic(&value).unwrap();
        }
        assert_eq!(
            validate_academic(&json!({"success":false,"message":"登录失效"})).unwrap_err(),
            "登录失效"
        );
        assert!(validate_academic(&json!([])).is_err());
    }

    #[test]
    fn grade_semester_preserves_numeric_and_five_level_scores() {
        let payload = json!({"code":0,"datas":{"rows":[
            {"courseName":"数学","credit":"3.5","courseType":"必修","score":" 89.5 "},
            {"courseName":"优","score":"优"}, {"courseName":"良","score":"良好"},
            {"courseName":"中","score":"中"}, {"courseName":"及格","score":"及格"},
            {"courseName":"不及格","score":"不及格"}, {"courseName":"未出分","score":null},
            {"courseName":"非法数字","score":"NaN","credit":"NaN"}, {"courseName":""}
        ]}});
        let term = parse_semester(&payload, "2026-1", "秋季", true).unwrap();
        assert_eq!(term["termCode"], "2026-1");
        assert_eq!(term["current"], true);
        let courses = term["courses"].as_array().unwrap();
        assert_eq!(courses.len(), 8);
        assert_eq!(
            courses[0],
            json!({"name":"数学","credit":3.5,"category":"必修","score":89.5,"scoreRaw":""})
        );
        for (index, raw) in ["优", "良好", "中", "及格", "不及格", "", "NaN"]
            .iter()
            .enumerate()
        {
            assert_eq!(courses[index + 1]["score"], Value::Null);
            assert_eq!(courses[index + 1]["scoreRaw"], *raw);
        }
        assert_eq!(courses[7]["credit"], 0.0);
        assert!(parse_semester(&json!({"code":401}), "x", "x", false).is_err());
    }

    #[test]
    fn grade_report_partial_success_and_all_failed() {
        let good =
            parse_semester(&json!({"success":true,"data":[]}), "good", "学期", false).unwrap();
        let mut errors = Map::new();
        errors.insert("failed".into(), json!("认证失败"));
        let report = grade_report(vec![good], vec!["failed".into()], errors).unwrap();
        assert_eq!(report["semesters"].as_array().unwrap().len(), 1);
        assert_eq!(report["failedTerms"], json!(["failed"]));
        assert_eq!(report["termErrors"], json!({"failed":"认证失败"}));
        assert!(grade_report(vec![], vec!["failed".into()], Map::new()).is_err());
    }

    #[test]
    fn grade_cache_retains_only_failed_terms_and_parses_browser_results() {
        let old = json!({"semesters": [
            {"termCode":"failed", "courses":[{"name":"旧成绩"}]},
            {"termCode":"good", "courses":[{"name":"过期成绩"}]},
            {"termCode":"removed", "courses":[]}
        ]});
        let raw = json!({"semesters": [
            {"code":"good", "name":"新学期", "current":true,
             "response":{"success":true,"data":[{"courseName":"数学","credit":3,"score":0}]}},
            {"code":"failed", "response":{"code":401}}
        ]});
        let fresh = browser_grade_report(&raw).unwrap();
        let merged = merge_grade_cache(fresh, &old);
        let terms = merged["semesters"].as_array().unwrap();
        assert_eq!(terms.len(), 2);
        assert_eq!(terms[0]["courses"][0]["score"], 0.0);
        assert_eq!(terms[1]["courses"][0]["name"], "旧成绩");
        assert_eq!(merged["failedTerms"], json!(["failed"]));
        assert!(browser_grade_report(&json!({"semesters":[
            {"code":"failed", "response":{"code":401}}
        ]})).is_err());
        assert!(browser_grade_report(&json!({})).is_err());
    }

    #[test]
    fn data_card_concurrency_is_four_and_results_keep_input_order() {
        let active = Rc::new(Cell::new(0));
        let peak = Rc::new(Cell::new(0));
        let finished = Rc::new(std::cell::RefCell::new(Vec::new()));
        let result = run(ordered_card_jobs((0..9).collect(), |index| {
            let (active, peak, finished) = (active.clone(), peak.clone(), finished.clone());
            let mut remaining = 9 - index;
            let mut started = false;
            std::future::poll_fn(move |cx| {
                if !started {
                    active.set(active.get() + 1);
                    peak.set(peak.get().max(active.get()));
                    started = true;
                }
                if remaining > 0 {
                    remaining -= 1;
                    cx.waker().wake_by_ref();
                    Poll::Pending
                } else {
                    active.set(active.get() - 1);
                    finished.borrow_mut().push(index);
                    Poll::Ready(index)
                }
            })
        }));
        assert_eq!(peak.get(), 4);
        assert_eq!(active.get(), 0);
        assert_eq!(result, (0..9).collect::<Vec<_>>());
        assert_ne!(*finished.borrow(), result);
        let empty: Vec<usize> = run(ordered_card_jobs(Vec::new(), |v: usize| async move { v }));
        assert!(empty.is_empty());
    }

    fn cookie(name: &str, value: &str) -> crate::StoredCookie {
        crate::StoredCookie {
            name: name.into(),
            value: value.into(),
            domain: Some("personal.neu.edu.cn".into()),
            path: "/".into(),
            secure: true,
            http_only: true,
            host_scope: "personal.neu.edu.cn".into(),
            host_only: true,
            expires: None,
            same_site: None,
        }
    }

    fn mark_cookie(state: &mut crate::StoredState, cookie: &crate::StoredCookie) {
        crate::mark_cookie_response(
            state,
            (
                cookie.name.clone(),
                cookie.domain.clone(),
                cookie.path.clone(),
            ),
        );
    }

    #[test]
    fn cookie_delta_conflicts_follow_response_completion_order() {
        let baseline = crate::StoredState {
            cookies: vec![cookie("ticket", "old")],
            ..Default::default()
        };
        let mut stale_refresh = baseline.clone();
        stale_refresh.cookies[0].value = "stale".into();
        let stale_cookie_value = stale_refresh.cookies[0].clone();
        mark_cookie(&mut stale_refresh, &stale_cookie_value);
        let mut fresh_refresh = baseline.clone();
        fresh_refresh.cookies[0].value = "fresh".into();
        let fresh_cookie_value = fresh_refresh.cookies[0].clone();
        mark_cookie(&mut fresh_refresh, &fresh_cookie_value);

        // Even if a slower stale fork is collected after the response that
        // carried the newer Set-Cookie value, its lower revision cannot win.
        let mut target = baseline.clone();
        merge_cookie_delta(&mut target, &baseline, &fresh_refresh);
        merge_cookie_delta(&mut target, &baseline, &stale_refresh);
        assert_eq!(target.cookies[0].value, "fresh");

        let mut stale_cookie = baseline.clone();
        stale_cookie.cookies[0].value = "stale".into();
        let stale_cookie_value = stale_cookie.cookies[0].clone();
        mark_cookie(&mut stale_cookie, &stale_cookie_value);
        let mut latest_deletion = baseline.clone();
        latest_deletion.cookies.clear();
        mark_cookie(&mut latest_deletion, &baseline.cookies[0]);
        let mut deleted = baseline.clone();
        merge_cookie_delta(&mut deleted, &baseline, &latest_deletion);
        merge_cookie_delta(&mut deleted, &baseline, &stale_cookie);
        assert!(deleted.cookies.is_empty());

        let mut latest_refresh = baseline.clone();
        latest_refresh.cookies[0].value = "latest".into();
        let latest_cookie_value = latest_refresh.cookies[0].clone();
        mark_cookie(&mut latest_refresh, &latest_cookie_value);
        let mut refreshed = baseline.clone();
        merge_cookie_delta(&mut refreshed, &baseline, &latest_refresh);
        merge_cookie_delta(&mut refreshed, &baseline, &latest_deletion);
        assert_eq!(refreshed.cookies[0].value, "latest");
    }

    #[test]
    fn card_cookie_delta_preserves_parallel_updates_additions_and_deletions() {
        let baseline = crate::StoredState {
            cookies: vec![
                cookie("refresh", "old"),
                cookie("delete", "old"),
                cookie("keep", "old"),
            ],
            ..Default::default()
        };
        let mut target = baseline.clone();
        let mut first = baseline.clone();
        first.cookies[0].value = "new".into();
        let refresh_cookie = first.cookies[0].clone();
        mark_cookie(&mut first, &refresh_cookie);
        first.cookies.push(cookie("added", "new"));
        let added_cookie = first.cookies[3].clone();
        mark_cookie(&mut first, &added_cookie);
        merge_cookie_delta(&mut target, &baseline, &first);
        let mut second = baseline.clone();
        second.cookies.retain(|c| c.name != "delete");
        mark_cookie(&mut second, &baseline.cookies[1]);
        second.cookies[1].value = "changed".into();
        let keep_cookie = second.cookies[1].clone();
        mark_cookie(&mut second, &keep_cookie);
        merge_cookie_delta(&mut target, &baseline, &second);
        assert_eq!(
            target
                .cookies
                .iter()
                .find(|c| c.name == "refresh")
                .unwrap()
                .value,
            "new"
        );
        assert_eq!(
            target
                .cookies
                .iter()
                .find(|c| c.name == "keep")
                .unwrap()
                .value,
            "changed"
        );
        assert!(target.cookies.iter().any(|c| c.name == "added"));
        assert!(!target.cookies.iter().any(|c| c.name == "delete"));
        merge_cookie_delta(&mut target, &baseline, &baseline);
        assert_eq!(target.cookies.len(), 3);
    }
}
