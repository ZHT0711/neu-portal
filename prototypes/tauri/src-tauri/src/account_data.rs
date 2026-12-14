//! Pure merge and retention policy for the persisted JSON data document.
//! No webview, filesystem, account transport or command registration belongs here.
use serde_json::{json, Value};

pub(super) fn durable_non_account_data(data: &Value) -> Value {
    let Some(object) = data.as_object() else {
        return json!({});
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
    if let Some(cache) = object.get("portalCache").and_then(Value::as_object) {
        let mut public = serde_json::Map::new();
        for key in ["apps", "news", "hotSearches"] {
            if let Some(value) = cache.get(key) {
                public.insert(key.into(), value.clone());
            }
        }
        if !public.is_empty() {
            kept.insert("portalCache".into(), Value::Object(public));
        }
    }
    Value::Object(kept)
}

pub(super) fn merge_user_mutable_data(current: &Value, incoming: &Value) -> Value {
    let mut merged = current.as_object().cloned().unwrap_or_default();
    if let Some(preferences) = incoming.get("preferences").and_then(Value::as_object) {
        let mut retained = merged
            .get("preferences")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        for (key, value) in preferences {
            retained.insert(key.clone(), value.clone());
        }
        merged.insert("preferences".into(), Value::Object(retained));
    }
    if let Some(events) = incoming.get("events").filter(|value| value.is_array()) {
        merged.insert("events".into(), events.clone());
    }
    Value::Object(merged)
}

pub(super) fn merge_dashboard_data(stored_data: &mut Value, fresh: Value) -> Value {
    let mut data = stored_data.as_object().cloned().unwrap_or_default();
    let mut cache = data
        .get("portalCache")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let mut output = fresh.as_object().cloned().unwrap_or_default();
    let mut stale = Vec::new();
    for field in [
        "profile",
        "apps",
        "news",
        "todos",
        "dataCards",
        "hotSearches",
    ] {
        if let Some(value) = output.get(field).cloned() {
            cache.insert(field.into(), value);
        } else if let Some(value) = cache.get(field).cloned() {
            output.insert(field.into(), value);
            stale.push(field);
        }
    }
    output.insert("staleFields".into(), json!(stale));
    data.insert("portalCache".into(), Value::Object(cache));
    *stored_data = Value::Object(data);
    Value::Object(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn switching_accounts_retains_only_durable_fields() {
        let input = json!({"preferences":{"theme":"dark"},"events":[],"gradeCache":[1],
            "portalCache":{"apps":[],"news":[],"hotSearches":[],"profile":{"uid":"A"},"todos":["A"]}});
        assert_eq!(durable_non_account_data(&input),
            json!({"preferences":{"theme":"dark"},"events":[],
            "portalCache":{"apps":[],"news":[],"hotSearches":[]}}));
    }
    #[test]
    fn only_preferences_and_array_events_are_user_writable() {
        let kept = json!({"gradeCache":["safe"],"events":[1],"preferences":{"largeText":true}});
        assert_eq!(merge_user_mutable_data(&kept,&json!({"gradeCache":["replace"],
            "events":null,"preferences":{"theme":"dark"}})),
            json!({"gradeCache":["safe"],"events":[1],"preferences":{"largeText":true,"theme":"dark"}}));
    }
    #[test]
    fn empty_fresh_values_win_and_missing_fields_are_returned_as_stale() {
        let mut data = json!({"events":[1],"portalCache":{"apps":[1],"news":[2],"todos":[3]}});
        let output = merge_dashboard_data(&mut data,json!({"apps":[],"todos":null}));
        assert_eq!(output,json!({"apps":[],"news":[2],"todos":null,"staleFields":["news"]}));
        assert_eq!(data,json!({"events":[1],"portalCache":{"apps":[],"news":[2],"todos":null}}));
    }
}
