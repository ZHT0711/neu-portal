# 智慧东大 Tauri 客户端

主工程为本仓库的 `prototypes/tauri`，Flutter 客户端与 `assets/bridges/` 保留作为行为依据。历史独立目录 `E:/NEUPortal-tauri` 不再同步编辑。功能迁移验收以根目录 `outputs/tauri-parity-requirements.md` 为准，尚未完成全量验收。

## 构建

需要 Node.js 22、Rust 与目标平台工具链；Windows 另需 MSVC 和 WebView2，Android 需要 SDK/NDK 与 JDK 21，iOS 需要 macOS/Xcode。必须检出整个仓库：Rust 在编译时直接嵌入根目录的共享 `assets/bridges/`，运行时不读源码文件，也不下载远程脚本。

在本目录执行：

```sh
npm ci
npm run tauri -- dev
npm run tauri -- build --no-bundle
```

Windows 默认输出 `src-tauri/target/release/neu-portal-tauri.exe`。移动端：

```sh
npm run tauri -- android build --debug --target x86_64 --apk
npm run tauri -- ios init --ci --skip-targets-install
npm run tauri -- ios build --ci --debug --target aarch64-sim
```

iOS 自定义桥位于 `src-tauri/ios/`，通过 Swift Package 链接。`gen/apple` 是生成的应用工程，不承载手工维护的桥接源码。Android 桥位于 `src-tauri/gen/android`；Rust HTTPS 使用 Android 系统证书校验器，插件加载时初始化 JVM 绑定，Java verifier 版本跟随 Cargo.lock。

## 已实现与待验证范围

客户端包含密码认证/短信挑战与官方网页认证入口、加密会话、线路选择、门户首页/课表/服务目录、成绩/校园卡/学习任务的接口或固定网页采集、偏好/主题/辅助功能和离线演示。原生服务页返回主应用时保留文档供同步，显式关闭或替换使旧采集失效并释放视图。Android/iOS补齐加载进度、主文档错误提示与重试、校验后的新窗口链接在原服务页打开；Android临时弹窗不请求网络或执行远程脚本。

成绩页支持直接读取及教务网页补充同步，失败学期保留旧成绩并提示；网页同步结果通过固定解析器写入加密成绩缓存。校园卡显示部分失败警告、流水终端、交易后余额和手续费，切月只选择账期，点击同步才访问官方页面。

账户数据仅在服务器资料确认相同账号后保留，退出或切换账号使旧异步结果失效。Windows DPAPI、Android Keystore AES-GCM、iOS Keychain 保存设备会话；不读取 Flutter 已存的密码或 Cookie。远程页面没有主窗口 IPC 能力，采集脚本由客户端固定嵌入，不能由调用方传入任意脚本。

这些实现不代表真实校园登录、扫码、续期、所有服务可达、浏览器权限/新窗口、真实手机、发行签名安装升级或全部平台业务流程已通过。服务目录与教学数据接口可能随校园系统变化。当前也没有全应用 100× 或整库减半的证据。

## 验证

```sh
npm run build
node tools/test-domain.mjs
cargo test --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
node ../../tools/test_learning_bridges.mjs
```

先启动 `npm run dev -- --host 127.0.0.1 --port 1422`，再运行：

```sh
NEU_PREVIEW_URL=http://127.0.0.1:1422 node tools/smoke-ui.cjs
```

PowerShell 请用 `$env:NEU_PREVIEW_URL = 'http://127.0.0.1:1422'` 设置环境变量。

`tools/smoke-native.cjs` 和 `tools/smoke-session.cjs` 使用实际 Windows 原生窗口及合成会话；必须使用隔离测试 identifier/数据目录，不能对已有真实会话运行。后者还需 debug 构建的 `NEU_TAURI_OFFLINE_SMOKE=1` 网络隔离开关。

`NEU_ANDROID_SERIAL=emulator-5554 bash tools/run-mobile-smoke.sh` 安装 Android APK，运行原生 WebView 拦截夹具与独立 Rust 公开 HTTPS 请求；脚本只接受明确指定的隔离模拟器。`tools/run-ios-smoke.sh` 在一次性 macOS CI runner 创建新模拟器，验证安装、稳定进程、主页面 DOM 就绪和非空白截图，结束删除该模拟器。就绪诊断仅在测试进程显式设置 `NEU_IOS_STARTUP_DIAGNOSTICS=1` 时执行固定 DOM 检查，不记录页面文本或凭据。截图检查只排除空白画面，不代替业务操作验收。

CI 在 `.github/workflows/tauri-parity.yml`，按当前维护要求统一承担编译与测试。Windows任务额外构建应用并上传 `windows-tauri-application`（EXE及提交/大小/SHA-256清单）；`windows-ui-evidence`保存UI结果与截图。验证范围、产物哈希和已发现反例见根目录 `outputs/tauri-mobile-webview-20261204.md`、`outputs/tauri-invariants-20261203.md`。本目录 `outputs/` 保存本地日志，不纳入源码。共享采集脚本改动也会触发 Tauri CI；CG 和学习通专用扩展保留在本子工程中。
