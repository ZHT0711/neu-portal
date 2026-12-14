use serde_json::{json, Value};
use std::{
    collections::HashMap,
    future::Future,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
#[cfg(mobile)]
use tauri::Manager;
use tauri::WebviewWindow;
#[cfg(not(mobile))]
use tokio::sync::oneshot;
use tokio::time::{sleep, timeout, Instant};

const SLOT: &str = "__neuBrowserDataCollection";
const EVAL_TIMEOUT: Duration = Duration::from_secs(5);
static NEXT: AtomicU64 = AtomicU64::new(1);
static RUNS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
fn runs() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    RUNS.get_or_init(Mutex::default)
}

/// Parent calls before navigation/close. Never blocks the UI thread.
pub fn cancel(label: &str) {
    if let Ok(mut runs) = runs().lock() {
        if let Some(flag) = runs.remove(label) {
            flag.store(true, Ordering::SeqCst);
        }
    }
}
/// Parent calls before logout/account replacement.
pub fn cancel_all() {
    if let Ok(mut runs) = runs().lock() {
        for (_, flag) in runs.drain() {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

pub(super) struct Collection {
    pub window: WebviewWindow,
    label: String,
    token: String,
    stopped: Arc<AtomicBool>,
    sequence: AtomicU64,
}
impl Collection {
    pub async fn start(
        window: WebviewWindow,
        label: &str,
        expected_href: &str,
    ) -> Result<Self, String> {
        let expected_href = json!(expected_href);
        let stopped = Arc::new(AtomicBool::new(false));
        {
            let mut runs = runs().lock().map_err(|_| "同步锁不可用")?;
            if let Some(old) = runs.insert(label.into(), stopped.clone()) {
                old.store(true, Ordering::SeqCst);
            }
        }
        let token = format!(
            "{}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        let this = Self {
            window,
            label: label.into(),
            token,
            stopped,
            sequence: AtomicU64::new(0),
        };
        let installed = this.eval(format!(r#"(() => {{
          if (location.href !== {expected_href}) return false;
          const old = window.{SLOT}; old?.controller?.abort();
          const state = {{token: {}, href: location.href, controller: new AbortController(), result: null}};
          window.{SLOT} = state;
          addEventListener('pagehide', () => {{ state.controller.abort(); if(window.{SLOT} === state) delete window.{SLOT}; }}, {{once:true}});
          return true;
        }})()"#, json!(this.token))).await?;
        if installed != true {
            return Err("页面已切换，请在当前页面重试同步".into());
        }
        Ok(this)
    }
    fn live(&self) -> Result<(), String> {
        if self.stopped.load(Ordering::SeqCst) {
            Err("同步已取消，页面或账号已切换".into())
        } else {
            Ok(())
        }
    }
    async fn eval(&self, script: String) -> Result<Value, String> {
        self.live()?;
        #[cfg(not(mobile))]
        let raw = {
            let (tx, rx) = oneshot::channel();
            // Tauri's callback is Fn, though each evaluation answers exactly once.
            let sender = Mutex::new(Some(tx));
            self.window
                .eval_with_callback(script, move |raw| {
                    if let Ok(mut slot) = sender.lock() {
                        if let Some(tx) = slot.take() {
                            let _ = tx.send(raw);
                        }
                    }
                })
                .map_err(|_| "无法执行固定采集脚本")?;
            timeout(EVAL_TIMEOUT, rx)
                .await
                .map_err(|_| "业务窗口响应超时")?
                .map_err(|_| "业务窗口已关闭")?
        };
        #[cfg(mobile)]
        let raw = timeout(
            EVAL_TIMEOUT,
            crate::mobile_session::evaluate_service(self.window.app_handle(), script),
        )
        .await
        .map_err(|_| "业务窗口响应超时")??;
        self.live()?;
        if raw.len() > super::MAX_REPORT_BYTES + 4096 {
            return Err("网页返回数据超过同步上限".into());
        }
        serde_json::from_str(&raw).map_err(|_| "网页返回格式异常".into())
    }
    fn probe_script(&self) -> String {
        format!(
            r#"(() => {{const s=window.{SLOT}; return s && s.token === {} && s.href === location.href && !s.controller.signal.aborted ? {{alive:true,result:s.result}} : {{alive:false}};}})()"#,
            json!(self.token)
        )
    }
    pub async fn check(&self) -> Result<(), String> {
        let value = self.eval(self.probe_script()).await?;
        if value["alive"] != true {
            return Err("页面已切换，请在当前页面重试同步".into());
        }
        Ok(())
    }
    /// Await native I/O while continuing document/account cancellation checks.
    pub async fn wait<T>(
        &self,
        future: impl Future<Output = Result<T, String>>,
        seconds: u64,
    ) -> Result<T, String> {
        tokio::pin!(future);
        let deadline = Instant::now() + Duration::from_secs(seconds);
        loop {
            self.live()?;
            tokio::select! {
                result = &mut future => { self.check().await?; return result; }
                _ = tokio::time::sleep_until(deadline) => return Err("平台请求超时".into()),
                _ = sleep(Duration::from_millis(200)) => self.check().await?,
            }
        }
    }
    pub async fn pause(&self, millis: u64) -> Result<(), String> {
        sleep(Duration::from_millis(millis)).await;
        self.check().await
    }
    pub async fn parse(&self, script: &'static str, args: Value) -> Result<Value, String> {
        self.check().await?;
        let args = args.as_object().ok_or("采集参数格式异常")?;
        // Only internal literal names are used, never caller-controlled identifiers.
        let mut declarations = String::new();
        for (key, value) in args {
            if !matches!(
                key.as_str(),
                "month"
                    | "rootURL"
                    | "originalRootURL"
                    | "html"
                    | "responses"
                    | "course"
                    | "pageURL"
                    | "courseKey"
                    | "courseTitle"
                    | "payload"
                    | "courseID"
                    | "rawDate"
            ) {
                return Err("不支持的采集参数".into());
            }
            declarations.push_str(&format!("const {key} = {value};\n"));
        }
        if declarations.len() > 16 * 1024 * 1024 {
            return Err("课程文档超过解析上限".into());
        }
        let sequence = self.sequence.fetch_add(1, Ordering::Relaxed) + 1;
        self.eval(format!(r#"(() => {{
          const state=window.{SLOT};
          if (!state || state.token !== {} || state.href !== location.href) return false;
          state.result=null;
          const syncSignal=state.controller.signal;
          (async () => {{
            try {{
              const value=await (async () => {{ {declarations}
{script}
 }})();
              if (syncSignal.aborted || window.{SLOT} !== state) return;
              const text=JSON.stringify(value);
              state.result=text && new TextEncoder().encode(text).length <= {} ? {{sequence:{sequence},value}} : {{sequence:{sequence},error:'同步报告超过上限'}};
            }} catch(e) {{ state.result={{sequence:{sequence},error:String(e?.message || e).slice(0,2000)}}; }}
          }})();
          return true;
        }})()"#, json!(self.token), super::MAX_REPORT_BYTES)).await?;
        let deadline = Instant::now() + Duration::from_secs(180);
        loop {
            if Instant::now() >= deadline {
                return Err("网页采集超时，请重试".into());
            }
            let envelope = self.eval(self.probe_script()).await?;
            if envelope["alive"] != true {
                return Err("页面已切换，请在当前页面重试同步".into());
            }
            let result = &envelope["result"];
            if result["sequence"] == sequence {
                if let Some(error) = result["error"].as_str() {
                    return Err(error.into());
                }
                let value = result["value"].clone();
                super::validate_report(&value)?;
                // Don't repeatedly marshal a large previous result during native I/O.
                self.eval(format!("(() => {{const s=window.{SLOT}; if(s?.token === {}) s.result=null; return true;}})()", json!(self.token))).await?;
                return Ok(value);
            }
            sleep(Duration::from_millis(100)).await;
        }
    }
}
impl Drop for Collection {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::SeqCst);
        if let Ok(mut runs) = runs().lock() {
            if runs
                .get(&self.label)
                .is_some_and(|flag| Arc::ptr_eq(flag, &self.stopped))
            {
                runs.remove(&self.label);
            }
        }
        let script = format!("(() => {{const s=window.{SLOT}; if(s?.token === {}) {{s.controller.abort(); delete window.{SLOT};}}}})()", json!(self.token));
        #[cfg(not(mobile))]
        let _ = self.window.eval(script);
        #[cfg(mobile)]
        {
            let app = self.window.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                let _ = crate::mobile_session::evaluate_service(&app, script).await;
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_data_cancellation_is_per_window_and_global() {
        let one = Arc::new(AtomicBool::new(false));
        let two = Arc::new(AtomicBool::new(false));
        runs()
            .lock()
            .unwrap()
            .insert("browser-data-test-one".into(), one.clone());
        runs()
            .lock()
            .unwrap()
            .insert("browser-data-test-two".into(), two.clone());
        cancel("browser-data-test-one");
        assert!(one.load(Ordering::SeqCst));
        assert!(!two.load(Ordering::SeqCst));
        cancel_all();
        assert!(two.load(Ordering::SeqCst));
    }
}
