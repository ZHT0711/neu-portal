# 移动原生浏览器、采集与网络验证

日期：2026-12-04。工程：`prototypes/tauri`。本报告对应本次移动端采集/TLS工作树；提交SHA与云端结果另行追加。未使用真实校园账号。

## 本机产物与结果

- Android 36 Google APIs x86_64隔离模拟器`emulator-5584`，Chromium WebView `133.0.6943.137`。
- APK：`src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`，402,076,344 bytes，SHA-256 `F0500AC179025C8C8AF680CE214284DB2831217CF88963155D80394558180F65`。安装后的`base.apk`哈希与该构建一致。
- 使用`RUSTFLAGS=-D warnings`执行`npm run tauri -- android build --debug --target x86_64 --apk`，退出码0；前端构建先于Rust资源嵌入，不并行写dist。
- Windows严格release回归现为52项通过，domain 28项通过，提交8a2ae99的Windows云门禁也已成功。Swift语法解析只证明语法；实际iOS构建/启动证据见后文。

## 原生 WebView 夹具

运行`NEU_ANDROID_SERIAL=emulator-5584 node tools/smoke-mobile.cjs`。初始状态无学校会话，通过CDP截获教务/慕课/学习通页面，合成教务成绩响应，不使用真实学校数据。

通过项：主WebView与原生服务WebView可用；远程页面不能调用应用IPC；主页面不能调用私有任意脚本接口；实际点击“返回智慧东大”后仍可执行Rust固定成绩采集脚本并收到93分夹具；取消延迟采集后拒绝旧结果；同URL替换拒绝旧请求并销毁旧WebView；系统Back先返回页面历史，再隐藏保留末页供同步；显式关闭后拒绝采集；慕课和学习通原生Cookie回调在缺少身份时于HTTP请求前拒绝。

## Rust HTTPS 运行反例与修复

初次单独调用公开`portal_hot_search`时，Logcat显示`rustls-platform-verifier ... Expect rustls-platform-verifier to be initialized`，tokio worker panic且IPC不返回。WebView夹具无法覆盖Rust网络客户端；APK编译成功也无法排除此错误。

修复：Android native插件在`load`中先调用JNI初始化系统证书校验器；Gradle从Cargo.lock读取`rustls-platform-verifier-android`版本并引入对应Java组件；ProGuard显式保留Rust通过JNI调用的校验类和native入口。不改变证书验证策略。

同一APK执行独立`tools/smoke-mobile-network.cjs`，公开门户HTTPS请求成功、返回数组，最近一次耗时1,094 ms（含探针结束后的匿名Cookie清理）。该脚本有35秒总看门狗。返回网络错误只证明IPC及时结束，不能视为握手成功；本机这次实际是`success:true`。探针不提交账号，执行结束清理公开接口设置的匿名Cookie。清理后原生WebView夹具完整重跑通过。

## 复现与证据

Linux/macOS Android环境可运行`ANDROID_HOME=... NEU_ANDROID_SERIAL=emulator-5554 bash tools/run-mobile-smoke.sh`；Windows可直接安装上述APK、启动应用、将9247转发到应用`webview_devtools_remote_<pid>`，设置`NEU_ANDROID_SERIAL`后运行两个Node脚本。

同目录`tauri-mobile-evidence-20261204.json`保存原生fixture和独立公开HTTPS结果。原始构建、运行日志位于`prototypes/tauri/outputs/`，没有学校账号/密码或Cookie明文。新增CI分别执行Android模拟器原生smoke、独立Rust HTTPS请求和macOS iOS simulator编译。

## 云端交叉验证与 iOS 链接反例

提交 `e04f7cbb189613e27c8878f42d83a8053dfe6cc3` 的 [CI 47253302733](https://github.com/ZHT0711/neu-portal/actions/runs/47253302733) 已完成：Windows、账号缓存模型证明、Android原生WebView与独立Rust HTTPS均成功；iOS失败，不能将该run报告为全绿。云端Android安装APK SHA-256为`c3f7b20d635a65fef743ace3d0111641bb4473ffd534eceaba8d8708a7cc36a1`，fixture `passed:true`，公开HTTPS `success:true`、9,606 ms。此云端产物与本机APK分别标识，不混用哈希。

iOS实际链接器报`Undefined symbols for architecture arm64: _init_plugin_session_cookies`。旧Swift文件只位于生成工程目录，并未作为静态包链接入Rust库；Windows上的语法解析没有发现此缺口。现将桥接源码移入`src-tauri/ios/Sources/`，通过Swift Package与Tauri构建辅助函数编译链接；Tauri Swift API从Cargo依赖路径取得，生成依赖链接受gitignore保护。构建辅助依赖使用与当前Tauri一致的`build-2`特性，未引入旧HTML解析依赖。系统强调色改从主线程的实际UIView获取，以支持声明的iOS 13基线。

本次Windows严格release回归45项通过；提交`5af371a69397e1ec66d8a60267046b8a4f51d38a`的[CI 47255313943](https://github.com/ZHT0711/neu-portal/actions/runs/47255313943)已完成，Windows、Android、账号证明和iOS simulator完整编译/链接均成功，Xcode日志包含`BUILD SUCCEEDED`。该结果尚未涵盖iOS实际启动，新增fresh simulator安装/启动/进程存活及截图门禁将另行执行。

继续审计发现原`is_allowed_service_url`接受`http://pass.neu.edu.cn/`，与认证域不降级的记录冲突；已先运行新增回归并观察失败，再修复Rust/Android/iOS三端服务导航规则。Rust严格release测试46项全部通过，包含三个认证域的大小写/末尾点变体、正常教务HTTP与精确网关端口。提交97b3699的Android云构建发现Kotlin表达式函数内新增显式return不合法，现改为最终布尔条件，本机`:app:compileUniversalDebugKotlin`已成功，修正提交8a2ae99在云端PR运行47257519693中完整Android构建、原生fixture和独立HTTPS检查均通过；同提交push运行Android因Maven429失败，已重试失败job，不能把429误报为源码编译错误。

提交97b3699的[CI 47256349279](https://github.com/ZHT0711/neu-portal/actions/runs/47256349279)中iOS构建及实际安装启动均已成功：一次性iPhone模拟器`19F09E95-A66B-449A-B487-3353698EF82E`，bundle `cn.neu.portal.desktop`，PID12904在8秒观察窗口前后相同。启动截图SHA-256为`331502d4b75c8f47f46a1bf963c8a29cca79405e1832a263542f16c1d0d9748d`，下载后人工检查确认主界面、中文和底栏渲染。该测试没有执行真实校园认证或其他业务，也不代表该次全部CI成功（Android上述编译问题仍在该旧提交）。

## Android系统HTTP策略反例与修复

旧release配置全局禁止明文，抵消了导航层对旧校园HTTP服务的允许。用本机原安装APK（SHA-256 `EA3BF8CB...2345CC7`）执行新增`NetworkPolicyTest`，实际观察到`jwxt.neu.edu.cn`被`NetworkSecurityPolicy`拒绝。新主Manifest引用`network_security_config.xml`，debug/release共用：默认拒绝明文，明确允许现有目录根域及8个旧IP，认证域及其子域明确拒绝明文；端口仍由导航allowlist独立限制。保留默认系统证书信任，不添加自签名证书或证书验证豁免。

新APK上的仪器测试通过16个旧目录host、7个禁止host和3个本地asset/dev host策略查询。release合并Manifest确认也引用该策略；未以debug运行宣称release安装通过。新增仪器APK只重用Tauri已完成的应用编译，单独Gradle打包时排除Rust聚合构建任务，避免在Tauri options server结束后错误触发所有ABI构建；没有跳过前一步生产APK构建。

`tools/run-mobile-smoke.sh`现先安装并执行该系统策略测试，匹配`OK (1 test)`才继续fixture/公开HTTPS。本机完整脚本exit0、仪器APK构建exit0；安装后base.apk哈希与上文新产物一致。日志位于`outputs/mobile-network-policy-before.log`、`mobile-network-policy.log`、`network-policy-full-smoke.log`，源码统计随新增测试更新。

## 移动退出 Cookie 反例与修复

Flutter 的 `clearWebViewCookies` 清空应用 WebView 的整个 Cookie 存储；此前移动 Tauri 仅按 `StoredState.cookies` 的键删除。新增夹具先在慕课页设置合成 `NEU_SMOKE_UNCAPTURED` Cookie，不采集到 Rust 快照，然后退出并重开同一页。原 APK `E94143A9...77E3C` 运行失败（exit1）：Cookie 仍存在；失败断言前已删除合成标记。

修复后 Rust 先异步等待关闭服务/登录页面，再调用原生全 Cookie 清理并清除账号快照；不跨 await 持有同步会话写锁。Android 使用应用内 `CookieManager.removeAllCookies` 并等待回调/flush，登录页 dismiss 时停止加载并销毁。iOS 停止登录加载并删除 default WK Cookie store 的所有 Cookie，避免只清快照键。偏好/本地事项仍按原数据过滤策略保留。

上述当前 APK 的完整 `run-mobile-smoke.sh` exit0，包含系统网络策略、新退出夹具、原有采集生命周期和独立 Rust HTTPS；严格 Windows release 46项通过。红/绿日志：`prototypes/tauri/outputs/logout-cookie-red.log` / `logout-cookie-green.log`。iOS 本次只在 Windows 解析过语法，新提交的云端构建/启动须独立核实，没有 iOS 退出业务运行证据。上一提交 a36b93e 的云端 Android、Windows 和 proof 已成功，iOS 仍在运行。

## Rust传输与换票策略对齐

接续检查复现旧请求层误拒教务HTTP、放行CAS任意TLS端口、换票重定向允许HTTP三例。现请求层复用导航白名单，换票检查完整URL，WebVPN编码前校验原始目标并保证已编码URL幂等。请求策略阶段的APK完整移动回归exit0、独立HTTPS成功；当时严格Windows50项通过。详细红/绿记录见`tauri-transport-policy-20261204.md`；当时浏览器所选线路尚未集成，现状见下一节；真实校园换票仍未完成验证。

## 浏览器实际线路接入

此前桌面/移动`open_service`直接打开传入地址，所选线路没有应用到业务WebView。现二者共用`prepare_service_destination`：在会话串行锁内准备目标，按direct/webvpn/auto选择线路，解开之前保存的标准Wengine URL，保持query/fragment；CAS与非校园学习平台保持直连。auto模式在有应用Cookie的非门户校园目标上复用30秒探测结果或重新探测；无应用会话时auto允许站点显示自身登录，显式WebVPN可打开网关登录。可用CAS需换票时通过受约束的换票流程，新票据在业务窗口打开前恢复；版本变化取消打开，不跨await持有同步写锁。离线smoke显式拒绝换票网络。

Android实际页面夹具新增验证：选择WebVPN后打开`https://webvpn.neu.edu.cn/http/<cipher>/path?q=fixture#route`，再选择direct并传入同一网关URL，页面实际变为`http://jwxt.neu.edu.cn/path?q=fixture#route`。完整脚本与独立HTTPS通过；纯函数覆盖三种模式、auto门户例外、旧IP端口、非校园平台、无效编码拒绝，严格Windows51项通过。最终日志为`browser-route-final-build.log/.err`、`browser-route-mobile-smoke.log`和`browser-route-windows-tests.log`。这些不证明真实校园换票、全部网络变化、iOS业务或发行运行。

## 移动浏览器工具与iOS配置接入

Android/iOS原生服务窗口新增工具菜单：桌面版切换、复制当前链接、用系统浏览器打开。菜单只使用当前WebView地址且再次校验服务白名单，不增加公共任意脚本或URL分派命令。Android恢复手机模式时使用创建WebView时的真实设备UA；iOS恢复时清customUserAgent，保留系统WKWebView默认UA。切换只改变UA并刷新，不重建或清Cookie存储。

Android36完整回归实际点击菜单：navigator.userAgent与后续导航请求User-Agent同时切到桌面，再恢复为Android16/WebView133的原始字符串；两次均保留合成Cookie。复制通过WebView的实际粘贴操作读取当前完整地址。首轮测试使用adb input keycombination未注入有效粘贴，改用CDP键盘Control+V后完整重跑通过，不以无断言的UI点击替代复制结果。只访问隔离模拟器剪贴板，不触碰Windows剪贴板。另修复原工具栏52px误作dp：现48dp，在420dpi模拟器实测126px。

源iOS overlay复制原Flutter的WebContent HTTP例外及camera/mic/location用途说明，使用bundle.iOS.infoPlist接入，安装脚本检查最终app/Info.plist是否合并，输出ios-web-policy.json。提交20b9c2c的macOS CI已完成菜单Swift代码类型检查/链接，安装脚本验证最终app/Info.plist确实包含WebContent HTTP例外及三项用途说明，并完成模拟器安装/启动。metadata检查不代表权限授权、旧校园HTTP或工具菜单已在iOS实际操作；后续认证导航修复须跟随新提交另验。

本轮本机日志：native-tools-final-build.log/.err、native-tools-mobile-smoke.log（exit0）、native-tools-windows-tests.log。APK哈希见上文。Android/iOS系统外部浏览器的实际OS分派尚未断言，iOS工具菜单业务操作未测。

## 认证窗口独立导航策略

新增严格Rust回归首先失败于`https://pass.neu.edu.cn:4443/tpass/login`（exit101）：桌面登录导航只检查HTTPS校园host，没有标准端口条件。Android在20b9c2c APK上实际打开CAS夹具后，跳转`https://www.icourse163.org/login-scope-fixture`成功，新增断言失败（exit1）。代码检查还发现iOS将登录和业务导航都交给允许校园HTTP的服务规则；该项是源码反例，没有声称已在iOS实际跳转。

现桌面认证URL要求HTTPS/443校园域，Android单独校验校园认证导航，iOS按当前login/service WebView身份选择对应策略并拒绝旧视图导航。学习平台会话读取通过自身校验入口。修复后的本机严格Windows52项通过（exit0），新APK的完整Android脚本exit0：CAS窗口分别尝试外部学习平台、校园HTTP和认证域非标准TLS端口，均保持原登录地址且不产生这些目标的请求；工具菜单、采集生命周期、退出清理、线路还原及独立HTTPS仍通过。

红/绿日志为`auth-navigation-red.log`（Rust）、`auth-navigation-mobile-red.log`、`auth-navigation-mobile-green.log`和`auth-navigation-windows-green.log`。提交bdda624的macOS CI已完成新Swift代码编译链接及安装启动；iOS认证导航业务尚未运行验证。

## 最新已完成的云端基线

提交755c7c649ecf7e0cbe1388de5983e328423121c1的[CI 47263416268](https://github.com/ZHT0711/neu-portal/actions/runs/47263416268)已完成，Windows、Android、账号/Cookie模型和iOS四job全部成功。新iOS启动证据：一次性模拟器932012B3-3EB3-43A9-AEDB-476331ACE6F1，PID22124在8秒前后相同，截图SHA-256为9e73a65c9dc1359abaa3c9fad501066b7116c488dbcff4f16bc5ca26ed3487df，下载检查主界面/中文/底栏可见。此已完成基线包含退出/传输/线路修复。随后提交20b9c2c12a0fddf70f85b5173fc2fd098b4c0dce的[CI 47265963235](https://github.com/ZHT0711/neu-portal/actions/runs/47265963235)也已四job全部成功，覆盖工具菜单及iOS overlay：实际app字段检查通过，一次性模拟器DABF852C-7608-40F2-A3D4-1375F95C5F3B，PID12899在8秒前后相同，截图SHA-256为de76c824668871bd662bb906c6223edcb873ff06d6c1f004c000dc21cdb216c3。认证导航修复提交bdda624625e3e2c28a895d5102091cd1b8e86de1的[CI 47267441410](https://github.com/ZHT0711/neu-portal/actions/runs/47267441410)已四job全部成功，Windows严格Rust52项、Android原生策略/采集/认证导航及独立HTTPS、账号/Cookie证明均通过。iOS新Swift代码完成编译链接、metadata检查和fresh simulator安装启动：模拟器679265AF-4DFE-4DF0-9F2F-44BFA5802AC3，PID11847在8秒前后相同，截图SHA-256为812af66e546baa71908565aac5fbeda47dfa8f24d5488fba7f022a8e0665824c。原始产物下载至prototypes/tauri/outputs/ios-runtime-bdda/；这不证明iOS认证导航或其他业务操作。该CI不含随后课表改动。

## 范围限制

这些结果不证明真实校园认证、持久化续期、所有浏览器控件/权限、新窗口、真实手机、iOS完整业务、发行签名安装升级，亦不证明全应用100倍、整库减半或所有隐式不变量已证明。
