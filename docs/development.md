# 开发入口与 CI

## 工程位置

| 工程 | 入口 | 验证 |
| --- | --- | --- |
| Tauri 移动客户端 | [迁移分支的 prototypes/tauri](https://github.com/ZHT0711/neu-portal/tree/perf/service-search-index/prototypes/tauri) | [Tauri parity checks](https://github.com/ZHT0711/neu-portal/actions/workflows/tauri-parity.yml) 跑缓存与 Cookie 模型证明、架构边界、TypeScript 构建、领域与浏览器回归、Android WebView、iOS 启动。 |
| Flutter 历史客户端 | [lib/main.dart](../lib/main.dart) | [Flutter maintenance CI](https://github.com/ZHT0711/neu-portal/actions/workflows/build.yml) 跑 Flutter 和桥接回归、构建 APK 和未签名 IPA。 |
| 共享门户桥接 | [assets/bridges](../assets/bridges/) | 站点脚本随客户端打包，变更要验证两条客户端路径。 |

移动开发仅覆盖 Android 和 iOS。Web 预览用于调试页面，Windows 桌面代码的最后版本见 [桌面归档](https://github.com/ZHT0711/neu-portal/tree/archive/tauri-desktop-last-ci-20261205)。

## Tauri

检出整个仓库，进入 `prototypes/tauri/`。Node.js 22 与锁文件决定前端依赖。移动编译还需要 Rust、JDK 21 / Android SDK 36 / NDK 28.2 或 macOS / Xcode 26。日常变更提交后由远端 CI 构建和测试。浏览器预览使用 `npm run dev`，只用于本机界面调试。

- 先读[客户端 README](https://github.com/ZHT0711/neu-portal/blob/perf/service-search-index/prototypes/tauri/README.md)和[应用架构](https://github.com/ZHT0711/neu-portal/blob/perf/service-search-index/docs/architecture/mobile.md)。
- 前端从 `src/app/compose.ts` 组合，业务逻辑沿 `features/<功能>/` 按界面、操作和副作用分层。`src/platform/native.ts` 定义共享前端到 Rust 的契约。设备 WebView、登录 Cookie 和系统安全存储由 Kotlin / Swift 适配。
- `npm run check:frontend` 校验架构边界、TypeScript、生产构建和领域回归。`npm run test:native-policy` 校验原生数据合并与隔离策略。WebView 和权限行为继续看平台原生任务的输出。
- [迁移验收范围](https://github.com/ZHT0711/neu-portal/blob/perf/service-search-index/outputs/tauri-parity-requirements.md)列出状态、证据和限制。分支上的 `outputs/` 保存带日期的历史实验，适用提交以报告记录为准。

GPU、网络、账号和系统 API 都会影响真机体验。浏览器截图与合成账号回归用于验证行为，性能结论需要同设备、同工具链、同场景的对照。

## Flutter 历史基线

根目录保留 Flutter 实现，方便复核行为与维护旧安装。当前工作流使用 Flutter 3.47.8、JDK 21、Android SDK 和 Xcode 26（iOS 玻璃 API 的编译依赖）。`lib/core/` 管理传输、登录、会话与主题，`lib/pages/` 承载首页、课表、服务和浏览器界面。

- 保持登录开启时，设备安全存储可保存用于恢复会话的信息。根据账号与认证方式，会话恢复可能使用已保存的加密凭证或网页会话。退出登录会清除当前登录状态。
- 历史布局与性能证据见 [Flutter 性能记录](../outputs/performance-20261101.md)。
- Flutter CI 的 APK 与未签名 IPA 位于对应运行的 Artifacts。公开旧版本请从 [Flutter 历史构建](https://github.com/ZHT0711/neu-portal/releases/tag/nightly) 下载。旧 Android 签名只用于兼容既有包，正式发行应使用项目维护者独立保管的签名密钥。
