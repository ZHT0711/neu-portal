# Tauri 功能迁移验收清单

目标：用 Tauri 实现当前 Flutter 已完成的所有功能，并独立设计 UI。对应当前 Goal `463144c0-5ae7-4e94-896a-d522b558e5c2`，还须同时满足全应用 100×、代码库减半和不变量证明/反例目标。此文件列明完整范围；原型已有内容或演示检查不能代替真实功能实现。

主工程：`prototypes/tauri`。Flutter `lib/`、`assets/bridges/`、现有测试为行为依据。保留原 Flutter 客户端及无关工作区文件。历史 Windows 原型副本 `E:/NEUPortal-tauri` 不再双向编辑。

| 功能 | 验收要求 | 状态 |
| --- | --- | --- |
| 认证 | CAS RSA 密码、记住账号/保持登录、验证码/短信二次认证、官方网页认证/扫码；合并续期，退出取消异步结果 | 统一桌面/移动资料身份验证；Rust覆盖票据不变/轮换 × 相同/不同/缺UID；UI mock 验证二次认证期间清理旧身份、展开挑战、短信请求/完成。真实校园登录、扫码和续期仍待验证；新增认证导航反例已修复（桌面非标准TLS端口、Android登录页跳到学习平台），本机52项严格Rust及Android原生范围夹具通过 |
| 会话 | 加密 Cookie/凭据，完整元数据，启动先恢复后台验活，网络故障保留，账号隔离，退出清除 | 隔离 Windows synthetic DPAPI 两进程恢复与清理 smoke 通过，debug offline gate 阻断测试网络；Android36新增反例/修复回归确认退出清除尚未采集到Rust快照的网页Cookie；iOS退出业务与真实校园Cookie/续期待验证 |
| 网络线路 | 自动/直连/WebVPN；公开门户直连，内网探测与票据交换，网关URL编码/还原/回退 | Rust请求层/导航策略已统一，换票协议/端口/userinfo反例已修复。桌面/移动open_service现共用线路准备，支持显式WebVPN/直连解包、登录态自动探测与新票据恢复；Android夹具验证实际网关URL和直连还原，纯函数覆盖auto门户例外及query/fragment。真实校园换票、所有自动探测/线路变化与发行运行待验证 |
| 首页 | 真实资料、数据卡、下一项日程、今日课程、常用应用、办事动态、资讯、刷新与部分失败保留 | UI mock 覆盖全部返回数据卡（5项）、各缓存字段旧数据提示与失败周课表保留；真实门户运行与全部首页数据操作待验证 |
| 课表 | 任意周真实事件、规范节次、周次/考试周/节假日、当前时间、日期跳转、本机日程增删持久化、官方日程同步入口 | 已补日期跳转、匿名首条日程/删最后一条、跨周新增与重启恢复；UI夹具验证所选周仅一次请求、清除不相关旧周数据、拒绝迟到结果。首页本周资源与课表选中周分开，返回首页请求真实当前周并保留课表浏览位置。build、28项domain与完整UI通过，详见tauri-schedule-evidence-20261204.json。现另补本机考试类型、独立ID删除及官方日程入口的mock原生打开契约，domain29项/完整UI通过；规范节次网格/当前时间标记、官方认证业务及真实校园课表运行仍待完成 |
| 服务 | 远端应用+本地专题合并、图标分类访问量、热搜/实时搜索、平台智搜、保留搜索滚动 | 原型基础待扩展 |
| 学习任务 | CG题目评判、慕课普通/SPOC作业测验、学习通任务点与截止日期、课程汇总/筛选/搜索、网页认证同步/部分失败合并 | 待完成 |
| 校园卡 | 主钱包/补助、按月流水、前后月、最多10页并提示截断、失败保留、网页认证同步 | 待完成 |
| 成绩 | 全学期数字/五级制、GPA/加权/学分、网页补充同步、学期部分失败保留、空状态/演示分离 | 待完成 |
| 浏览器 | SSO Cookie、进度/错误/重试、分层返回与前进、桌面/手机UA、复制/外部打开、新窗口、HTTP兼容与HTTPS认证保护、同步业务 | Windows隔离桌面 smoke 覆盖导航/刷新/复制/关闭及远程IPC隔离；Android 36 原生 WebView smoke 覆盖返回后成绩采集、系统返回键、同URL替换撤销与释放、关闭拒绝和私有脚本接口隔离。Android系统HTTP策略仪器测试已通过，debug/release共用目录域例外及认证域拒绝；release安装运行未验。UA双向切换、实际导航User-Agent与Cookie保留、原生复制后粘贴已通过Android36夹具；Android/iOS已实现工具菜单，iOS的HTTP/权限用途metadata overlay已由20b9c2c的macOS CI验证最终app字段合并，并完成安装/启动。系统外部浏览器分派、权限、新窗口、真实SSO及iOS业务运行仍待验证 |
| 设置 | 个人资料、深浅系统主题、6色/动态颜色可用平台、界面偏好、辅助功能/减少动态、退出 | 待完成 |
| 自适应 | 桌面侧栏/手机底栏、大字体/窄屏/键盘/读屏语义/触感、保留页签状态、隐藏页面无联网副作用 | 待完成 |
| 离线演示 | 明确演示标识、完整现有快照、演示与真实账号数据隔离、离线启动/缓存 | 待完成 |
| 平台交付 | Windows运行包、Android构建及原生Cookie桥、iOS工程/云构建验证、Web离线预览；逐项记录实测范围 | 账号修复提交9415f2f的Windows隔离debug EXE已通过native和DPAPI恢复smoke，正常会话哈希未变。当前移动端采集已完成Android x86_64构建及Android 36模拟器原生WebView测试，详见 `tauri-mobile-webview-20261204.md`；提交5af371a的macOS CI已完成iOS simulator完整编译链接；提交97b3699的隔离模拟器安装/启动及8秒进程存活检查已通过，截图人工检查确认主界面渲染。真实手机/校园凭据和发行安装升级仍须分别验证 |

## 代码量口径

`tools/measure-source.py --baseline 6906ee15c2d2ba011fc513c7f84332960ffc74f0` 统计明确扩展名的全部受版本控制源码物理行，包含空行、注释、测试、原生生成源码；先暂存准备交付的新源码，避免漏算。排除原本未跟踪的 `.agents/`、`ppt_assets/`、`presentation/`。每个源码文件保存SHA-256，完整结果见 `tauri-source-metrics-20261204.json`。

共同祖先基线20,095行；当前日期跳转、首页/课表周数据隔离、HTTP连接复用及本机考试身份回归工作树35,152行（其中Flutter `lib` 14,415行、Tauri客户端含原生/工具13,624行）。移动端采集阶段为34,786行，当前净增加366行。此期间包含iOS构建/启动回归、认证策略、Cookie证明、网络策略和课表回归，也已删除622行重复采集脚本。补齐`.kts`/`.gradle`/`.java`等源码扩展名后，基线和当前均按同一口径重新统计；之前草稿19,963/34,448行已被此结果替代。整库减半没有达成，保留的Flutter `lib` 单独已大于该基线的一半。此统计不把Tauri替代实现与原客户端并存时的代码增加称为代码缩减，也不通过删除基线、测试或无关文件满足指标。

## 模块协作接口

Rust 原有根模块 `StoredState` / `StoredCookie` / `Profile` 与 Cookie helpers 可被子模块引用。

`crate::transport::request(state: &mut StoredState, method: &str, raw_url: &str, body: Option<&str>, content_type: Option<&str>, referer: Option<&str>) -> Result<Document, String>`，异步。`Document { pub status: u16, pub url: String, pub text: String }`。

`crate::transport::prepare_internal(state: &mut StoredState) -> Result<(), String>`，异步。根据设置决定内网/WebVPN，公开门户API不调用它。

门户API子模块使用上述接口、返回 `serde_json::Value`，不写磁盘、不定义Tauri命令、不改窗口。模块导出 `dashboard`、`apps`、`news`、`todos`、`data_cards`、`hot_search`、`week`、`grades`。JSON 字段用 camelCase，时间用ISO/本地日期；方法详见各模块实作。

Domain子模块导出 TypeScript interfaces 与纯函数，字段用 camelCase，不负责IPC与UI。主页模块由父代理集成。

浏览器采集子模块只接受可信本地主窗口发起；远程站点没有IPC权限。脚本来源是现有固定桥文件，不能接收任意调用方脚本。导航、退出或换账号必须撤销在途采集。

## UI 方向

东大蓝 `#3553A2`，纸白 `#F7F9FD`，墨蓝 `#142445`，蓝灰 `#64748B`，课程浅蓝 `#E7EEFD`，状态绿 `#26745B`。使用本机苹方/微软雅黑优先的系统中文字体，标题清晰、时间数字对齐。首页以今日时间轴与下一项日程为视觉中心；课表保持七列一致节次，服务目录紧凑可检索。避免宣传型大横幅占据业务首屏。宽屏侧栏，手机五项底栏，学习/卡务从服务入口及快捷区到达。深色、可见焦点、减少动态与空状态同批实现。
