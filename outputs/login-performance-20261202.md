# 登录保持、请求性能与 Tauri 原型 · 2026-12-02

## 依据与范围

依据用户提供的 `D:/逆向/out/智慧东大_登录与持久化分析.md`，修复 Flutter 客户端，并开出独立的 Tauri Windows 原型。APK 字符串只用于定位，不把文档中推测的明文存储、加密协议或校外网络行为当作已验证事实。本轮沿用现有 CAS RSA 登录与官方网页认证，没有实现未经验证的 `app_login/commit` 协议。

保留了工作区原有的服务分类/搜索索引、日程合并优化及相关回归，不涉及 `.agents/`、`ppt_assets/`、`presentation/`。

## Flutter 行为变化

- 自动线路下，公开门户和 CAS 优先直连；打开内网服务时才探测校园网并按需准备 WebVPN。兼容实际网关重定向、旧代理会话，以及公开门户拒绝时复用已有网关票据。
- 启动从加密存储恢复 Cookie、资料和登录态，再后台合并验活。断网或普通 WAF 拒绝保留快照；明确认证过期后，保存的同账号密码最多自动尝试一次。网页认证清除旧账号保存的密码。
- CAS 验证、网关换票与前台验活合并并发请求。请求记录会话修订号，迟到的认证失败可复用刚完成的续期。
- 保存和删除串行；合并期间发生的新 Cookie/资料形成最终快照。首次抓取及后续旧原生值均不能覆盖更新的精确 HTTP Cookie；退出/切账号后的旧异步结果不能重新保存会话。
- WebView 交接优先使用原生完整 Cookie API；保留精确的域、Path、有效期、HttpOnly/Secure。Android CookieManager 不提供的元数据仍属于推断值，未把它们当成服务端原始属性。
- 隐藏的成绩/课表页只预热 UI，进入可见状态后联网。数据卡详情最多四项并行，保持服务器顺序，单项失败保留占位；响应体及重定向读取有超时。

两个只读子代理的评审发现三处边界问题，均已修改并增加回归：首次旧原生票据覆盖新 HTTP 票据、校园探测成功后仍黏住门户网关线路、门户准备的并发 Future 误满足内网服务准备。不同线路需求现在排队升级；多个内网调用仍共享一次准备。

## Flutter 验证与 APK

- 全量 `flutter test --no-pub --reporter expanded`：**183 项通过**。
- `dart analyze --fatal-infos`：**No issues found**。
- `node tools/test_portal_document.mjs`、`node tools/test_learning_bridges.mjs`：通过；`python tools/test_verify_ipa.py`：7 项通过。
- Android release 的三个 ABI 构建成功，三个 APK 均通过 `apksigner verify`；版本 `1.0.0+9`。拆分 ABI 会调整 Android versionCode，例如 arm64 包为 2009。
- 构建使用本机 Flutter、Android SDK 与 JDK；Gradle 代理只设置在构建进程，不修改系统配置。最终 APK 的编译时间晚于最后源码修改时间。
- Dart/Rust LSP 未能完整回答，未把未确认或空诊断算成通过。Dart 以 SDK 分析器为依据，Rust 以 Cargo 编译/测试为依据；TypeScript 的主动 LSP 检查通过。

本机交付目录：`outputs/releases/20261202/`。

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `dongda-yihaotong-arm64-v8a.apk` | 21,998,085 | `394F6E26E0F63A7AFD63FEA4263C8BFAC3ED7F0B991B594876E434608707EF0A` |
| `dongda-yihaotong-armeabi-v7a.apk` | 19,695,969 | `033811D80B912A6C2DB1E44F211922CA20336434423E2C359C7FE4C3265D8A06` |
| `dongda-yihaotong-x86_64.apk` | 23,489,545 | `505CF41186EB3B18210D930771E5AC6B08BF675D8DFA83D3E37001DD88620055` |

## Tauri Windows 原型

开发工程为 `E:/NEUPortal-tauri`；可独立构建的源码快照放在仓库 [prototypes/tauri](../prototypes/tauri/README.md)。27 个源码/配置/图标文件逐个核对哈希一致，快照目录额外执行 `npm ci`、前端 build 与 `cargo check --locked` 通过。

已实现 59 项离线服务目录、首页/分类/搜索、官方 CAS 独立认证窗口、受限服务窗口、门户个人资料读取、DPAPI CurrentUser 加密会话、启动本地恢复。Windows 原生 WebView2 桥保留 host-only、域、Path、有效期、HttpOnly、Secure、SameSite；HTTP 重定向吸收新票据。同步失败保留同一会话的旧资料，票据变化后清除旧账号资料。清除会话会使在途同步失效并关闭远程窗口。

认证和服务窗口无原生能力；自定义命令再检查调用窗口和本地来源。原型没有密码表单，没有读取或迁移 Flutter 凭据。

验证结果：

- TypeScript/Vite production build：通过；应用 JS 约 16.6 kB、CSS 约 10.7 kB（未压缩），不含校徽；无在线字体/脚本依赖。
- Cargo check：通过；Release Rust 测试 **8 项通过**，含 Cookie 域/路径/过期、CAS service、资料解析/隔离、DPAPI 往返与篡改检测。
- 独立 Chrome 检查 **11 项通过**：首页、59 项目录、搜索、空结果、中文组合输入、Ctrl+K、分类重置、920px 布局、返回首页、无外部请求、无页面异常。
- 最终 Release EXE 的原生检查 **7 项通过**：生产内嵌资源、本地 IPC、拒绝非目录地址、独立认证窗口、远程 IPC 拒绝、原生 Cookie 查询完成、清除本地会话。
- 合成加密会话检查 **5 项通过**：DPAPI 密文、启动本机资料、原生 Cookie 恢复、独立进程重启后再恢复、清除删除快照。连续两次启动均保留 host-only、`Path=/tpass`、Secure、HttpOnly 和有效期；没有向学校提交合成票据。
- 原生检查在 CAS 域下使用离线页面替身，无真实账号认证。调试端口仅通过被测进程的环境变量启用，不进入产品配置。

Windows EXE：`E:/NEUPortal-tauri/outputs/neu-portal-tauri-0.1.0.exe`，**13,479,424 字节**，SHA-256：

`26FF8579C56757E308F63E981AB2B7EF23562E09D93A505F47080C28D9BCBA45`

![Tauri Release 程序的匿名首页](tauri-native-20261202.png)

## 交付边界

没有连接 Android 设备，没有真实学校账号端到端登录、跨重启 SSO、短信/扫码验收，也没有 iOS 本机构建/运行验证。测试不能证明真机帧率、CPU、耗电或所有学校服务的当前可达性。

Tauri 当前为 Windows 原型：课表、成绩等完整业务与移动端尚未迁移，自动 WebVPN 选路也未迁入。Android Cookie 桥和 iOS/macOS 工具链需后续工作。它与 Flutter 修复分别构建、分别验证。

二进制保存在上述本机交付目录；GitHub 评审分支包含源码、测试、截图和 [校验清单](login-performance-20261202.json)。本轮不修改应用签名密钥、不重写仓库历史，不触发 main 分支的 nightly 发布。
