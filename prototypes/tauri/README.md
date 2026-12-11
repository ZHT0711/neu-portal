# 智慧东大 Tauri 客户端

本目录维护 Android 和 iOS 客户端。根 Flutter 工程保留作为行为基线，`assets/bridges/` 为两边共用的网页同步桥接。查阅[应用架构](../../docs/architecture/mobile.md)、[迁移验收记录](../../outputs/tauri-parity-requirements.md)及[每夜下载与构建流程](../../docs/mobile-nightly.md)。

## 构建

编译与测试统一在 CI 执行，本机仅编辑及静态检查。CI 需要 Node.js 22、Rust 与目标平台工具链；Android 需要 SDK/NDK 与 JDK 21，iOS 需要 macOS/Xcode。必须检出整个仓库：Rust 在编译时直接嵌入根目录的共享 `assets/bridges/`，运行时不读源码文件，也不下载远程脚本。

Tauri parity CI 在本目录执行 `npm run check:frontend`、Android x86_64 模拟器回归与 iOS ARM64 模拟器回归。每夜构建另外产出 Android ARM64 APK、iOS ARM64 模拟器归档和 iPhone ARM64 未签名 IPA。以下为 CI 使用的构建命令：

```sh
npm run tauri -- android build --debug --target x86_64 --apk
npm run tauri -- ios init --ci --skip-targets-install
npm run tauri -- ios build --ci --debug --target aarch64-sim
npm run tauri -- ios build --ci --target aarch64 --no-sign
```

iOS 自定义桥位于 `src-tauri/ios/`，通过 Swift Package 链接。`gen/apple` 是生成的应用工程，不承载手工维护的桥接源码。Android 桥位于 `src-tauri/gen/android`；Rust HTTPS 使用 Android 系统证书校验器，插件加载时初始化 JVM 绑定，Java verifier 版本跟随 Cargo.lock。

## 已实现与待验证范围

客户端包含密码认证/短信挑战与官方网页认证入口、加密会话、线路选择、门户首页/课表/服务目录、成绩/校园卡/学习任务的接口或固定网页采集、偏好/主题/辅助功能和离线演示。原生服务页返回主应用时保留文档供同步，显式关闭或替换使旧采集失效并释放视图。Android/iOS补齐加载进度、主文档错误提示与重试、校验后的新窗口链接在原服务页打开；Android临时弹窗不请求网络或执行远程脚本。

成绩页支持直接读取及教务网页补充同步，失败学期保留旧成绩并提示；网页同步结果通过固定解析器写入加密成绩缓存。校园卡显示部分失败警告、流水终端、交易后余额和手续费，切月只选择账期，点击同步才访问官方页面。

账户数据仅在服务器资料确认相同账号后保留，退出或切换账号使旧异步结果失效。Android Keystore AES-GCM、iOS Keychain 保存设备会话；不读取 Flutter 已存的密码或 Cookie。远程页面没有主窗口 IPC 能力，采集脚本由客户端固定嵌入，不能由调用方传入任意脚本。

Android 认证/服务 WebView 支持摄像头和麦克风，服务页支持定位：仅可见的、受信任的 HTTPS 页面可请求与顶层页面相同来源的权限；每次先展示站点确认，再按需弹出 Android 系统权限框。系统已授权时仍需站点确认，定位接受大致位置且不持久保存站点授权。导航、返回应用、关闭、替换视图或宿主 Activity 停止时撤销尚未完成的请求；Activity 退到后台后不能新建站点请求，恢复前台也不会复活旧授权。系统权限框本身可能暂停 Activity，因此不把单独的 onPause 当作取消。未知资源、跨来源请求和 HTTP 页面被拒绝。iOS 15+ 对可见、受信任且来源一致的媒体请求交给 WebKit 展示站点与系统授权；返回应用时停止媒体采集。iOS 定位继续使用 WebKit/系统默认流程，真机交互待验。

这些实现不代表真实校园登录、扫码、续期、所有服务可达、浏览器权限/新窗口、真实手机、发行签名安装升级或全部平台业务流程已通过。服务目录与教学数据接口可能随校园系统变化。当前也没有全应用 100× 或整库减半的证据。

重选当前导航页签只回到顶部，不清空正在编辑的日程，也不会额外读取课表或首页摘要。切换到另一页仍按原流程加载；手动刷新入口保持不变。

## 验证

```sh
npm run build
node tools/test-domain.mjs
node ../../tools/test_learning_bridges.mjs
```

先启动 `npm run dev -- --host 127.0.0.1 --port 1422`，再运行：

```sh
NEU_PREVIEW_URL=http://127.0.0.1:1422 node tools/smoke-ui.cjs
```

要复测课表同周切日性能，可在构建后的本地预览地址上运行 `NEU_PREVIEW_URL=<预览地址> node tools/perf-schedule.cjs`。脚本使用离线课表，记录点击日期时新建的 DOM 元素、同步事件耗时，以及同周切日产生的周课表请求数；这些数据不代表真机帧率。

构建、领域测试与 UI 冒烟检查在 Linux CI 执行。桌面原生测试脚本随远程桌面分支归档。应用标识 `cn.neu.portal.desktop` 保留，以维持移动端已安装应用与设备会话的连续性。

`NEU_ANDROID_SERIAL=emulator-5554 bash tools/run-mobile-smoke.sh` 安装 Android APK，运行原生 WebView 拦截夹具与独立 Rust 公开 HTTPS 请求；脚本只接受明确指定的隔离模拟器。末尾的 `tools/smoke-mobile-lifecycle.cjs` 验证两次 Home/前台恢复保持相同进程、相同文档和可用 Rust IPC，再验证系统 force-stop 后的冷启动。它按正常应用 PID 保存并检查致命日志，完整仪器/系统日志另行保留；force-stop 是系统主动终止，不作为优雅退出或 Activity 销毁稳定性的证明。`tools/run-ios-smoke.sh` 在一次性 macOS CI runner 创建新模拟器，验证安装、稳定进程、主页面 DOM 就绪和非空白截图，结束删除该模拟器。就绪诊断仅在测试进程显式设置 `NEU_IOS_STARTUP_DIAGNOSTICS=1` 时执行固定 DOM 检查，不记录页面文本或凭据。截图检查只排除空白画面，不代替业务操作验收。

CI 在 `.github/workflows/tauri-parity.yml`，按当前维护要求统一承担编译与测试。仅构建 Android/iOS，Linux 执行共用前端与领域回归；`mobile-frontend-evidence`、`android-native-webview-evidence` 和 `ios-simulator-startup-evidence` 保存各自证据。验证范围、产物哈希和已发现反例见根目录 `outputs/tauri-mobile-webview-20261204.md`、`outputs/tauri-invariants-20261203.md`。本目录 `outputs/` 保存本地日志，不纳入源码。共享采集脚本改动也会触发 Tauri CI；CG 和学习通专用扩展保留在本子工程中。
