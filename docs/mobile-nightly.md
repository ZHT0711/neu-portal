# Tauri 每夜构建与发布

## 下载和安装

打开 [智慧东大 Tauri 每夜版](https://github.com/ZHT0711/neu-portal/releases/tag/tauri-nightly)，点击发布说明中的下载链接。Release 资产在公开仓库可免登录下载。Actions Artifacts 用于 CI 诊断，GitHub 会检查登录状态，产物也会到期。

| 下载 | 核验与安装 |
| --- | --- |
| `*-android-arm64-debug.apk` | Android ARM64 调试包。CI 会检查 APK ZIP、原生库架构和签名。不同构建可能使用不同调试证书，覆盖安装失败时先备份数据，再卸载原测试包。 |
| `*-ios-unsigned.ipa` | iPhone ARM64 真机包。CI 校验应用标识、设备 Mach-O 架构、iOS 平台和 ZIP CRC。安装前需要用户自己的签名与描述文件。 |
| `*-ios-simulator-arm64.app.zip` | Apple Silicon 上的 iOS 模拟器包。解压后启动兼容的模拟器，用 `xcrun simctl install booted "/path/to/智慧东大.app"` 安装。 |
| `*-SHA256SUMS.txt` 和 `*-SOURCE_SHA.txt` | 同一套包的 SHA-256 和实际源码提交。按发布说明选同一构建的文件。 |

macOS 可在下载目录运行 `shasum -a 256 -c <清单文件>`。PowerShell 可用 `Get-FileHash <文件> -Algorithm SHA256`，将结果与清单对应行对照。只下载部分附件时按文件逐一核对。

IPA 已经是 ZIP 格式，请保留扩展名。签名工具报 ZIP 目录错误时，重新从 Release 下载并先对照 SHA-256。历史 Flutter iOS 下载另外提供内含 IPA 的外层 ZIP，请先解压出 IPA。 [Flutter 历史构建](https://github.com/ZHT0711/neu-portal/releases/tag/nightly)

## GitHub Actions

[每夜工作流](https://github.com/ZHT0711/neu-portal/actions/workflows/mobile-nightly.yml)每天按北京时间 03:29 进入 GitHub 调度，也支持在默认分支手动补跑。GitHub 负载可能推迟实际开始时间。

1. 选定一个完整的仓库内源码 SHA。迁移完成前，使用工作流内显式钉住且已通过 Tauri parity 检查的快照。Tauri 工程进入默认分支后，改用本次触发的默认分支提交。
2. 架构、类型、构建与领域检查通过后，分别构建 Android ARM64 和 iOS。iOS 使用 macOS 15 ARM runner + Xcode 26.3，先在模拟器运行真实应用启动检查，再归档 iPhone 设备包。仅在系统 UI 探测确认模拟器环境失败时切换运行时重试。
3. 读取两个任务的产物和校验清单，确认同一源码 SHA，生成公开下载候选和一套统一的校验清单。候选与原始 CI 产物保留 7 天。
4. 只有默认分支的定时和手动构建能发布。上传带构建编号的资产，经 GitHub 端摘要校验后更新 `tauri-nightly` 发布说明。旧下载继续可用。定时构建若发现相同源码已经公开发布，会完成构建检查并保留现有下载；手动补跑会生成新的下载套装。

工作流改动的 PR 会构建同一套候选，权限只读。需要提升固定源码时，先确认候选完整 SHA 和 Android / iOS 的对应 CI 结果。将最新构建提供给用户时，优先分享发布页，日志和临时产物留在 Actions。

## 维护与故障排查

- **包缺失**　先打开构建链接，依次检查 `source`、两项平台任务、`assemble` 和 `publish`。构建或上传失败时，上一次完整的公开下载仍可使用。
- **iOS 启动失败**　根据系统设置探测、应用 DOM、截图和进程日志区分模拟器故障与应用启动失败。
- **正式发行**　先确认版本和真机验收，通过维护者保管的 Android 发行签名与 Apple 签名流程准备发行包，再更新正式版本 Release。每夜工作流只更新 `tauri-nightly` 预发布。
- **历史 Release**　[历史版本](https://github.com/ZHT0711/neu-portal/releases)继续保留。Flutter 维护 CI 只产出诊断构建，公开发布由维护者显式操作。
