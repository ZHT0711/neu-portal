# 账号缓存转换：SMT 模型、反例与实现对应

日期：2026-12-04。范围是 `prototypes/tauri` 的身份比较和账号缓存转换，不是全应用形式化证明。

## 定义与假设

令资料 `p=(uid,xgh)`，空串表示身份字段缺失。与 Rust `same_profile_account` 相同，定义：

```text
same(p,q) =
  if p.uid ≠ ε ∨ q.uid ≠ ε
  then p.uid ≠ ε ∧ p.uid = q.uid
  else p.xgh ≠ ε ∧ p.xgh = q.xgh
```

顶层白名单 `W={preferences,events,localEvents,plannerEvents,appsCache,apps}`；门户白名单 `P={apps,news,hotSearches}`。`F(D)` 逐键复制 `W`，并只保留 `portalCache` 内的 `P`。本模型将 JSON 映射抽象成键是否存在的任意数组，字符串域和数组无有限大小上界。字段值按实现逐键原样复制。

成功取得新资料后的转换为 `T(p,q,D)=D`（same）或 `F(D)`（其余情况）。捕获登录会话时，原凭据仅在 same 成立时恢复；新捕获的 Cookie 始终保留，不被旧 Cookie 替换。

假设门户返回的身份字段可信且完整地代表对应账号；`apps/news/hotSearches` 是公开数据，设备偏好和本机日程允许跨账号保留。服务器若违背身份或公开数据假设，此证明不保证业务隐私；I-03/I-10/I-37 必须连同这些假设阅读。会话捕获失败且票据未变时的离线保留路径不在“成功取得新资料”定理中。

## 机械检查

`prototypes/tauri/tools/prove-account-cache.py` 使用固定依赖 `z3-solver==4.15.4.0`，对每个命题的否定求解；非预期 SAT 或 unknown/timeout 都使脚本失败。

2026-12-04 本地运行结果：12 个否定公式 UNSAT，2 个旧行为反例 SAT。

1. 身份比较对称。
2. 身份比较传递。
3. 非空 UID 冲突时不能靠相同学号匹配。
4. 只有一方缺 UID 时不能回退到学号。
5. 全空身份不能证明为同一账号。
6. 双方无 UID 时，相同非空学号可以匹配。
7. 未确认同一身份的转换不包含任何白名单外顶层键。
8. 未确认同一身份的转换不包含任何门户白名单外键。
9. 已确认同一身份的转换保留原来的所有键。
10. 过滤保留白名单内原有键。
11. 过滤幂等。
12. 未确认同一身份的会话捕获不恢复原凭据。

这是 SMT 抽象模型的证明；没有 Rust 到 SMT 的自动翻译或编译器语义证明。实现对应由源代码审阅和 Rust/UI 回归检查，不能把这种对应关系称为已机械证明。

## 可重现反例和修复

- **票据未变但身份变更**：旧状态 UID=A、成绩缓存属于 A；新 Cookie 与旧值完全相同，但门户返回 UID=B。旧逻辑仅比较 Cookie，保留 A 缓存。现在桌面与移动捕获都先检查新资料，冲突时过滤数据并丢弃 A 的凭据。
- **只比较提交账号**：旧 UID=A/xgh=42，提交账号 42，但服务端返回 UID=B/xgh=42。提交账号相等不能证明同一身份。密码认证改为比较认证后的资料；续期返回不同身份时同时丢弃旧凭据。
- **前端缺少 data 的响应**：甲的 `portalCache.profile` 已在本地；切到乙，响应包含乙资料但省略 `data`。原 `incoming.data ?? previous.data` 会恢复甲缓存。现在仅在同一账号时允许整包回退，跨账号只保留设备偏好和日程。
- **二次认证期间旧身份残留**：密码认证返回 requiresSecondAuth 和未登录状态；旧 UI 未应用该状态，仍显示原账号与学习报告。现在立即应用返回状态，并持续展开验证码/短信表单；完成后清除挑战数据。

Rust `captured_profiles_control_cache_and_credential_ownership` 覆盖票据不变/轮换 × 身份相同/不同/缺 UID；`authentication_cache_follows_verified_profile_not_submitted_username` 覆盖认证后资料判断。UI smoke 覆盖缺 data 换号、挑战期间清理、获取/提交短信和成功恢复身份。Windows 原生 smoke 与 DPAPI 两次进程恢复也已通过；正常用户会话文件哈希前后一致。

## 复现

```text
python -m pip install z3-solver==4.15.4.0
python prototypes/tauri/tools/prove-account-cache.py
cd prototypes/tauri
npm run build
node tools/test-domain.mjs
NEU_PREVIEW_URL=http://127.0.0.1:1422 node tools/smoke-ui.cjs
cd src-tauri
cargo test --release --features tauri/custom-protocol
```

本次 Rust release 45/45 且 `RUSTFLAGS=-D warnings` 通过；前端 build、domain 28/28、UI smoke 通过。Android arm64 debug APK 395,716,938 bytes，SHA-256 `546DE709FE1BB913EB60ADD0D691F49657F23718A5E008E60FB676DB58B848A8`；Windows隔离 debug EXE SHA-256 `E483BEA316FFD9E2F1F35AAFFA4F830465702A4423D30B274159CCBFCDC573DB`。APK 是编译证据，没有设备运行证据；原生 smoke 为离线夹具，不代表真实学校账号。
