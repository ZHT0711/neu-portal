# 智慧东大桌面原型（Tauri 2 / Windows）

独立构建的 Windows 桌面原型。开发目录为 `E:/NEUPortal-tauri`，GitHub 中的源码放在 `prototypes/tauri`。它沿用原项目的校徽及 59 项服务目录，提供离线检索、常用入口、学校官方认证窗口与加密会话保存。

## 运行与构建

需要 Windows 10/11、Node.js/npm、Rust MSVC 工具链、Microsoft Edge WebView2 Runtime。在本子工程目录执行：

```powershell
npm ci
npm run tauri -- dev
```

生成独立 EXE：

```powershell
npm run tauri -- build --no-bundle
```

产物为 `src-tauri/target/release/neu-portal-tauri.exe`。当前交付 EXE，不生成安装包。前端使用 TypeScript/Vite，不依赖在线字体或远程脚本；Vite 排除 Rust 构建目录，避免 Windows DLL 文件锁使开发服务器退出。

## 登录与服务

1. 首页和服务大厅的 59 项目录在本地加载；检索、分类与切页无需联网。支持中文输入、`Ctrl+K` 和 `/` 搜索。
2. 服务卡片可收藏；首页显示最近打开的服务。收藏及最近记录只保存服务名称到本机 WebView 偏好存储，不含认证票据；列表读取时按当前目录校验并限制最近记录最多 8 项。
3. “学校统一认证”打开独立 WebView2 窗口，访问学校 CAS，并携带返回公开门户的 service。密码、短信和扫码由学校网页处理，客户端没有密码输入框。
4. 在学校页面认证后，回主窗口点击“同步登录状态”。Windows 原生 Cookie 桥保留域、host-only、Path、有效期、Secure、HttpOnly 与 SameSite；Rust 跟随受限的 HTTPS 跳转，并吸收续期响应中的 Cookie。总连接预算 18 秒。
5. Cookie 和已获取资料使用 Windows DPAPI `CurrentUser` 加密，原子替换保存到 `%LOCALAPPDATA%/cn.neu.portal.desktop/session.dpapi`。加密不可用时返回错误，不使用明文回退。启动先读本地快照，联网同步由用户触发。同一会话同步失败保留已缓存资料；认证票据变化时，清除旧资料以避免混用账号。
6. 服务在独立、无持久化浏览器资料的窗口中打开。Cookie 按原始域和路径适用范围恢复，支持学校 SSO 跳转。远程认证/服务窗口没有原生能力；后端命令另检查调用窗口和本地来源。
7. “清除此设备的加密会话”会删除快照、使在途同步失效，并清理、关闭认证与服务窗口。

原型没有读取或迁移 Flutter 客户端保存的密码、Cookie 或账号。

## 验证

```powershell
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

前端检查需要 Chrome；先在另一个终端启动 `npm run dev`，再运行 `npm run test:ui`，覆盖服务搜索、空结果、中文输入组合、快捷键、收藏增删与重载持久化、本地偏好损坏恢复、模拟 Tauri 调用下的最近使用记录，以及最小桌面宽度。模拟 Tauri 桥测试不替代真实原生窗口验收。

`tools/smoke-native.cjs` 检查实际 Release EXE 的嵌入资源、本地桥、地址限制、独立认证窗口、远程原生调用拒绝、Cookie API 响应与清除会话。它要求空的原型会话，并以认证域下的离线页面替身检查权限，不执行真实学校认证。运行该检查时，仅为被测 EXE 进程设置 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9237`，随后运行 `node tools/smoke-native.cjs`。调试端口不写入生产配置。

`tools/smoke-session.cjs` 进一步以合成资料验证两次独立进程启动后的 DPAPI 快照和原生 Cookie 恢复。它拒绝已有原型会话，只在离线页面替身中检查认证 Cookie；通过 `NEU_NATIVE_EXE` 指定被测 EXE。清理时只删除本次创建的合成快照，不操作其他用户资料。

最终验证记录见 Flutter 仓库的 `outputs/login-performance-20261202.md`。测试与截图输出在本工程的 `outputs/`，未纳入源码。

## 当前范围

这是 Windows 可运行原型。课表、考试、成绩、校园卡、新闻/待办完整同步与手机端原生桥尚未迁移。内网服务需要校园网络或学校提供的 VPN；原型尚未实现 Flutter 版本的自动 WebVPN 选路。

没有使用真实学校账号验证端到端登录、短信/扫码或跨重启 SSO 续期；DPAPI 与 Cookie 边界测试不能替代这些验证。Android 的 Cookie API 需要专门原生桥，iOS 构建与运行需要 macOS/iPhone。59 项目录来自原项目，不表示已验证所有学校服务当前可达。
