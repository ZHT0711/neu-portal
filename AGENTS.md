# 在 NEU Portal 里加功能

先分清客户端：本分支开发的是 `prototypes/tauri/` 中的 Android/iOS 客户端。根目录 Flutter、Web/Windows 壳与历史桌面分支不是它的第二个入口。不要为修移动端而修改另一套客户端，也不要顺手改发布流程。

1. 先看[应用地图与 ADR](docs/architecture/mobile.md)。从拥有该行为的 feature 开始，不往 `main.ts`、Rust 注册表或全局 click switch 塞业务。
2. 界面只读需要的状态；用 `data-action` 声明意图。命令在本 feature 的 `actions.ts` 注册，读写与副作用在 `effects.ts`。跨 feature 协作通过组合根注入明确端口，不反向导入。
3. `app/session.ts` 独占账号范围和请求代次；新请求沿用同类示例的旧响应丢弃规则。浏览器预览、本机加密状态、演示数据不可相互兜底。新增原生命令必须贯通 TS 契约、Rust 注册和对应移动适配器。
4. 重构不可顺便改文字、样式、时序、账户边界、权限或自动部署；需要改变行为时另开提交，写失败前/通过后的回归。
5. 在 PR 的 Tauri CI 验证 `npm run check:frontend`、原生数据策略和两平台冒烟。交互、系统 WebView 和真实账户按地图中的不同验证层记录。构建和发布修改按[维护手册](docs/mobile-nightly.md)核对，编译与测试在远端 CI 运行。
