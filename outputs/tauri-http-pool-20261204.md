# HTTP 连接复用与请求身份边界

基线提交：`42b9d0049264d3a04efc0ad432076b201d3b8134`。范围：Rust transport 的请求客户端；不包含原生 WebView 的网络池。

## 观测方法与初次测试局限

旧 `transport::client(state)` 每次业务调用新建 reqwest Client。新增 release 集成测试使用 `127.0.0.1` 的临时 HTTP/1.1 服务，逐次读完响应，再销毁调用方的 Client。最初测试记录了2条TCP连接，但Windows上accept得到的socket继承listener的nonblocking模式，测试服务可能过早关闭连接；该首次失败不能单独证明连接池实现不复用。相关历史日志http-pool-red.log/http-pool-green.log保留，但不作为最终结论。

已修复本机服务：accept后显式切回blocking读，并设置3秒读写超时，整个accept循环最多10秒。最终使用同一修正后的服务比较每次新建Client与共享Client；以下结论须以该最终运行结果为准。

该测试只使用合成 User-Agent/Cookie，不访问学校或用户会话。本机测试直接调用底层客户端，不构成域名授权规则的运行证明；生产transport的域名授权代码未改动。

## 实现

进程内用 `OnceLock` 保存可克隆的 reqwest Client；各业务调用克隆共享连接池。继续禁用自动重定向，保留每请求12秒超时；每host最多保留4条空闲连接，空闲30秒后回收。不启用 reqwest Cookie jar；Cookie、Referer、业务头仍由每个请求的当前状态构造。可变UA继续逐请求设置，WebVPN换票也明确设置当前UA，避免共享客户端固定首次调用方的UA。只有成功构造的Client进入OnceLock；初始化失败仍可在后续调用重试，并发初始化成功后统一使用胜出的池。

新增测试同时要求：两个响应实际使用一个TCP连接；第二次请求使用第二组UA/Cookie；服务端Set-Cookie不能被共享客户端自动带入下一次请求。该检查不证明真实TLS、所有认证协议或真实校园服务器的状态语义。

最终同服务对照输出 `HTTP_POOL fresh_connections=2 pooled_connections=1 requests_per_case=2 request_identity_isolated=true`。本机 `RUSTFLAGS=-D warnings cargo test --release --features tauri/custom-protocol -- --nocapture` 全部53项通过（exit0），日志 `prototypes/tauri/outputs/http-pool-final-green.log`。每次新建模式与共享池模式都验证两组独立UA/Cookie及无自动Set-Cookie回送。Rust LSP不可用，没有用空诊断替代实际编译。该版本尚待新提交的Android/iOS CI验证；没有以连接数变化推导任何全应用速度倍率。

## 另一个源码反例：30秒不是当前请求的绝对截止时间

`request` 在每个重定向迭代开始时检查 `start.elapsed() > 30s`，每个请求仍可再运行12秒。三次耗时各11秒的响应，在第0、11、22秒均可开始，第三次在33秒完成并返回成功。因此这一检查不能保证整体在30秒结束。首次校园探测/换票还发生在该计时器启动之前。

这是按当前控制流构造的时间轨迹反例，没有运行33秒延迟服务的记录，也没有声称已修复。修改绝对截止时间前须明确是否覆盖探测/换票及失败后的Cookie合并语义；连接复用改动不改变这部分既有行为。

全应用100×、整库减半、完整迁移和全部隐式不变量的穷尽证明仍未成立。
