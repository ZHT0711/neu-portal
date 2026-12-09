# Tauri 移动每夜构建

[Actions → Tauri mobile nightly](https://github.com/ZHT0711/neu-portal/actions/workflows/mobile-nightly.yml) 每天北京时间 03:29 排队构建，也支持在默认分支手动触发。成功的构建任务会在该次运行的 **Artifacts** 提供：

- **android-arm64-debug**：供 ARM64 Android 手机开发测试的 APK。CI 使用一次性调试证书，不是正式签名；不同运行的 APK 不保证可覆盖安装。不要用它保存真实校园账户的数据。
- **ios-simulator**：在模拟器中启动验证过的 .app.zip，只适用于对应架构的 iOS Simulator，不是可以签名装进 iPhone 的 IPA。

两种产物均保留 7 天，内含实际源码的完整 SHA 和 SHA-256 校验清单。每夜构建没有发布权限，不改动现有 Releases，也不向商店提交。

GitHub 只在默认分支上调度 cron。移动 Tauri 客户端尚未合入默认分支时，工作流使用 [本仓库通过原生检查的固定快照](https://github.com/ZHT0711/neu-portal/actions/runs/47510195591)，**不追踪草稿 PR 的滚动 HEAD**。要提前换版，先审查同仓候选提交、确认原生 CI 通过，再更新工作流中的完整 SHA。合入 Tauri 工程后自动按当次默认分支提交构建。旧版 Flutter 的 push 发布流程独立，与本每夜构建无关。

更改移动工作流的 PR 会在合并前实跑同一组只读构建，选用目标分支或固定快照，不跟随 PR 的源码 HEAD。只改两份 CI 工作流和本说明不会触发旧 Flutter 发布；需要单验旧工作流时可手动运行。
