use super::{bridge::Collection, native, MAX_ASSIGNMENTS, MAX_COURSES, MAX_REPORT_BYTES};
use crate::{StoredCookie, StoredState};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use url::Url;

const DISCOVER: &str = include_str!("../../../../../assets/bridges/mooc_discover.js");
const MOOC: &str = concat!(
    include_str!("../../../../../assets/bridges/mooc_parser.js"),
    "\n",
    include_str!("../../../../../assets/bridges/mooc_course.js")
);
const CX_PAGE: &str = include_str!("../../../../../assets/bridges/chaoxing_page.js");
const CX_META: &str = include_str!("../../../assets/bridges/chaoxing_meta.js");
const CX_ENC: &str = include_str!("../../../assets/bridges/chaoxing_enc.js");

pub(super) fn accepts(target: &str, url: &Url) -> bool {
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return false;
    }
    match (target, url.host_str().unwrap_or("")) {
        ("mooc", "www.icourse163.org" | "icourse163.org") => true,
        ("chaoxing", host) => host == "chaoxing.com" || host.ends_with(".chaoxing.com"),
        _ => false,
    }
}
fn text(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        _ => String::new(),
    }
}
fn digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}
fn positive(s: &str) -> bool {
    digits(s) && !s.starts_with('0') && s.parse::<u64>().is_ok()
}
fn key(course: &Value) -> String {
    format!("{}.{}", text(&course["id"]), text(&course["termID"]))
}
fn account_key(target: &str, cookies: &[StoredCookie]) -> Result<String, String> {
    let identity: BTreeSet<_> = cookies
        .iter()
        .filter(|c| {
            let name = if target == "mooc" {
                c.name == "NTESSTUDYSI"
            } else {
                matches!(c.name.as_str(), "_uid" | "UID")
            };
            let domain = c
                .domain
                .as_deref()
                .unwrap_or(&c.host_scope)
                .trim_start_matches('.');
            name && !c.value.is_empty()
                && crate::cookie_is_current(c)
                && Url::parse(&format!("https://{domain}/")).is_ok_and(|url| accepts(target, &url))
        })
        .map(|c| format!("{}={}", c.name, c.value))
        .collect();
    if identity.is_empty() {
        return Err("请先在平台网页完成登录后同步".into());
    }
    Ok(format!(
        "{:x}",
        Sha256::digest(
            identity
                .into_iter()
                .collect::<Vec<_>>()
                .join("|")
                .as_bytes()
        )
    ))
}

pub(super) async fn collect(
    c: &Collection,
    target: &str,
    previous: Option<&Value>,
) -> Result<Value, String> {
    let platform = if target == "mooc" { "mooc" } else { "chaoxing" };
    let cookies = c
        .wait(native::capture(c.window.clone(), platform), 12)
        .await?;
    let account = account_key(target, &cookies)?;
    let mut state = StoredState {
        cookies,
        ..Default::default()
    };
    let report = if target == "mooc" {
        mooc(
            c,
            &mut state,
            &account,
            previous.filter(|p| p["accountKey"] == account),
        )
        .await?
    } else {
        chaoxing(c, &mut state, &account).await?
    };
    let final_cookies = c
        .wait(native::capture(c.window.clone(), platform), 12)
        .await?;
    if account_key(target, &final_cookies)? != account {
        return Err("平台账号已变化，请重新同步".into());
    }
    c.check().await?;
    // Propagate server-side renewals to the same native service profile; never disk.
    for saved in state
        .cookies
        .iter()
        .filter(|cookie| crate::cookie_is_current(cookie))
    {
        let domain = saved.domain.as_deref().unwrap_or(&saved.host_scope);
        if !Url::parse(&format!("https://{}/", domain.trim_start_matches('.')))
            .is_ok_and(|url| accepts(target, &url))
        {
            continue;
        }
        let domain = if saved.host_only {
            domain.trim_start_matches('.').to_string()
        } else {
            format!(".{}", domain.trim_start_matches('.'))
        };
        let mut builder = cookie::Cookie::build((saved.name.clone(), saved.value.clone()))
            .domain(domain)
            .path(saved.path.clone())
            .secure(saved.secure)
            .http_only(saved.http_only);
        if let Some(expiry) = saved
            .expires
            .and_then(|n| cookie::time::OffsetDateTime::from_unix_timestamp(n).ok())
        {
            builder = builder.expires(expiry);
        }
        if let Some(site) = saved.same_site.as_deref() {
            builder = builder.same_site(match site {
                "Strict" => cookie::SameSite::Strict,
                "None" => cookie::SameSite::None,
                _ => cookie::SameSite::Lax,
            });
        }
        c.window
            .set_cookie(builder.build())
            .map_err(|_| "平台 Cookie 续期回写失败")?;
    }
    c.check().await?;
    Ok(report)
}

async fn document(
    c: &Collection,
    state: &mut StoredState,
    target: &str,
    method: &str,
    raw: &str,
    body: Option<&str>,
    content_type: Option<&str>,
    referer: Option<&str>,
) -> Result<crate::transport::Document, String> {
    let url = Url::parse(raw).map_err(|_| "课程链接无效")?;
    if !accepts(target, &url) {
        return Err("课程链接不属于当前平台".into());
    }
    c.check().await?;
    let doc = c
        .wait(
            crate::transport::request(state, method, raw, body, content_type, referer),
            30,
        )
        .await?;
    if !(200..300).contains(&doc.status) {
        return Err(format!("学习平台 HTTP {}", doc.status));
    }
    if !Url::parse(&doc.url).is_ok_and(|url| accepts(target, &url)) {
        return Err("平台登录已失效，请在网页重新认证".into());
    }
    if doc.text.len() > MAX_REPORT_BYTES {
        return Err("课程文档超过解析上限".into());
    }
    Ok(doc)
}
fn endpoint(host: &str, path: &str, params: &[(&str, &str)]) -> String {
    let mut url = Url::parse(&format!("https://{host}{path}")).expect("fixed endpoint");
    url.query_pairs_mut().extend_pairs(params.iter().copied());
    url.into()
}
fn append_assignments(rows: &mut Vec<Value>, parsed: &Value, target: &str) -> Result<(), String> {
    let incoming = parsed["assignments"].as_array().ok_or("作业列表格式异常")?;
    if rows.len() + incoming.len() > MAX_ASSIGNMENTS {
        return Err("作业超过单次同步上限".into());
    }
    for row in incoming {
        if text(&row["id"]).is_empty()
            || !Url::parse(&text(&row["url"])).is_ok_and(|url| accepts(target, &url))
        {
            return Err("作业记录或链接无效".into());
        }
    }
    rows.extend(incoming.iter().cloned());
    Ok(())
}
fn add_course(courses: &mut BTreeMap<String, Value>, course: Value) -> Result<(), String> {
    if courses.len() >= MAX_COURSES && !courses.contains_key(&key(&course)) {
        return Err("课程超过单次同步上限".into());
    }
    courses.insert(key(&course), course);
    Ok(())
}

fn decode_mooc_page(raw: &str, page: u64, kind: u64) -> Result<(Vec<Value>, bool), String> {
    let payload: Value = serde_json::from_str(raw).map_err(|_| "慕课课程列表格式异常")?;
    let result = payload
        .get("result")
        .filter(|v| v.is_object())
        .ok_or("慕课登录已失效，请重新登录")?;
    let pagination = &result["pagination"];
    let total = ["total", "totleCount", "totalCount"]
        .iter()
        .find_map(|name| text(&pagination[name]).parse::<u64>().ok());
    let rows = &result["result"];
    if rows.is_null() && (page > 1 || total.unwrap_or(0) > 0) {
        return Ok((vec![], false));
    }
    let rows = rows.as_array().ok_or("慕课课程列表格式异常")?;
    let mut courses = vec![];
    for row in rows.iter().filter(|v| v.is_object()) {
        let id = text(&row["id"]);
        let term = text(&row["termPanel"]["id"]);
        let school = text(&row["schoolPanel"]["shortName"]);
        if !positive(&id)
            || !positive(&term)
            || school.is_empty()
            || school == "null"
            || !school
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err("部分课程缺少学校或学期信息".into());
        }
        let id = format!("{school}-{id}");
        let mode = text(&row["mode"])
            .parse::<u64>()
            .unwrap_or(if kind == 2 { 20 } else { 0 });
        courses.push(json!({"id":id,"termID":term,"title":row["name"].as_str().unwrap_or(&id),"url":format!("https://www.icourse163.org/{}learn/{id}?tid={term}",if mode == 0 {""} else {"spoc/"})}));
    }
    Ok((
        courses,
        rows.len() >= 50 && total.is_none_or(|n| page * 50 < n),
    ))
}

async fn terms(
    c: &Collection,
    state: &mut StoredState,
    term: &str,
    csrf: &str,
    referer: &str,
) -> Result<Vec<Value>, String> {
    if !positive(term) {
        return Err("课程学期编号无效".into());
    }
    let mut responses = vec![];
    for last in [true, false] {
        c.check().await?;
        let path = if last {
            "/web/j/courseBean.getLastLearnedMocTermDto.rpc"
        } else {
            "/web/j/courseBean.getMocTermDto.rpc"
        };
        let url = endpoint("www.icourse163.org", path, &[("csrfKey", csrf)]);
        let body = if last {
            json!({"termId":term.parse::<u64>().map_err(|_| "课程学期编号无效")?}).to_string()
        } else {
            format!("termId={term}&gatewayType=3")
        };
        let content = if last {
            "application/json;charset=UTF-8"
        } else {
            "application/x-www-form-urlencoded;charset=UTF-8"
        };
        match document(
            c,
            state,
            "mooc",
            "POST",
            &url,
            Some(&body),
            Some(content),
            Some(referer),
        )
        .await
        {
            Ok(doc) if doc.text.contains("chapters") => {
                responses.push(json!({"raw":doc.text,"termID":term}))
            }
            _ => c.check().await?,
        }
    }
    Ok(responses)
}

async fn mooc(
    c: &Collection,
    state: &mut StoredState,
    account: &str,
    previous: Option<&Value>,
) -> Result<Value, String> {
    let csrf = state
        .cookies
        .iter()
        .find(|cookie| cookie.name == "NTESSTUDYSI")
        .ok_or("请在慕课网页完成登录")?
        .value
        .clone();
    let mut courses = BTreeMap::new();
    let mut warnings = vec![];
    for kind in [1, 2] {
        let result: Result<(), String> = async {
            for page in 1..=20 {
                let url = endpoint(
                    "www.icourse163.org",
                    "/web/j/learnerCourseRpcBean.getMyLearnedCoursePanelList.rpc",
                    &[("csrfKey", &csrf)],
                );
                let body = json!({"type":30,"p":page,"psize":50,"courseType":kind}).to_string();
                let doc = document(
                    c,
                    state,
                    "mooc",
                    "POST",
                    &url,
                    Some(&body),
                    Some("application/json;charset=UTF-8"),
                    Some("https://www.icourse163.org/home.htm"),
                )
                .await?;
                let (rows, more) = decode_mooc_page(&doc.text, page, kind)?;
                for course in rows {
                    add_course(&mut courses, course)?;
                }
                if !more {
                    return Ok(());
                }
                if page == 20 {
                    return Err("课程超过20页，列表尚未取全".into());
                }
                c.pause(250).await?;
            }
            Ok(())
        }
        .await;
        if let Err(error) = result {
            c.check().await?;
            warnings.push(format!(
                "{}列表未取全 · {error}",
                if kind == 1 {
                    "普通课程"
                } else {
                    "学校 SPOC"
                }
            ));
        }
    }
    let found = c.parse(DISCOVER, json!({})).await?;
    for course in found["courses"].as_array().into_iter().flatten() {
        if positive(&text(&course["termID"]))
            && Url::parse(&text(&course["url"])).is_ok_and(|url| accepts("mooc", &url))
        {
            add_course(&mut courses, course.clone())?;
        }
    }
    if !warnings.is_empty() {
        if let Some(previous) = previous {
            super::validate_report(previous)?;
            for course in previous["courses"].as_array().into_iter().flatten() {
                if !courses.contains_key(&key(course))
                    && Url::parse(&text(&course["url"])).is_ok_and(|url| accepts("mooc", &url))
                {
                    add_course(&mut courses, course.clone())?;
                }
            }
        }
    }
    if courses.is_empty() {
        return Err(if warnings.is_empty() {
            "未读取到已选课程，请打开慕课课程列表后重试".into()
        } else {
            warnings.join("\n")
        });
    }
    let mut assignments = vec![];
    let mut refreshed = vec![];
    for course in courses.values() {
        let result: Result<(), String> = async {
            let url = text(&course["url"]);
            let page = document(c, state, "mooc", "GET", &url, None, None, None).await?;
            let mut html = page.text;
            let mut route = Url::parse(&page.url).map_err(|_| "课程链接无效")?;
            if !route.path().contains("/spoc/") && !route.path().ends_with("/assessments") {
                let path = route.path().to_string();
                if let Some((prefix, tail)) = path.split_once("/learn/") {
                    if let Some((id, _)) = tail.split_once('/') {
                        route.set_path(&format!("{prefix}/learn/{id}/assessments"));
                        route.set_fragment(None);
                        match document(c, state, "mooc", "GET", route.as_str(), None, None, None)
                            .await
                        {
                            Ok(doc) => html.push_str(&doc.text),
                            Err(_) => {
                                c.check().await?;
                                warnings.push(format!(
                                    "{}的作业与测验列表未读取",
                                    text(&course["title"])
                                ));
                            }
                        }
                    }
                }
            }
            let term = text(&course["termID"]);
            let mut responses = terms(c, state, &term, &csrf, &url).await?;
            let mut landed = course.clone();
            landed["url"] = json!(page.url);
            let mut parsed = c
                .parse(
                    MOOC,
                    json!({"course":landed,"html":html,"responses":responses}),
                )
                .await?;
            let active = course["activeTermID"]
                .as_str()
                .or_else(|| parsed["activeTermID"].as_str())
                .unwrap_or("")
                .to_string();
            if !active.is_empty() && active != term {
                responses.extend(terms(c, state, &active, &csrf, &url).await?);
                parsed = c
                    .parse(
                        MOOC,
                        json!({"course":landed,"html":html,"responses":responses}),
                    )
                    .await?;
            }
            if parsed["recognized"] != true {
                return Err("未读取到课程大纲，请打开课程后重试".into());
            }
            append_assignments(&mut assignments, &parsed, "mooc")?;
            refreshed.push(key(course));
            Ok(())
        }
        .await;
        if let Err(error) = result {
            c.check().await?;
            warnings.push(format!("{} · {error}", text(&course["title"])));
        }
    }
    if refreshed.is_empty() {
        return Err(warnings.join("\n"));
    }
    Ok(
        json!({"accountKey":account,"courses":courses.values().collect::<Vec<_>>(),"assignments":assignments,"refreshedCourseKeys":refreshed,"warnings":warnings}),
    )
}

async fn chaoxing(c: &Collection, state: &mut StoredState, account: &str) -> Result<Value, String> {
    let response = document(
        c,
        state,
        "chaoxing",
        "GET",
        "https://mooc1-api.chaoxing.com/mycourse/backclazzdata?view=json&rss=1",
        None,
        None,
        None,
    )
    .await?;
    let payload: Value =
        serde_json::from_str(&response.text).map_err(|_| "请在学习通网页完成登录后同步")?;
    let channels = payload["channelList"]
        .as_array()
        .ok_or("请在学习通网页完成登录后同步")?;
    let mut courses = vec![];
    let mut assignments = vec![];
    let mut refreshed = vec![];
    let mut warnings = vec![];
    for channel in channels {
        let content = &channel["content"];
        let clazz = text(&content["id"]);
        let cpi = text(&content["cpi"]);
        if !digits(&clazz) || !digits(&cpi) {
            continue;
        }
        for item in content["course"]["data"].as_array().into_iter().flatten() {
            let id = text(&item["id"]);
            if !digits(&id) {
                continue;
            }
            if courses.len() >= MAX_COURSES {
                return Err("课程超过单次同步上限".into());
            }
            let entry = endpoint(
                "mooc1.chaoxing.com",
                "/visit/stucoursemiddle",
                &[
                    ("courseid", &id),
                    ("clazzid", &clazz),
                    ("cpi", &cpi),
                    ("ismooc2", "1"),
                    ("v", "2"),
                ],
            );
            let title = item["name"].as_str().unwrap_or("课程").to_string();
            let progress_url=endpoint("mooc1-api.chaoxing.com","/gas/clazz",&[("id",&clazz),("personid",&cpi),("view","json"),("fields","id,course.fields(id,knowledge.fields(id,parentnodeid,layer,finishcount,unfinishcount,jobcount).type(video))")]);
            let mut progress_warning = None;
            let progress = match document(
                c,
                state,
                "chaoxing",
                "GET",
                &progress_url,
                None,
                None,
                None,
            )
            .await
            {
                Ok(doc) => serde_json::from_str::<Value>(&doc.text).unwrap_or(Value::Null),
                Err(error) => {
                    c.check().await?;
                    progress_warning = Some(format!("课程进度未读取 · {error}"));
                    Value::Null
                }
            };
            let meta = c
                .parse(
                    CX_META,
                    json!({"payload":progress,"courseID":id,"rawDate":content["endDate"]}),
                )
                .await?;
            let course = json!({"id":id,"termID":clazz,"title":title,"url":entry,"progress":meta["progress"],"progressWarning":progress_warning.map(Value::String).unwrap_or_else(||meta["progressWarning"].clone()),"deadline":meta["deadline"]});
            let course_key = key(&course);
            courses.push(course);
            let result:Result<(),String>=async {
                let landing=document(c,state,"chaoxing","GET",&entry,None,None,None).await?;
                let enc=c.parse(CX_ENC,json!({"html":landing.text})).await?;
                let enc=enc["enc"].as_str().filter(|s| !s.is_empty()).ok_or("课程作业入口未就绪，请在网页打开课程后重试")?;
                let mut last=1; let mut page=1; let mut rows=vec![];
                while page<=last {
                    let page_num=page.to_string();
                    let url=endpoint("mooc1.chaoxing.com","/mooc-ans/mooc2/work/list",&[("courseId",&id),("classId",&clazz),("cpi",&cpi),("enc",enc),("pageNum",&page_num)]);
                    let list=document(c,state,"chaoxing","GET",&url,None,None,None).await?;
                    let parsed=c.parse(CX_PAGE,json!({"html":list.text,"pageURL":list.url,"courseKey":course_key,"courseTitle":title})).await?;
                    if parsed["recognized"]!=true {return Err("作业列表未读取，请在网页完成认证后重试".into());}
                    append_assignments(&mut rows,&parsed,"chaoxing")?;
                    last=last.max(parsed["pages"].as_u64().unwrap_or(1));
                    if last>100 {return Err("作业超过100页，请在网页查看".into());}
                    if page<last {c.pause(500).await?;}
                    page+=1;
                }
                if assignments.len()+rows.len()>MAX_ASSIGNMENTS {return Err("作业超过单次同步上限".into());}
                assignments.extend(rows); refreshed.push(course_key.clone()); Ok(())
            }.await;
            if let Err(error) = result {
                c.check().await?;
                warnings.push(format!("{title} · {error}"));
            }
        }
    }
    if courses.is_empty() {
        return Err("学习通未返回课程，请确认已选课账号".into());
    }
    Ok(
        json!({"accountKey":account,"courses":courses,"assignments":assignments,"refreshedCourseKeys":refreshed,"warnings":warnings}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_data_mooc_ordinary_spoc_and_pagination() {
        let row =
            json!({"id":12,"name":"课程","schoolPanel":{"shortName":"NEU"},"termPanel":{"id":42}});
        let payload =
            json!({"result":{"result":[row.clone()],"pagination":{"total":1}}}).to_string();
        let (normal, more) = decode_mooc_page(&payload, 1, 1).unwrap();
        assert!(!more);
        let (spoc, _) = decode_mooc_page(&payload, 1, 2).unwrap();
        assert_eq!(
            normal[0]["url"],
            "https://www.icourse163.org/learn/NEU-12?tid=42"
        );
        assert_eq!(
            spoc[0]["url"],
            "https://www.icourse163.org/spoc/learn/NEU-12?tid=42"
        );
        let payload =
            json!({"result":{"result":vec![row;50],"pagination":{"totleCount":51}}}).to_string();
        assert!(decode_mooc_page(&payload, 1, 1).unwrap().1);
        assert!(!decode_mooc_page(&payload, 2, 1).unwrap().1);
        assert!(decode_mooc_page("{}", 1, 1).is_err());
    }
    #[test]
    fn browser_data_failed_assignment_batch_does_not_partially_replace_cache() {
        let existing = json!({"id":"old","url":"https://www.icourse163.org/learn/NEU-1?tid=1"});
        let mut rows = vec![existing.clone()];
        let parsed = json!({"assignments":[{"id":"good","url":"https://www.icourse163.org/learn/NEU-2?tid=2"},{"id":"bad","url":"https://evil.test/"}]});
        assert!(append_assignments(&mut rows, &parsed, "mooc").is_err());
        assert_eq!(rows, vec![existing]);
    }
    fn cookie(name: &str, value: &str, domain: &str) -> StoredCookie {
        StoredCookie {
            name: name.into(),
            value: value.into(),
            domain: Some(domain.into()),
            path: "/".into(),
            secure: true,
            http_only: true,
            host_scope: domain.into(),
            host_only: false,
            expires: None,
            same_site: None,
        }
    }
    #[test]
    fn browser_data_account_key_is_stable_private_and_platform_scoped() {
        let cookies = vec![
            cookie("UID", "123", "chaoxing.com"),
            cookie("_uid", "456", "i.chaoxing.com"),
        ];
        let mut reversed = cookies.clone();
        reversed.reverse();
        assert_eq!(
            account_key("chaoxing", &cookies).unwrap(),
            account_key("chaoxing", &reversed).unwrap()
        );
        assert_eq!(account_key("chaoxing", &cookies).unwrap().len(), 64);
        assert!(account_key("mooc", &cookies).is_err());
        assert!(account_key("mooc", &[cookie("NTESSTUDYSI", "secret", "evil.test")]).is_err());
        assert_ne!(
            account_key("mooc", &[cookie("NTESSTUDYSI", "a", "icourse163.org")]).unwrap(),
            account_key("mooc", &[cookie("NTESSTUDYSI", "b", "icourse163.org")]).unwrap()
        );
    }
}
