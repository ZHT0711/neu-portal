# 移动端网页权限（2026-12-05）

当前维护 Android/iOS；工程位于 `prototypes/tauri`。本轮只在本机编辑、检查差异和汇总 CI 证据，未在本机编译或运行测试。

## 行为

Android 的认证和服务 WebView 接通摄像头/麦克风请求，服务 WebView 接通定位请求。Manifest 声明运行时权限，硬件可选。请求必须来自受信任的 HTTPS 来源，与当前顶层页面来源一致，且对应原生浏览器仍可见。原生站点确认框显示来源及能力；接受后才按需请求系统权限。应用已获系统权限也不能绕过站点确认。

媒体只映射已知的摄像头/麦克风资源，未知资源拒绝。定位接受系统大致位置选择，不保存 WebView 来源授权。导航开始、返回应用、关闭、替换及浏览器取消撤销尚未完成的请求；异步系统回调重新检查视图与来源，旧 token 不会作用到后续请求。系统权限使用独立 Activity Result launcher，与 Tauri 主 WebView 分开。

iOS 15+ 的媒体委托只允许可见、受信任、与顶层页面一致的 HTTPS 来源及 frame，合法请求返回 WebKit `.prompt`，由 WebKit 与系统呈现授权。点击原生“返回应用”、主动关闭或替换浏览器时停止摄像头/麦克风采集。iOS 定位继续使用 WebKit/系统默认流程，未新增自定义定位桥。

## 验证口径

- Android `BrowserPermissionTest`：生产权限处理类、真实原生站点确认、Android 系统麦克风拒绝、大致位置、已有系统权限仍需确认、跨来源/HTTP/异常端口/未知资源拒绝、并发请求、取消和隐藏后迟到确认。
- Android `smoke-mobile.cjs`：通过实际服务 WebView 调用 `getUserMedia` 和 `getCurrentPosition`，点击生产原生拒绝按钮，验证网页分别收到 `NotAllowedError` 和定位 `PERMISSION_DENIED`；保留已有 Cookie、UA、popup、固定业务采集和替换/关闭回归。
- Android 真实 HTTP 503 重试与子 iframe 隔离、网络安全策略回归保持启用。
- Linux 共用前端构建、29 项 domain、完整 UI 与账户/Cookie 模型证明保持启用。
- iOS CI 编译 Swift/Rust，安装新模拟器，验证 DOM 就绪、进程稳定和非白屏截图。此项不证明 iOS 权限弹窗交互已验收。

## CI 结果

源提交 `e4f64e67ebd5c9203c12e0aaf9fa7e2cefa74322` 的 [CI 47492134230](https://github.com/ZHT0711/neu-portal/actions/runs/47492134230) 四组全部成功。

| 检查 | 结果 |
| --- | --- |
| 账户/Cookie 模型证明 | 成功 |
| Linux 共用前端 | 构建、29 项 domain 与完整 UI 回归成功 |
| Android 36 | 编译、HTTP 恢复/网络策略/权限原生测试、真实 WebView 完整回归和 Rust 公开 HTTPS 成功 |
| iOS | Swift/Rust 编译、新模拟器安装、DOM 第 5 次就绪、两次启动同 PID（相隔 63 秒）、非白屏截图及最终 app 隐私 metadata 成功；截图已人工核对 |

Android 构建 APK 与实际安装包的 SHA-256 一致：`33fde086cd325f43eedd995432684cfdc96f98bf76b31b60d2bfa68b0b071214`。iOS 截图 SHA-256：`8bf3148998a37f6208e3017589e35d9b076cd13135eadfa8bda402ba82bb0793`。下载并逐文件散列的 29 份证据、检查范围与限制见 [证据汇总](tauri-browser-permissions-evidence-20261205.json)；原始证据在 `prototypes/tauri/outputs/ci-browser-permissions-final/`。

Android 权限仪器测试在同一个测试生命周期中执行站点与系统授权阶段，避免框架在用例间结束最后一个 Activity、触发 Tauri 进程退出。HTTPS 页面使用本地 WebView 拦截响应，按钮点击等待消息队列回调。最终测试通过后，目标进程收尾仍记录 `FORTIFY: pthread_mutex_lock called on a destroyed mutex`；之后新进程启动和完整 WebView/Rust HTTPS 检查成功。本轮不据此声称退出稳定性或真机无崩溃已验证。

同口径源码统计为 36,163 行、138 个受控源码文件，其中 Tauri 客户端/原生/工具 14,635 行；旧基线为 20,095 行。整库减半未达成。

## 仍未验证

真实校园 SSO/扫码/续期、签到/音视频等实际业务、iOS 权限弹窗和定位交互、物理设备、发行签名安装升级仍需分别验证。Android 原生权限回归中的受控请求用于覆盖取消/异步结果，并不等同于真实校园服务业务。没有全应用 100× 或整库减半的证据。
