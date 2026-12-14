# Tauri 迁移隐式不变量审计

日期：2026-12-03（更新：2026-12-04）
范围：`prototypes/tauri` 的 TypeScript UI、Rust 命令/网络层、固定网页采集桥、Android/iOS 会话桥，以及与 Flutter 对照的公共数据模型。

这不是把测试通过误写成形式化证明。每条不变量都明确记录为：

- **证明/检查**：在纯函数、边界检查或并发状态机上可以由代码和测试直接验证；
- **反例**：构造一个输入、状态转换或运行环境即可证明不能保证；
- **外部验证缺口**：代码约束存在，但必须依赖真实校园服务、设备或平台才能确认。

## 1. 身份、会话与持久化

| ID | 不变量 | 证据或反例 | 状态 |
|---|---|---|---|
| I-01 | 账号数据不能由旧账号的异步响应写入当前账号 | 前端 `accountEpoch/accountScope/accountRequestGenerations` 在 dashboard、课表、成绩、卡务、学习同步的成功/失败路径统一检查；UI smoke 延迟账号甲 dashboard 后切到账号乙，旧响应未恢复甲 | 检查通过 |
| I-02 | 退出、换账号、演示模式切换会使在途会话/采集结果失效 | `SESSION_REVISION`、`sessionRequestEpoch`、`browser_data::cancel_all` 与前端资源 generation；UI smoke 验证退出后延迟学习响应不能复活任务 | 检查通过 |
| I-03 | 成功确认的新账号不能继承旧账号的 profile、课表、成绩、卡、学习报告 | 桌面/移动 `accept_captured_profile` 以新资料验证身份；密码认证/续期也比较返回资料；前端换号时缺少 data 不再回退旧账号整包。反例与 SMT 模型见 `tauri-account-cache-proof-20261204.md` | SMT 过滤模型已证明；Rust/UI 对应检查通过；真实资料可信性是假设 |
| I-04 | partial profile 可以补充字段，但显式 uid/sid 冲突不能合并 | `samePortalAccount` 与 `mergePortalUser` 的正向 uid/sid 规则；domain suite 覆盖互补字段、uid 冲突、sid 冲突 | 检查通过 |
| I-05 | 前端普通保存不能覆盖 Cookie、凭据、profile 或账户缓存保护字段 | Rust `merge_user_mutable_data` 只接受 preferences/events；`save_data` 在锁内合并并做 512 KiB 限制；Rust 测试尝试覆盖保护字段 | 检查通过 |
| I-06 | 清除会话必须保留应用级偏好和本机日程，但清除账户数据与远端窗口 | `durable_non_account_data`、`clear_local_session` 删除会话文件、清理 Cookie/窗口并只保留设备数据；Rust 测试覆盖 | 检查通过（Windows路径） |
| I-07 | 设备存储中不能出现明文 Cookie/密码回退 | Windows 使用 DPAPI；Android Keystore AES-GCM；iOS Keychain；Rust/mobile 静态结构测试检查响应和快照不暴露字段 | 检查通过（静态/单元）；真实设备未验证 |
| I-08 | Cookie 只能在声明的域、路径、协议、期限内使用 | `cookie_domain_allowed`、`cookie_applies_to_host`、`reject_untrusted_cookies`、移动原生校验和传输层 allowlist；Rust cookie/domain 测试覆盖攻击域名、路径、过期值 | 检查通过（夹具） |
| I-09 | 认证成功必须有有效校园认证 Cookie，不能只凭 profile 判断成功 | `authenticate_password`、`submit_second_auth_sms`、CAS capture 均检查 `is_auth_cookie` | 检查通过 |
| I-10 | 票据变化不能单独决定缓存归属；未变化也不能压过明确的资料冲突 | `state_after_capture` 的离线初始保留以票据比较决定；成功取得资料后，统一通过 `accept_captured_profile` 再判断身份，相同则恢复缓存/凭据，不同或资料缺失则过滤。已构造“相同票据、新 UID”反例并修复 | SMT 身份/过滤模型 + Rust 不变/轮换票据交叉回归；失败离线路径仍按旧票据保留 |

## 2. 网络、线路与 URL 安全

| ID | 不变量 | 证据或反例 | 状态 |
|---|---|---|---|
| I-11 | 公开门户 API 不应被错误地包进 WebVPN | `transport::request` 依据 URL/线路分流，公开 portal host 直接请求；`prepare_internal` 只处理内网目标；Rust routing tests 覆盖 | 检查通过（夹具） |
| I-12 | WebVPN 目标必须匹配固定加密前缀和目标系统，不能由调用方注入任意网关地址 | `browser_data::arguments` 对 grades/card/CG 检查固定 ciphertext 和 marker；Rust 测试用 evil URL 拒绝 | 检查通过 |
| I-13 | HTTP兼容服务不能使HTTPS认证域降级 | 新回归实际反例：旧`is_allowed_service_url`接受`http://pass.neu.edu.cn/`，与此前审计结论冲突。现Rust/Android/iOS服务入口和原生导航策略拒绝pass/personal/webvpn的HTTP；Rust覆盖大小写和末尾点，保留教务HTTP及精确ipgw:8800。严格release 46项通过；提交8a2ae99的Android云端IPC回归已通过 | 反例已找到并修复；Android原生构建/运行通过 |
| I-14 | URL 不得带 userinfo、任意端口或攻击者相似域名 | 导航层已有解析/回归；后续发现Rust请求层认证端口例外、换票仅检查host，见I-44的实际反例。认证窗口的独立范围另见I-49。修复统一请求/导航策略，严格Rust50项及Android smoke通过 | 反例已找到并修复；仅列明路径/测试范围 |
| I-15 | 公开 API 响应的部分失败不应抹除之前成功字段 | `portal::dashboard` 独立读取，`merge_dashboard_cache` 逐字段保留旧值并输出 `staleFields`；Rust partial-dashboard test 覆盖 | 检查通过 |
| I-16 | 缓存数据必须明确可能是旧数据 | Rust 返回 `staleFields`；UI 对 profile/news/todos/dataCards/apps/hotSearches 显示旧数据提示，课表请求失败且有缓存时保留课程并标注旧课表；新增 UI fixture 覆盖全字段 | 检查通过（模拟部分失败） |

## 3. 固定网页采集与业务浏览器

| ID | 不变量 | 证据或反例 | 状态 |
|---|---|---|---|
| I-17 | 远程业务页不能调用主窗口 IPC 采集命令 | Rust 采集入口要求 `trusted_local_main`，采集窗口 label 不能是 main；能力文件只授权 main；Windows native smoke 和 Android 36 原生业务 WebView 均验证远端无主窗口IPC；Android同时验证主页面不能直接调用私有原生脚本接口 | 检查通过（桌面/Android smoke） |
| I-18 | 采集脚本来源固定，调用方不能提交任意脚本/URL/token | bridge 使用 `include_str!` 固定脚本；参数键有白名单；业务 URL 和 WebVPN 前缀有校验；Rust browser_data tests 覆盖脚本注入字段 | 检查通过 |
| I-19 | 页面跳转、关闭或账号切换必须取消旧采集 | `Collection` token、AbortController、pagehide、per-label cancel、cancel_all、600秒超时；UI smoke覆盖换号/退出；Android原生WebView验证显式取消、同URL替换使延迟结果失效、关闭后拒绝采集 | 检查通过（所列模型/运行夹具；非所有交错证明） |
| I-20 | 采集结果必须限制报告大小、课程数、任务数和 warnings 数量 | Rust `validate_report`：8 MiB、1000 courses、20000 assignments、1000 warnings；单元测试覆盖超限 | 检查通过 |
| I-21 | 采集目标、平台与当前页面必须匹配 | `arguments` 和 `learning::accepts` 检查目标域及路径；MOOC/Chaoxing/grades/card/CG 分离；测试覆盖恶意域名 | 检查通过（夹具） |
| I-22 | 同平台的增量学习报告只替换成功课程，失败或未刷新课程要保留旧结果 | `mergeLearningReport`、Rust learning merge、domain tests 覆盖空课程、重复任务、失败批次 | 检查通过（夹具） |
| I-23 | CG 完成状态必须同时满足题目数和每题测试状态，不能以单个“完全正确”文本误判 | `cgProblemStatus`、`cgAssignmentProgress` 明确 expectedCount/loaded/needsWork；domain tests 覆盖部分正确、缺题、评测中 | 检查通过 |
| I-24 | 卡务金额、月份、流水页数和重复页必须安全解析 | `card.ts` 与 Rust card bridge 校验金额、YYYY-MM、最多十页和重复页；domain tests 覆盖 mask/非法金额/闰月/重复页 | 检查通过（夹具） |
| I-25 | Flutter浏览器的后退/前进/刷新/UA/复制/外部打开/权限/新窗口等迁移后仍可用 | Windows隔离smoke验证工具栏后退/前进/刷新/复制/关闭；Android 36验证原生返回、系统Back、固定成绩采集、UA双向切换的实际导航请求头/Cookie保留以及复制后的真实粘贴；移动原生工具菜单已实现。系统外部浏览器分派、权限、新窗口、HTTP/HTTPS过渡和iOS业务运行仍未逐项验证 | 部分验证（桌面/Android所列操作） |
| I-38 | 移动原生业务页返回应用后，固定采集器仍能访问刚认证的文档 | 旧实现反例：`service-native`不属于Tauri窗口注册表，统一采集入口直接报关闭；原生返回控件还会丢失WebView。现按平台获取业务URL、仅内部调用原生执行固定脚本；Android/iOS保留返回后的文档。Android 36实际点击返回、Rust固定成绩脚本、异步回调完整通过 | 反例已找到并修复；Android夹具验证；iOS运行未验证 |
| I-39 | 替换/关闭原生服务页后，旧页面不能继续产生可接受报告，并应释放WebView资源 | Android显式销毁旧WebView、清理引用；原生回调检查对象身份；Rust每label取消/页面token检查。Android smoke在同URL替换时拒绝旧延迟报告，CDP确认旧目标关闭；系统Back先处理文档历史，再隐藏保留末页以便同步 | Android运行夹具检查；不等于所有平台生命周期形式化证明 |

| I-40 | Android Rust HTTPS请求不能依赖未初始化的Java证书校验器，也不能绕过系统证书验证 | 运行反例：reqwest 0.13的默认rustls校验器缺少JVM初始化，`portal_hot_search`使tokio worker panic且IPC不返回。现native插件`load`先调用JNI初始化，Gradle从Cargo.lock选择配套Java组件，发行缩减保留JNI类。严格Android debug构建通过；同一APK公开门户HTTPS请求约1.66秒返回数组，native fixture smoke再次通过 | 反例已找到并修复；Android 36运行证据；发行安装运行仍待验证 |

| I-41 | iOS会话桥的C入口必须进入最终Rust/Xcode链接产物 | macOS CI实际反例：旧桥文件只在gen/apple目录，链接报`_init_plugin_session_cookies`缺失。移入独立Swift静态包，通过Cargo依赖的Tauri Swift API构建链接；提交5af371a的CI 47255313943中iOS `BUILD SUCCEEDED` | 反例已修复；iOS simulator完整构建通过；运行另验 |

| I-42 | Android系统网络策略应支持导航allowlist中的旧HTTP服务，同时认证域禁止明文 | 原安装APK的仪器测试在`jwxt.neu.edu.cn`处失败；新Manifest在debug/release共用按域策略，16个旧host/7个禁止host/3个本地host的实际系统查询通过，完整native+HTTPS脚本exit0。release合并Manifest引用同一配置 | 反例已修复；Android36 debug运行通过；release安装运行未验 |

| I-43 | 移动退出必须清除网页已设置但尚未采集到Rust快照的Cookie | Android36实际反例：慕课夹具设置合成Cookie、不采集，原APK退出后重开仍读到（red exit1）。修复先停止原生页面，再清空应用Cookie存储；同一夹具及完整移动回归green exit0，严格Windows46项通过。Android登录页dismiss停止/销毁，iOS删除default WK store全部Cookie | 反例已找到并修复；Android夹具通过；iOS退出运行未验 |

| I-44 | Rust请求、浏览器导航与WebVPN换票必须共同拒绝认证降级、userinfo和任意端口，不能误拒目录HTTP | 三个实际失败断言：旧请求层拒绝`http://jwxt.neu.edu.cn/`，允许`https://pass.neu.edu.cn:4443/`，旧换票host条件允许`http://pass.neu.edu.cn/tpass/login`。请求层现复用导航白名单，换票同时检查完整URL策略，编码前检查原始目标且已编码URL幂等。严格Windows50项及Android完整smoke通过，详见`tauri-transport-policy-20261204.md` | 反例已找到并修复；无真实校园换票或形式化HTTP栈证明 |

| I-45 | 浏览器应采用用户选择的线路，切回直连不应继续访问旧网关URL | 旧desktop/mobile open_service只使用传入URL，线路设置未进入打开流程。现共用prepare_service_destination及CFB解包/路由，SESSION_OPERATIONS串行并校验revision；新票据在打开前恢复。Android夹具实际验证WebVPN目的URL和直连还原及query/fragment；纯函数覆盖auto门户例外、标准旧IP端口、非校园平台不包网关、非法编码拒绝 | 原缺口已实现；Android运行/纯函数回归通过；真实换票、设备网络变化和iOS业务未验 |

## 补充：移动浏览器状态与平台配置

| ID | 不变量 | 证据或反例 | 状态 |
| --- | --- | --- | --- |
| I-46 | 切换桌面/手机UA应同时改变页面报告和后续导航请求头；恢复手机模式应使用设备原始UA，并保留认证Cookie | Android36实际点击原生菜单，验证navigator.userAgent和截获的顶层请求User-Agent均变更为桌面UA，再恢复为原始Android16/WebView133 UA；合成Cookie双向切换后保留。iOS桌面customUserAgent/手机nil的实现在20b9c2c的macOS CI已完成类型检查及链接，菜单业务操作仍待验证 | Android列明夹具通过；不是所有站点或所有平台的形式证明 |
| I-47 | 原生浏览器的触摸控件尺寸不能把dp误当物理像素 | 旧Android工具栏52px在420dpi对应19.81dp，低于48dp；现按屏幕density换算。Android36 UI层级实际量得126px，420dpi对应48dp；原生菜单复制后通过WebView粘贴读到当前完整URL | 尺寸反例已修复；单设备密度的实际运行回归；其它密度/大字仍需扩展 |
| I-48 | iOS生成工程后不能丢失原版WebView HTTP策略和系统权限用途说明 | Flutter Info.plist有WebContent HTTP例外及camera/mic/location说明，迁移工程此前未接该overlay。新增持久化ios/Info.plist并通过bundle.iOS.infoPlist合并，安装脚本对最终app/Info.plist逐项检查并记录ios-web-policy.json | 提交20b9c2c的macOS CI实际验证最终app/Info.plist字段合并并完成安装/启动；权限授权和校园HTTP业务运行尚未验证 |

| I-49 | 认证窗口必须比普通服务窗口更窄：仅校园HTTPS标准端口，不允许学习平台或校园HTTP跳转 | Rust实际失败输入https://pass.neu.edu.cn:4443/tpass/login（测试exit101）；Android原生CAS夹具实际跳到https://www.icourse163.org/login-scope-fixture（exit1）。修复Rust认证URL限制443、Android将学习平台Cookie读取与校园认证导航分开、iOS按WebView身份选独立认证/服务策略并拒绝过期视图。新Android完整smoke确认外部平台/校园HTTP/非标准TLS端口保持原登录页且不产生目标请求；Windows52项严格回归 | 两个运行反例及修复；Android列明夹具通过；新iOS导航业务未验，非全URL/平台形式证明 |

## 4. 领域模型与 UI 状态

| ID | 不变量 | 证据或反例 | 状态 |
|---|---|---|---|
| I-26 | 课表周日为周边界，节次端点包含，考试周/节假日规则稳定 | `semester.ts`/`schedule.ts` 纯函数测试覆盖 Sunday anchor、端点、考试周、节假日和 leap day | 检查通过 |
| I-27 | 合并相邻课程不能改变输入，只有同日/同课程属性且允许间隔时才合并 | `mergeConsecutive` 复制排序并保留原数组；domain tests 覆盖无序、属性差异、间隔和跨日 | 检查通过 |
| I-28 | 成绩为零与未出分必须区分；GPA 不计未评分学分 | `gradeStatistics`/`gradeScoreText` 与 domain tests 覆盖 0、五级制、null、failed term | 检查通过 |
| I-29 | 服务目录合并按规范化名称，非空字段优先，显式访问量 0 不能被旧值覆盖 | `mergeDirectoryCatalog` 与 domain test 覆盖大小写/空字段/appId/mobileUrl/zero visits | 检查通过 |
| I-30 | 索引搜索必须与有序全扫描结果完全等价 | 10000 条合成服务、长短查询、中文/跨字段/分类/空结果的数组顺序等价测试；当前 domain suite 通过 | 检查通过（测试输入集） |
| I-31 | 虚拟服务列表必须保持顺序、aria position、焦点可达、滚动/尺寸变化后不丢项 | `renderServiceWindow` 的 row/column/spacer/cache 逻辑；UI perf smoke 验证方向键、跨窗口 Tab、Shift+Tab、End、滚动保焦点和移动端布局 | 检查通过（测试视口/固定高度） |
| I-32 | 搜索输入 IME composition 期间不能提交半成品，搜索不能替换输入 DOM | composition 事件处理、DOM 节点保留和 UI smoke 的 composition/focus/selection 检查 | 检查通过 |
| I-33 | 演示数据不能伪装成真实账号数据，退出演示后不能污染 live state | demo snapshot 每次复制、卡/学习不伪造 live 数据、UI smoke 检查演示标识与目录隔离 | 检查通过（夹具） |
| I-34 | 主题、动态 accent、大字、减少动态和窄屏布局不能破坏主要操作 | UI smoke 覆盖 system theme、rose、iOS interface、reduced motion、large text、Android mock accent、390/700px 无溢出 | 检查通过（浏览器/mock native） |
| I-35 | 合成 Cookie/session 恢复 smoke 不能把测试凭据发往校园网络 | Debug-only `NEU_TAURI_OFFLINE_SMOKE=1` 在会话刷新、门户 profile 请求和统一 transport 入口拒绝网络；synthetic DPAPI 两进程 smoke 使用隔离 identifier/data dir、模拟 WebView 校园响应，验证进程重启后 Cookie metadata 恢复；release 构建该环境开关恒 false | 检查通过（代码路径 + 隔离 fixture） |
| I-37 | Cookie 值轮换不应丢弃已确认同一账号的缓存；明确的新身份不能继承旧缓存/凭据 | 桌面和移动共用 `LocalStateView`、捕获转换与 `accept_captured_profile`；UID 优先、双空 UID 才回退非空 xgh。密码认证以返回资料而非提交账号判断。SMT 12 个命题的否定均 UNSAT、2 个旧行为反例 SAT，详情见独立证明记录 | SMT 抽象模型已证明；Rust release 45 项与 UI 回归；真实移动设备/校园 SSO 未验证 |
| I-36 | 并行 dashboard/card-detail 请求中，同一 Cookie 的 Set-Cookie 更新或删除必须按实际处理顺序取最新值，陈旧快照不能覆盖或复活 Cookie | `StoredState.cookie_response_revisions` 只存于运行时且 `serde(skip)`；门户和 WebVPN响应每次 Set-Cookie 更新/过期删除都取得全进程原子序号。fork 合并只接受比 target 更新的序号，删除通过无 cookie 的版本 tombstone 保存；Rust 测试覆盖并发快照按相反顺序回收及刷新/删除冲突，实际响应 Cookie helper 也验证更新/删除打戳 | SMT单key模型11个命题UNSAT，删除tombstone和u64耗尽两个反例SAT，详见`tauri-cookie-merge-proof-20261204.md`。归纳结论只在全局版本未耗尽且同revision对应同payload等前提下成立；实际u64达到最大值后release可回绕0，此边界未修复。Rust回归覆盖响应顺序反转、刷新/删除，但不涵盖服务器行为 |

## 补充：课表日期与首页周数据

| ID | 不变量 | 证据或反例 | 状态 |
| --- | --- | --- | --- |
| I-50 | 本机日程不应要求校园会话或已存在日程；删除最后一条后仍应可新增 | 旧UI在未登录且events为空时提前返回，新增实际UI断言失败（schedule-planner-red.err，0个表单而非1个，exit1）。现保留提示、日历和表单；匿名首次新增、reload恢复、删除最后一条后表单保留的完整UI回归通过 | 运行反例已修复；Chrome/localStorage范围，不是原生设备持久化证明 |
| I-51 | 日期、周标题和所请求的周必须一致，旧周迟到响应不能覆盖新周 | 旧新增函数只改变selectedDate而不改weekNumber的源码反例；现共用selectScheduleDate，真实日期校验、跨周时撤销旧generation并恢复对应缓存或清空。UI选择2027-01-05请求2027-01-03一次；跨周新增选中第20周；延迟2027-01-31响应后切2027-02-07，迟到结果未替换新周课程 | 所列IPC夹具与UI检查通过；不是所有日期/并发交错的形式证明 |
| I-52 | 首页“今日行程”不应受课表页正在浏览的未来日期影响，并应保留该页浏览位置 | 实际失败：浏览2027-02-08再回首页，请求2027-02-07而非当时当前周2026-11-29（home-selected-week-red.err，exit1）。现todayWeek与week使用独立资源/generation：首页按当前日期请求/显示，课表保留所选日期；缓存恢复和换号清理同时处理两者。UI回归检查今日课程以及返回课表后仍选中未来日期 | 运行反例已修复；Chrome/mock IPC范围，不证明跨午夜长期空闲或真实门户业务 |

证据：`tauri-schedule-evidence-20261204.json`。本机build、LSP三个变更文件0错误、domain28项及完整UI通过。认证修复提交bdda624的CI47267441410四组均成功，含严格Rust52项和实际Swift编译链接/安装启动；该已完成CI不包含上述课表改动。

## 补充：HTTP连接池及超时边界

| ID | 不变量 | 证据或反例 | 状态 |
| --- | --- | --- | --- |
| I-53 | 跨业务调用的连接复用不能固定首次用户的UA/Cookie或自动持久化Set-Cookie | 旧每调用新建Client的源码阻止跨调用复用；新OnceLock只保存成功Client，请求身份仍逐请求构造。修正Windows fixture socket nonblocking继承问题后，同一HTTP/1.1服务对照：新建Client两请求2连接，共享池两请求1连接；两模式均验证两组UA/Cookie各自正确，服务Set-Cookie不自动回送；严格Rust54项通过 | 本机真实TCP对照通过；不证明所有TLS/校园服务语义或全应用100× |
| I-54 | transport单次request应在30秒绝对截止时取消，而不能在每个重定向前重置预算 | 修复前反例：三个11秒跳转可在33秒完成，且内网探测/换票不计时。现public `request` 在进入完整内部future前设置单调绝对deadline，包装内部线路探测/换票、重定向、fallback及响应体读取；超过预算由Tokio timeout取消整个future。release新回归让pending future在20ms deadline被取消，Rust54项通过 | 源码控制流已修；仅测试截止包装/取消语义，未运行33秒真实延迟HTTP服务器；portal复合多请求事务及外部显式prepare_internal调用不共享统一预算 |

课表提交42b9d00的CI47269106991四job已全部成功，新课表UI回归包含在Windows job中；iOS只证明编译/metadata/安装启动。该CI不包含后续HTTP池实现；连接池及本机考试身份提交1704e8f的CI47273342392四组成功；绝对请求截止提交25fea92的CI47274771465四组成功。当前本机Rust release `RUSTFLAGS=-D warnings` 54项通过，含单次请求绝对截止取消回归。

## 补充：可编辑日程身份

| ID | 不变量 | 证据或反例 | 状态 |
| --- | --- | --- | --- |
| I-55 | 可编辑本机事项必须保留自己的ID，不能因同名相邻时间或与门户考试相同而合并失去删除入口 | 新domain断言实际失败（planner-identity-red.log，exit1）：agenda输出没有本机ID；原UI仅custom有删除且按标题/起止时间反查。现CourseOccurrence携带plannerEventId，本机事项不参与相邻课程合并，删除仅查确切ID；本机exam支持创建/删除。新29项domain、完整UI验证相邻同名考试分别持久化、reload后依次删除，门户考试无本机ID。官方日程URL与Flutter一致并经mock open_service契约断言 | 反例已修复；Chrome/模型夹具，原生持久化和官方认证业务仍未验证 |
| I-56 | 日程创建表单、日视图和节次周视图必须在支持的桌面/窄屏断点内不发生页面横向溢出 | 新考试类型曾使1024px表单溢出（planner-layout.log首次运行），已增中等宽度三列。现完整Chrome重测1280/1024/850/700/390px，页面/表单均适配；新节次视图scroller包含其最小宽度网格而不撑破页面 | 五视口通过；未外推所有系统缩放、字体或真机 |
| I-57 | 课表节次视图必须按周一至周日顺序展示，并将课程时间映射到教务成对节次，当前时间只在教学日内标示 | Flutter `_Grid` 依据周期数组形成5行配对大节及当前线；新Tauri视图复用同一周期边界，将当前日期行渲染为可选单元。mock课程08:00—09:00映射首组、10:30—12:10跨第三/第四节，UI验证星期顺序1..7、5组、当前时间线在510..1250分钟才显示；五视口布局检查全部通过 | 本地build/Chrome mock通过；节次视图提交873a75c的CI47280744316四组成功，未验证门户真实事件、单双周、假期、考试周或所有跨节边界 |

| I-58 | 同名同起始时间的课程必须打开所选事项，并允许键盘操作且保留焦点 | 原详情按名称/起始时间find，A101/B202同名同时间课程会命中第一条。现渲染与选择共用同日稳定排序下标；日视图改原生button避免嵌套交互，选择后恢复焦点；完整UI验证两个视图的B202详情及Enter选择A101、Space选择B202。节次事件显式分栏并限定列宽，五视口检查同时间课程无重叠且不超出当天列 | Chrome/mock IPC回归通过；不是全状态交错形式证明 |
| I-59 | 服务页的学习任务和校园卡入口不能因保留搜索词而消失 | resume-ui-before.log实际断言失败：搜索教务后进入服务页，快捷入口0个而非2个；去掉入口渲染对query的依赖，完整UI验证带查询词时两入口可到达对应页 | 运行反例已修复；Chrome范围 |

| I-60 | iOS进程存活不能替代主界面已渲染 | 提交7bd0561的CI47333290573四组success，但下载的ios-startup.png内容区全白；同一旧检查也曾产出873a75c的正常首页截图。新增无依赖PNG检查器对实际白屏返回exit1、正常截图exit0（内容对比像素5.7%）。测试专用环境开关记录固定DOM就绪布尔值，启动脚本等待就绪并检查非空白帧，保留诊断和WebKit日志 | 实际反例确认旧8秒进程检查不充分；修正simctl参数后d52ed3b的CI47338602950四组success，iOS第5次探测DOM ready、内容对比像素5.707%、稳定PID84秒且截图人工核对正常首页；不等同完整业务验证 |

| I-61 | 成绩同步部分学期失败不能删除这些学期已有成绩，网页同步应使先前HTTP结果失效 | 原UI直接替换semesters且未显示failedTerms，Rust也整包覆盖gradeCache；已统一代次及失败学期合并，网页固定解析结果在当前session revision下保存；Rust/UI新增零分、五级制、失败保留和网页优先回归 | 实现与回归用例已补，待CI执行 |
| I-62 | 校园卡部分成功应保留警告与已有月份，失败后仍可切月；选择账期不自动采集 | 已补首读前和错误状态月导航、交易手续费/终端/余额、零补助与明确空月份；UI新增失败保留、手动同步和390px布局回归 | 实现与回归用例已补，待CI执行 |

| I-63 | 学习待完成应包含过期未完成事项，换平台不丢筛选，页签滚动位置独立保留 | 对照Flutter未完成条件为!completed；补齐pending筛选、保留学习搜索/状态，课程按key一次分组；render保留当前滚动，go保存各页位置并同页回顶。新增UI回归待CI | 待云端验证 |

| I-64 | 更换账号必须清空旧学习搜索与状态条件 | CI47361275658暴露completed状态保留后未完成任务被隐藏；账号隔离补齐清空query及重置pending，新增先输入私有查询再换号的UI断言；同账号换平台仍保留条件 | 待CI |
| I-65 | 原生服务的新窗口链接不得绕过导航范围，主文档错误须可见且可重试 | Android临时WebView拦截全部网络并禁止JS，合法手势链接转到原视图，iOS校验完整request后加载；新增Android真实点击/拒绝外域零请求/HTTP503及原生重试夹具。Android36 UIA清理137只在写出本次完整新XML时接受 | 待CI；iOS运行交互仍缺 |

## 5. 已发现的明确反例/不可声称项

1. **整体 100 倍性能没有成立。** 最新 12,062 项 Chromium 真 DOM 基准（1280×900）挂载 787.609 ms、54 项挂载、热搜 dispatch 中位数 0.4 ms、dispatch-to-two-RAF 中位数 27.2 ms/p95 36.7 ms；纯搜索 no-match 短查询索引约 0.9 μs 对完整扫描约 20.96 ms，但这是领域微基准，不能推出全应用 100 倍。与上一回合类似负载数据有波动，不构成稳定的 100× 证明。
2. **代码库减少一半没有成立。** 按`tools/measure-source.py`声明扩展名统计全部受控源码物理行（空行、注释、测试和原生生成源码均计入），共同祖先`6906ee15`为20,095行；当前课表/首页、HTTP池、绝对请求截止、本机考试身份、节次周视图、交互与iOS启动就绪回归工作树35,474行，Flutter `lib`为14,415行，Tauri含原生/工具13,946行。此前移动阶段34,786行；期间增加iOS/认证/证明/课表/连接池/截止时间/视图回归并删除622行重复脚本，当前净增加688行。该结果补齐`.kts`/`.gradle`/`.java`等源码扩展名，基线和当前均重算，替代之前漏计扩展名的草稿。完整逐文件哈希见`tauri-source-metrics-20261204.json`。保留Flutter原客户端时，仅`lib`就超过基线一半，不能删测试、压行或排除新增代码来宣布整库减半。
3. **真实登录、校园网络、真实Cookie、手机和iOS构建/运行不能由当前夹具证明。** 已建立Android 36隔离模拟器并通过原生WebView采集smoke；使用截获响应、无校园账号，只证明该模拟器上的桥接和生命周期行为。提交5af371a的iOS simulator完整编译/链接通过；提交97b3699的fresh simulator安装、启动、8秒进程存活和主界面截图已通过，仍不证明真实校园业务；不能据此声称移动SSO持久化始终有效。
4. **浏览器迁移仍不完整。** Windows隔离桌面smoke已验证导航/刷新/复制/关闭和remote IPC隔离；Android 36原生WebView验证返回后同步、系统返回键、同URL替换与关闭隔离。UA、权限、新窗口、系统外部浏览器、HTTP/HTTPS组合、真实手机/校园认证以及iOS运行仍未完整验证。Android构建的Gradle任务另发现硬编码旧项目CLI绝对路径，现改为当前仓库的Node依赖；构建通过不能代替上述运行验证。
5. **远端服务协议本身可能变化。** 固定字段、URL、页面结构的单元测试只证明当前夹具下的适配器行为，不能证明学校服务器未来返回值不变。

6. **身份/缓存保留的具体反例已修复，但证明有边界。** 相同票据配合不同 UID、提交账号相同但返回身份不同、前端换号响应省略 data、二次认证时未应用已退出状态，均有反例与回归；`tauri-account-cache-proof-20261204.md` 记录 12 个 SMT 命题和 2 个 SAT 反例。模型依赖门户身份可信、公开缓存确实公开等假设，不证明服务端身份、外部 WebView Cookie 归属或 Rust 编译语义。

## 6. 当前可复现门禁

```text
cd E:/NEUPortal/prototypes/tauri
npm run build
node tools/test-domain.mjs
NEU_PREVIEW_URL=http://127.0.0.1:1422 node tools/smoke-ui.cjs
NEU_PREVIEW_URL=http://127.0.0.1:1422 node tools/perf-ui.cjs

cd E:/NEUPortal
cargo test --release --features tauri/custom-protocol --manifest-path prototypes/tauri/src-tauri/Cargo.toml
```

最近复测：前端 build 通过；domain 28/28；Rust release 45/45 且 `RUSTFLAGS=-D warnings` 通过；UI smoke 覆盖目录索引、全部返回数据卡、缺 data 的换号、二次认证清理/短信完成与缓存失败提示；12 个账号缓存 SMT 命题的否定为 UNSAT、2 个旧行为反例为 SAT。最新 12,062 项真 DOM perf 指标见第 5 节；Windows 隔离 debug EXE SHA-256 `E483BEA316FFD9E2F1F35AAFFA4F830465702A4423D30B274159CCBFCDC573DB`，该版本原生 smoke 和 synthetic DPAPI 两进程恢复 smoke 均通过，`offlineNetworkBlocked: true`；正常用户会话哈希前后相同。Android移动采集本轮证据与当前APK哈希单独记录在`tauri-mobile-webview-20261204.md`；已具备Android 36模拟器原生WebView运行证据，iOS语法解析不等于编译或运行。所有门禁仅证明所列范围，整体100×、半库缩减、真实账号与平台全迁移仍未证明。

## 7. 结论

在目前盘点的代码边界内，I-01--I-24、I-26--I-37 有代码检查和回归证据；I-25部分验证，I-38/I-39/I-40有Android运行夹具或公开HTTPS请求的反例/修复证据，远端校园协议、真实手机、完整迁移和其它未盘点边界仍有证据缺口。I-36 是对单key Cookie fork 状态合并在无溢出等前提下的SMT归纳模型，u64耗尽是已知反例；I-03/I-10/I-37 的身份/键过滤抽象模型有 SMT 证明，Rust/UI 对应关系由回归与审阅检查，未机械证明。二者都不证明网络端真实 Cookie/SSO 语义；此清单不是完备的形式化不变量全集。第 5 节列出的反例真实存在，当前不能调用目标完成门禁，也不能把本文件本身当成“所有隐式不变量已形式化证明”。
