# Rust 传输层与 WebVPN 换票策略反例

日期：2026-12-04。范围：`prototypes/tauri/src-tauri/src/transport.rs`，不使用校园账号或真实换票请求。

## 可复现反例

先把换票原有的“仅检查两个主机名”条件提取为实际调用的纯函数，不改变运行行为，再增加测试。`RUSTFLAGS=-D warnings cargo test --release --features tauri/custom-protocol transport::tests::` 编译成功后有三项测试失败（exit101）：

| 旧行为 | 输入 | 预期 |
| --- | --- | --- |
| 请求层拒绝导航层已允许的旧服务 | `http://jwxt.neu.edu.cn/` | 允许；Cookie仍按自身domain/path/secure等属性筛选 |
| 请求层允许认证域任意TLS端口 | `https://pass.neu.edu.cn:4443/` | 拒绝 |
| WebVPN换票重定向仅比较host，可接受HTTP降级 | `http://pass.neu.edu.cn/tpass/login` | 拒绝 |

原始日志：`prototypes/tauri/outputs/transport-origin-red.log`。日志中的三次失败都是断言失败，不是编译失败。

## 修复与回归

- `authorized` 直接复用 `is_allowed_service_url`，删除一份分叉的域/端口白名单。认证域仅允许标准HTTPS，保留目录HTTP服务及精确旧IP/端口。
- 换票重定向必须同时满足共享策略和精确CAS/WebVPN主机条件；拒绝HTTP、userinfo、非标准端口、攻击者相似域和第三个校园主机。
- WebVPN编码前检查原始地址，避免编码丢掉userinfo、非法协议或端口后使不合法重定向变得可接受；已编码的合法网关地址保持幂等，保留query/fragment。

严格Windows release 50项测试通过，fmt检查通过，`transport-origin-green.exit=0`。其中新增四项回归覆盖上述三类反例及WebVPN编码前校验。

Android x86_64严格debug构建成功；安装APK SHA256 `037B9419AD16D477071DE2B03E8D4D4F963CFCA870FD85E141F6A681F1F9A486`，401,655,168 bytes。`run-mobile-smoke.sh` exit0：系统网络策略、固定成绩采集/取消/替换/返回/关闭、远端IPC隔离、退出清除未采集Cookie及独立Rust公开HTTPS均通过，公开请求约1,038 ms。该运行不提交校园凭据，学习业务使用截获页面夹具。日志：`transport-android-build.log/.err`、`transport-mobile-smoke.log`、`transport-origin-green.log`。

## 证明范围

这里提供实际反例和对应回归，没有声称Rust/HTTP栈的形式化证明。没有执行真实CAS/WebVPN票据交换，也没有完成浏览器的线路切换：桌面和移动`open_service`仍直接使用传入地址，需继续接入所选线路及验证Cookie恢复。iOS新提交的编译/启动结果须单独核对。此修复不证明全量迁移、全应用100倍、代码库减半或不变量清单的完备性。
