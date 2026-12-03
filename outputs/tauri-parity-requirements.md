# Tauri 功能迁移验收清单

目标：用 Tauri 实现当前 Flutter 已完成的所有功能，并独立设计 UI。对应 Goal `4a38d93e-6d84-4356-b9eb-7d72a084cf15`。此文件列明完整范围；原型已有内容或演示检查不能代替真实功能实现。

主工程：`prototypes/tauri`。Flutter `lib/`、`assets/bridges/`、现有测试为行为依据。保留原 Flutter 客户端及无关工作区文件。历史 Windows 原型副本 `E:/NEUPortal-tauri` 不再双向编辑。

| 功能 | 验收要求 | 状态 |
| --- | --- | --- |
| 认证 | CAS RSA 密码、记住账号/保持登录、验证码/短信二次认证、官方网页认证/扫码；合并续期，退出取消异步结果 | 待完成 |
| 会话 | 加密 Cookie/凭据，完整元数据，启动先恢复后台验活，网络故障保留，账号隔离，退出清除 | 隔离 Windows synthetic DPAPI 两进程恢复与清理 smoke 通过，debug offline gate 阻断测试网络；真实校园 Cookie/续期待验证 |
| 网络线路 | 自动/直连/WebVPN；公开门户直连，内网探测与票据交换，网关URL编码/还原/回退 | 待完成 |
| 首页 | 真实资料、数据卡、下一项日程、今日课程、常用应用、办事动态、资讯、刷新与部分失败保留 | UI mock 覆盖全部返回数据卡（5项）、各缓存字段旧数据提示与失败周课表保留；真实门户运行与全部首页数据操作待验证 |
| 课表 | 任意周真实事件、规范节次、周次/考试周/节假日、当前时间、日期跳转、本机日程增删持久化、官方日程同步入口 | 待完成 |
| 服务 | 远端应用+本地专题合并、图标分类访问量、热搜/实时搜索、平台智搜、保留搜索滚动 | 原型基础待扩展 |
| 学习任务 | CG题目评判、慕课普通/SPOC作业测验、学习通任务点与截止日期、课程汇总/筛选/搜索、网页认证同步/部分失败合并 | 待完成 |
| 校园卡 | 主钱包/补助、按月流水、前后月、最多10页并提示截断、失败保留、网页认证同步 | 待完成 |
| 成绩 | 全学期数字/五级制、GPA/加权/学分、网页补充同步、学期部分失败保留、空状态/演示分离 | 待完成 |
| 浏览器 | SSO Cookie、进度/错误/重试、分层返回与前进、桌面/手机UA、复制/外部打开、新窗口、HTTP兼容与HTTPS认证保护、同步业务 | Windows隔离桌面 smoke 验证后退/前进/刷新/复制/关闭及远程IPC隔离；系统默认浏览器、UA、错误/权限/新窗口、HTTP/HTTPS组合及Android/iOS运行仍待验证 |
| 设置 | 个人资料、深浅系统主题、6色/动态颜色可用平台、界面偏好、辅助功能/减少动态、退出 | 待完成 |
| 自适应 | 桌面侧栏/手机底栏、大字体/窄屏/键盘/读屏语义/触感、保留页签状态、隐藏页面无联网副作用 | 待完成 |
| 离线演示 | 明确演示标识、完整现有快照、演示与真实账号数据隔离、离线启动/缓存 | 待完成 |
| 平台交付 | Windows运行包、Android构建及原生Cookie桥、iOS工程/云构建验证、Web离线预览；逐项记录实测范围 | Windows release no-bundle EXE 已构建（16,798,720 bytes，SHA-256 `3FD0EF8D6F9F14661D2DB3E309D8AB99113DA87BDF831AA69F09DDF80D9418AF`），仅debug隔离版经native smoke；Android arm64 debug APK已在移动身份缓存修复后重建（SHA-256 `AAFA52C296F48D8D00BA5CF9E110D935FD01851EC2A9E6FC136D5B11B6544B89`）；无Android设备/模拟器，iOS未构建运行，安装包签名/安装升级未验收 |

## 模块协作接口

Rust 原有根模块 `StoredState` / `StoredCookie` / `Profile` 与 Cookie helpers 可被子模块引用。

`crate::transport::request(state: &mut StoredState, method: &str, raw_url: &str, body: Option<&str>, content_type: Option<&str>, referer: Option<&str>) -> Result<Document, String>`，异步。`Document { pub status: u16, pub url: String, pub text: String }`。

`crate::transport::prepare_internal(state: &mut StoredState) -> Result<(), String>`，异步。根据设置决定内网/WebVPN，公开门户API不调用它。

门户API子模块使用上述接口、返回 `serde_json::Value`，不写磁盘、不定义Tauri命令、不改窗口。模块导出 `dashboard`、`apps`、`news`、`todos`、`data_cards`、`hot_search`、`week`、`grades`。JSON 字段用 camelCase，时间用ISO/本地日期；方法详见各模块实作。

Domain子模块导出 TypeScript interfaces 与纯函数，字段用 camelCase，不负责IPC与UI。主页模块由父代理集成。

浏览器采集子模块只接受可信本地主窗口发起；远程站点没有IPC权限。脚本来源是现有固定桥文件，不能接收任意调用方脚本。导航、退出或换账号必须撤销在途采集。

## UI 方向

东大蓝 `#3553A2`，纸白 `#F7F9FD`，墨蓝 `#142445`，蓝灰 `#64748B`，课程浅蓝 `#E7EEFD`，状态绿 `#26745B`。使用本机苹方/微软雅黑优先的系统中文字体，标题清晰、时间数字对齐。首页以今日时间轴与下一项日程为视觉中心；课表保持七列一致节次，服务目录紧凑可检索。避免宣传型大横幅占据业务首屏。宽屏侧栏，手机五项底栏，学习/卡务从服务入口及快捷区到达。深色、可见焦点、减少动态与空状态同批实现。
