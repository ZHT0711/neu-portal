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
| I-13 | HTTP 只允许历史明确列出的校园服务，HTTPS 认证域不能降级 | `authorized`、`is_allowed_service_url`、原生桥 allowlist；CAS 和 portal 使用 HTTPS；Rust allowlist tests 覆盖 | 检查通过（allowlist范围） |
| I-14 | URL 不得带 userinfo、任意端口或攻击者相似域名 | Rust、Android、iOS 三处解析后检查 host/user/password/port；测试覆盖 `neu.edu.cn.attacker.invalid` | 检查通过 |
| I-15 | 公开 API 响应的部分失败不应抹除之前成功字段 | `portal::dashboard` 独立读取，`merge_dashboard_cache` 逐字段保留旧值并输出 `staleFields`；Rust partial-dashboard test 覆盖 | 检查通过 |
| I-16 | 缓存数据必须明确可能是旧数据 | Rust 返回 `staleFields`；UI 对 profile/news/todos/dataCards/apps/hotSearches 显示旧数据提示，课表请求失败且有缓存时保留课程并标注旧课表；新增 UI fixture 覆盖全字段 | 检查通过（模拟部分失败） |

## 3. 固定网页采集与业务浏览器

| ID | 不变量 | 证据或反例 | 状态 |
|---|---|---|---|
| I-17 | 远程业务页不能调用主窗口 IPC 采集命令 | Rust 采集入口要求 `trusted_local_main`，采集窗口 label 不能是 main；能力文件只授权 main；native smoke 验证未授权页面调用被拒 | 检查通过（桌面 smoke） |
| I-18 | 采集脚本来源固定，调用方不能提交任意脚本/URL/token | bridge 使用 `include_str!` 固定脚本；参数键有白名单；业务 URL 和 WebVPN 前缀有校验；Rust browser_data tests 覆盖脚本注入字段 | 检查通过 |
| I-19 | 页面跳转、关闭或账号切换必须取消旧采集 | `Collection` token、AbortController、pagehide、per-label cancel、cancel_all、600 秒总超时；UI smoke 覆盖账号切换/退出时延迟结果 | 检查通过（模型/模拟） |
| I-20 | 采集结果必须限制报告大小、课程数、任务数和 warnings 数量 | Rust `validate_report`：8 MiB、1000 courses、20000 assignments、1000 warnings；单元测试覆盖超限 | 检查通过 |
| I-21 | 采集目标、平台与当前页面必须匹配 | `arguments` 和 `learning::accepts` 检查目标域及路径；MOOC/Chaoxing/grades/card/CG 分离；测试覆盖恶意域名 | 检查通过（夹具） |
| I-22 | 同平台的增量学习报告只替换成功课程，失败或未刷新课程要保留旧结果 | `mergeLearningReport`、Rust learning merge、domain tests 覆盖空课程、重复任务、失败批次 | 检查通过（夹具） |
| I-23 | CG 完成状态必须同时满足题目数和每题测试状态，不能以单个“完全正确”文本误判 | `cgProblemStatus`、`cgAssignmentProgress` 明确 expectedCount/loaded/needsWork；domain tests 覆盖部分正确、缺题、评测中 | 检查通过 |
| I-24 | 卡务金额、月份、流水页数和重复页必须安全解析 | `card.ts` 与 Rust card bridge 校验金额、YYYY-MM、最多十页和重复页；domain tests 覆盖 mask/非法金额/闰月/重复页 | 检查通过（夹具） |
| I-25 | Flutter 浏览器的后退/前进/刷新/桌面 UA/复制/外部打开/权限/新窗口等在迁移后仍可用 | Windows 隔离原生 smoke 对桌面工具栏后退、前进、刷新、复制（clipboard mock）、关闭做真实 WebView 操作，并验证远端页面 IPC 拒绝；系统浏览器启动路径及 allowlist parser 有代码/单元测试，但未实测系统默认浏览器启动；桌面 UA、权限、新窗口、HTTP/HTTPS 过渡和 Android/iOS 运行时行为仍未逐项验证 | 部分验证（桌面 smoke） |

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
| I-36 | 并行 dashboard/card-detail 请求中，同一 Cookie 的 Set-Cookie 更新或删除必须按实际处理顺序取最新值，陈旧快照不能覆盖或复活 Cookie | `StoredState.cookie_response_revisions` 只存于运行时且 `serde(skip)`；门户和 WebVPN响应每次 Set-Cookie 更新/过期删除都取得全进程原子序号。fork 合并只接受比 target 更新的序号，删除通过无 cookie 的版本 tombstone 保存；Rust 测试覆盖并发快照按相反顺序回收及刷新/删除冲突，实际响应 Cookie helper 也验证更新/删除打戳 | 归纳不变量：对每个 key，merge 后状态等于已合并分支中最大 revision 对应的 cookie 或删除；45 项 Rust 单测覆盖，但不涵盖服务器行为 |

## 5. 已发现的明确反例/不可声称项

1. **整体 100 倍性能没有成立。** 最新 12,062 项 Chromium 真 DOM 基准（1280×900）挂载 787.609 ms、54 项挂载、热搜 dispatch 中位数 0.4 ms、dispatch-to-two-RAF 中位数 27.2 ms/p95 36.7 ms；纯搜索 no-match 短查询索引约 0.9 μs 对完整扫描约 20.96 ms，但这是领域微基准，不能推出全应用 100 倍。与上一回合类似负载数据有波动，不构成稳定的 100× 证明。
2. **代码库减少一半没有成立。** 当前 Flutter `lib` 约 13,600 行；Tauri `src + Rust src` 约 9,191 行，加入 assets/tools/tests 后更多。不能删除 Flutter 原客户端（迁移依据要求保留），也不能把删除测试/桥接脚本称为不破坏功能。
3. **真实登录、校园网络、真实 Cookie、Android 设备和 iOS 构建/运行不能由当前夹具证明。** 当前环境没有 Android 设备/模拟器，iOS 不能在本机编译；因此“移动端 SSO 持久化始终有效”存在外部验证缺口。
4. **浏览器迁移仍不完整。** Windows 隔离桌面原生 smoke 已实测服务工具栏后退/前进/刷新/复制/关闭，并验证 remote IPC 拒绝；系统浏览器打开已实现自定义原生动作及 allowlist parser，但没有实测系统默认浏览器启动。桌面 UA、权限、新窗口、HTTP 兼容与 HTTPS 认证保护组合，以及 Android/iOS 真实设备浏览器控件仍未验证。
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

最近复测：前端 build 通过；domain 28/28；Rust release 45/45 且 `RUSTFLAGS=-D warnings` 通过；UI smoke 覆盖目录索引、全部返回数据卡、缺 data 的换号、二次认证清理/短信完成与缓存失败提示；12 个账号缓存 SMT 命题的否定为 UNSAT、2 个旧行为反例为 SAT。最新 12,062 项真 DOM perf 指标见第 5 节；Windows 隔离 debug EXE SHA-256 `E483BEA316FFD9E2F1F35AAFFA4F830465702A4423D30B274159CCBFCDC573DB`，该版本原生 smoke 和 synthetic DPAPI 两进程恢复 smoke 均通过，`offlineNetworkBlocked: true`；正常用户会话哈希前后相同。Android arm64 debug APK 已覆盖本次统一身份/缓存及二次认证 UI 修复，395,716,938 bytes，SHA-256 `546DE709FE1BB913EB60ADD0D691F49657F23718A5E008E60FB676DB58B848A8`；无设备/模拟器，iOS 无构建/运行证据。所有门禁仅证明所列范围，整体 100×、半库缩减、真实账号与平台全迁移仍未证明。

## 7. 结论

在目前盘点的代码边界内，I-01--I-24、I-26--I-37 有代码检查和回归证据；I-25 部分验证，远端校园协议、真实设备、完整迁移和其它未盘点边界仍有证据缺口。I-36 是对有界 Cookie fork 状态合并的归纳不变量；I-03/I-10/I-37 的身份/键过滤抽象模型有 SMT 证明，Rust/UI 对应关系由回归与审阅检查，未机械证明。二者都不证明网络端真实 Cookie/SSO 语义；此清单不是完备的形式化不变量全集。第 5 节列出的反例真实存在，当前不能调用目标完成门禁，也不能把本文件本身当成“所有隐式不变量已形式化证明”。
