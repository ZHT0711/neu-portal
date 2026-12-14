# Cookie 合并模型证明与反例

日期：2026-12-04。对应 `prototypes/tauri/src-tauri/src/portal.rs::merge_cookie_delta` 与 `lib.rs::mark_cookie_response`。可复现脚本：`prototypes/tauri/tools/prove-cookie-merge.py`；依赖固定为 `z3-solver==4.15.4.0`。

## 模型与假设

对任意一个 Cookie key（name/domain/path）建模，状态为 revision、是否存在及任意字符串值。删除仍保留 revision tombstone。模型直接表达实现中的跳过条件：fork revision 等于 baseline，或者不大于 target revision，则保持 target；否则复制 fork 的 Cookie或删除及 revision。

证明前提：fork从baseline复制、revision不回退；相同revision只能表示同一响应及相同payload；全局计数尚未溢出。Cookie key之间的循环独立性由实现逐key更新检查支持，不是对Rust所有内存操作或编译器的机械证明。无revision的初始状态以0表示；删除payload的未使用值不参与相等判断。

Z3对每条性质的否定求解，11项均为UNSAT：

1. 未变更fork是恒等操作。
2. 旧fork不能覆盖新target。
3. 较新响应同时提供payload和revision。
4. 合并revision为最大值。
5. 最大revision对应的payload保持，是对任意长度有效合并序列的归纳步骤。
6. 重复合并同一响应幂等。
7. 较新的删除仍是删除。
8. 较旧刷新不能复活tombstone。
9. 较新刷新可以替换tombstone。
10. 相同baseline下不同fork的合并顺序可交换。
11. 有效响应批次的分组合并可结合。

每项求解有10秒超时；SAT、unknown或超时均使证明检查失败。整数revision未对分支数/序列长度设置有限上界，但依赖上述无溢出假设。

## 两个 SAT 反例

- **删除时丢弃revision将复活旧Cookie。** baseline revision=0；target在revision=2删除Cookie；旧fork在revision=1有Cookie。若删除时把target revision也丢掉，旧fork会被误认为更新。当前实现保留tombstone，已用Rust回归检查。
- **实际u64计数存在耗尽边界。** `fetch_add(1) + 1`在全局计数为18,446,744,073,709,551,615时，release整数回绕可生成0；debug溢出检查会panic。模型用64位bitvector构造此反例。因此不能把“每次响应revision永远严格递增”声明为无条件证明。当前实现仍有这个数学边界；证明仅在计数未耗尽时成立，此处不把找到反例写成已修复。

## 与运行实现对应

现有Rust测试覆盖独立Cookie变更、刷新/删除、响应发生顺序与回收顺序相反时的冲突，最近严格release全套46项通过。SMT抽象模型不证明服务器Set-Cookie语义、浏览器存储、真实SSO、全部并发交错或整应用。CI增加同一脚本门禁。

本机执行方式（按当前已安装的证明依赖目录）：

```sh
PYTHONPATH=prototypes/tauri/outputs/proof-deps python3 prototypes/tauri/tools/prove-cookie-merge.py
```

标准隔离Python环境可安装固定依赖后直接运行脚本；不要求本机临时目录存在。
