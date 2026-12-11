# 智慧东大 · NEUPortal

东北大学一号通门户的第三方 Android / iOS 客户端，提供校园服务目录、课表、成绩、校园卡和学习任务入口。校园数据来自学校系统，账号认证使用学校的统一身份认证或官方网页。本项目由个人维护，与东北大学官方无隶属关系。

## 下载

打开 [Tauri 每夜版](https://github.com/ZHT0711/neu-portal/releases/tag/tauri-nightly)，使用发布说明顶部的下载链接，无需登录 GitHub。

| 包 | 如何使用 |
| --- | --- |
| Android ARM64 调试 APK | 在 Android 手机安装。不同构建的调试证书可能不同，覆盖安装失败时需先备份数据，再卸载测试版重装。 |
| iPhone 未签名 IPA | 先用自己的证书和描述文件签名，再装到 iPhone。 |
| iOS Simulator .app ZIP | 在 Apple Silicon Mac 上解压并安装到已启动的 iOS Simulator。 |

旧 Flutter 版本的 APK 和 IPA 仍可从 [Flutter 历史构建](https://github.com/ZHT0711/neu-portal/releases/tag/nightly) 下载。Tauri 每夜版和 Flutter 版本各有独立的安装身份和会话存储。发布渠道、下载校验和签名细节见 [构建与发布](docs/mobile-nightly.md)。

## 功能与使用范围

- **门户与课表**　首页汇总常用应用和门户信息，课表支持按周查看与本机日程。
- **服务与网络**　内置站点目录和搜索，校内直连、校外 WebVPN。学校会话过期时按页面提示重新认证。
- **成绩、校园卡、学习任务**　由各校内系统提供数据。遇到需要单独登录的平台，在应用内打开对应网页，完成认证后再同步。
- **外观与会话**　支持深色界面、偏好设置和演示模式。设备会话使用平台安全存储，演示数据与已登录账户数据分开。

每夜版用于开发验证。Actions 会验证前端、原生编译及模拟器启动。真实校园账号、扫码、权限交互、真机安装升级和业务流程需要在相应设备与网络下验收。

## 开发与维护

- [开发入口与 CI](docs/development.md)涵盖 Flutter 基线、Tauri 移动工程、测试和历史验证记录。
- [构建与发布](docs/mobile-nightly.md)涵盖每夜版的源码、构建、校验、公开发布和故障排查。
- [Tauri 迁移 PR](https://github.com/ZHT0711/neu-portal/pull/1)跟踪 Android / iOS 客户端迁移。
