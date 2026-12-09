# ADR-001：移动端用组合根连接功能模块，不用跨模块全局状态

**范围。** 活跃 Tauri 移动开发线；同一套 TS 前端在 Android/iOS 的系统 WebView 运行。Vite 的普通浏览器预览是测试/演示入口，不是一个拥有学校登录、Cookie 或原生权限的独立客户端。此决定不替换框架、不改数据格式，不重写历史 Flutter 客户端。

## 一次操作走哪条路

```text
index.html → src/main.ts → app/compose.ts（唯一应用实例与八条页面路由）
                              ├─ state/model + app/session（账号/代次/水合）
用户点击 → app/events → ui/actions → features/<名字>/actions
                                    └─ effects → platform/native → Rust command
                                     └─ state → render → shell → feature view → DOM
浏览器本地偏好/日程 ← platform/preview           Rust → account_data：持久 JSON 合并
                                                   → auth / portal / transport
                                                   → mobile_session → Kotlin / Swift
                                                   → browser_data/{bridge,native,learning}
```

启动次序：构建各服务和视图（不读取远端）；注册各功能命令；连接既有委托事件；恢复预览设置/日程；挂载 UI；仅在原生端恢复加密会话、按原条件做后续刷新。没有新调度器、轮询或渲染框架。重选标签、异步刷新策略的行为改动不是这个 ADR 的一部分。

| 层 | 现在实际由谁负责 | 不要做什么 |
|---|---|---|
| 入口和组合 | `main.ts` 引入原 CSS 并调用 `startApp`。`app/compose.ts` 创建一份状态、注册路由和 action、注入窄端口。 | 在入口处理具体业务，或每页新建状态。 |
| shell 与会话 | `app/shell.ts` 控制共用页框和渲染顺序；`navigation.ts` 管路由/滚动；`events.ts` 管既有全局输入/委托；`startup.ts` 负责本地恢复；`session.ts` 管账号世代、各资源请求世代、切换身份清理与水合。 | 为每页复制请求代次或私自改变“什么时候刷新”。 |
| 功能模块 | `features/home` 总览，`schedule` 课表与本机日程，`directory` 服务检索/虚拟网格，`learning` 学习平台，`grades` 成绩，`card` 校园卡，`settings` 偏好与账户界面，`account` 认证动作。第八条路由“更多”只导航，由 `ui/more.ts` 渲染。 | 在成绩视图直接调用校园卡、原生 IPC、网络或存储。注入所需能力，而非 import 另一个 feature。 |
| 模型和 UI | `state/model.ts` 是单份应用状态的模式/工厂；各模块声明 `Pick<AppState,…>`。视图读，actions/effects 改。可跨域的日期、成绩、课程等纯规则在 `domain/`，格式与静态目录在 `shared/`，DOM 零件和动作注册器在 `ui/`。演示数据只在 `demo/`。 | 把包级单例、DOM、取数放进领域规则；不要再建一个 store。 |
| 平台边界 | `platform/native.ts` 独占 Tauri API，定义命令名、参数和返回值；`platform/preview.ts` 独占 Web Storage，保留原键和错误边界。 | 在前端直接请求学校，或把原生认证降级成浏览器预览取凭据。 |
| Rust 与系统 | `src-tauri/src/lib.rs` 仍是命令注册、验证与编排入口；`account_data.rs` 已分离存档字段保留、用户可修改字段、门户部分失败后的缓存合并，不依赖系统 SDK。网络/会话/固定采集分别由 `transport.rs`、`auth.rs` / `mobile_session.rs`、`portal.rs`、`browser_data/` 实现。原生 UI/Cookie/安全存储入口是 Android `gen/android/…/SessionCookiesPlugin.kt`、iOS `ios/Sources/SessionCookiesPlugin.swift`。 | 把会话 Cookie 放进 DOM；不要从前端透传任意脚本给采集层。保留原命令注册、Rust 平台条件、权限和清理次序。 |

### 例：从“同步成绩”追踪一次改动

打开 `features/grades/view.ts`：按钮只声明 `load-grades`；`features/grades/actions.ts` 将其绑定到 `loadGrades`。`effects.ts` 先校验模式与已登录状态、取当前账号和请求代次，发既有 `portal_grades` 命令，然后只在账号与代次仍有效时提交。解析与部分失败合并走 `domain/grades.ts`，渲染走注入的 `render`。跨页跳转不需要让 grades 导入导航或首页。

**新增功能的最小路径：** 在自己的 `features/<name>/view.ts` 暴露 `create…View({ state, … })`，状态声明为 `Readonly<Pick<AppState,…>>`；纯计算进 domain。需要用户操作时，仿照 grades 新增 `register…Actions` 和对应效果，使用有命名空间的动作名、不要复用既有名；重复注册会在启动时报错。涉及账户数据的效果接受 `AccountReads` 窄端口并同时检查账户和该资源请求代次。只有新页面才扩充 `state/routes.ts` 并在 `app/compose.ts` 注册；要在菜单中展示才改对应导航呈现。新增逻辑应带领域测试、真实 UI 入口覆盖（成功/失败/切账号）以及必要的两个原生适配器验证。

## 门禁和运行顺序

在 `prototypes/tauri/` 中：

1. `npm ci && npm run check:frontend`：运行真实 TypeScript AST 边界门禁、类型与生产构建、领域回归。门禁检查新目录/层次、跨功能反向依赖、运行时循环、重复状态所有者、存储/网络访问、视图中的状态写入、前端 IPC 是否在 Rust 注册，以及 Rust 使用的移动插件命令在 Kotlin 和 Swift 上是否都定义。自检含允许示例与有意违规示例；没有历史文件整批豁免。这是开发结构检查，不是完整的信息流证明。
2. `npm run test:native-policy`：需要 Rust 与 Cargo。使用本仓库锁定的 serde_json，在隔离的小 crate 直接编译生产模块，不复制算法，不改工作区锁文件。原生 SDK 构建不能用这三项单测代替。
3. UI 冒烟：安装 `npx playwright install chromium`；开一个终端 `npm run dev -- --port 1422`，另一个终端运行 `npm run test:ui`、`node tools/perf-ui.cjs`、`node tools/perf-schedule.cjs`。
4. 对“只重构”改动，分别构建基线和候选工作树，将两个独立的 `dist` 传给 `node tools/compare-directory.cjs /old/dist /new/dist --app`。以固定时钟和合成校园账户走移动/桌面视口，比较 DOM、焦点、滚动、存储、请求、IPC 与整张截图；如果浏览器本身有绘制抖动，截图必须与不变基线同一检查点的一张完整 PNG 逐字节相同，不给局部遮罩或误差额度。
5. `.github/workflows/tauri-parity.yml` 继续执行原有模型证明、前端冒烟、Android 实际 WebView/策略测试和 iOS 模拟器编译启动；增加架构门禁和原生策略测试，不改变发布、Nightly 或部署。

## 范围与下一阶段

- **已迁移：** 八条共享前端路由、功能动作、账户/门户/学习/成绩/校园卡/课表副作用、单一组合和状态模式、账号请求世代、服务目录和纯原生持久 JSON 策略。守卫对整个生产 TS 源集生效，而非只查已挑出的几个文件。
- **仍存在：** Rust 命令组合文件的历史桌面辅助函数、Android/iOS 现有插件内部实现、全局 CSS。它们保留实际能力；除纯数据策略外本轮未声称重写原生实现。下一步按一个原生命令或一个系统适配能力拆分，先冻结 Rust/移动 IPC 和所有权，再跑对应模拟器，不能为了文件更短挪走身份检查。
- **另一套客户端：** 根 `lib/main.dart → app.dart → pages/shell.dart` 进入历史 Flutter 应用；`lib/core/` 负责状态/传输/服务，`lib/pages` / `widgets` 负责展示，`android/`、`ios/`、`web/`、`windows/` 是其宿主。保留根 Flutter 构建测试和原有发布渠道；改它时另外提交、运行 `flutter analyze` 和 `flutter test`。历史 Windows/Tauri desktop 归档不随本移动分支重写。
- **需要额外证据：** 浏览器夹具和 Rust 策略通过，不等于真实校园认证、真机系统 WebView 或发布证书通过。以远端移动 CI 和可用真机结果为准。
