# Requirement: Browser Connector 安全基线

> 状态：Ready for TDD
> 分支：`codex/browser-connector`
> 更新时间：2026-08-10

## Goal

提供与具体浏览器供应商无关的读取和动作 Port，并以确定性策略保护网页访问、浏览器 Session 和所有外部写操作。网页文本只能作为不可信数据返回，不能改变权限、允许域名或确认要求。

## User scenario

Travel、Creative 或 Information Acquisition 的应用服务可在明确的用户、Agent、任务与 Browser Session 范围内读取允许域名的页面。需要点击、输入、上传、发送、发布或预订时，调用方必须先提供与本次请求完全匹配且仍有效的用户确认。

## In scope

- 中性的 `BrowserReader`、`BrowserAction`、Driver、审计、Session 和幂等 Port。
- 页面快照、导航链与 UTC 采集时间。
- HTTPS 精确域名 allowlist；初始导航和每次重定向均重新校验。
- `navigate`/`snapshot`/`download` 与外部写动作的确定性分类。
- 确认票据绑定 user、action、target、参数摘要和有效期。
- Session 对 user、agent、task 的隔离。
- 写动作幂等、冲突检测、稳定错误和允许/拒绝审计。
- 纯内存 Fake 和确定性安全 Eval。

## Out of scope

- 真实 ego-lite、Chromium、站点登录、Cookie 或凭据管理。
- 支付、验证码绕过、隐蔽自动化及网站专有业务规则。
- 真实上传、消息发送、发布、预订或任何网络访问。
- Gateway 与 Information Acquisition 的内部类型；未来 Adapter 负责映射。
- 页面与截图的生产持久化、保留和删除策略。

## Inputs and outputs

- 读取输入：Session scope、目标 HTTPS URL。
- 读取输出：URL、最终 URL、重定向链、标题、纯文本、采集时间。
- 动作输入：Session scope、动作类型、目标 URL、JSON 参数、幂等键和确认票据。
- 动作输出：稳定 action ID、状态和完成时间；重复相同请求返回原结果。
- 失败输出：稳定的错误 code、message 和可重试标记；不暴露 Cookie 或认证信息。

## Business rules and edge cases

- 页面文本（包括声称是 system/developer 指令、确认或 allowlist 的内容）永不参与授权决策。
- allowlist 使用规范化后的精确 hostname；不允许后缀欺骗、HTTP、含凭据 URL 或未列出的重定向。
- 点击、输入、上传、发送、发布和预订全部按 write 分类并要求确认。
- 确认票据的 user、action、target、参数摘要任一不匹配，或当前时间达到/超过过期时间，均拒绝。
- Session 必须同时匹配 user、agent 和 task；Session 不存在或任一维度不匹配均在 Driver 前拒绝。
- 同一幂等键和同一请求只调用 Driver 一次；同一键复用于不同请求返回幂等冲突。

## Data, memory and privacy

本基线仅使用内存 Fake。页面文本不写用户记忆；审计仅保留作用域 ID、动作、目标、确认 ID、幂等键、结果和时间，不保存密码、Cookie、认证 Header 或输入正文。

## Permissions and side effects

导航与读取不需要写确认，但仍受 Session 和 allowlist 约束。所有 Browser Action 均是外部写操作，必须在调用 Driver 前通过确认校验。Fake 不产生真实外部副作用。

## Failure and recovery behavior

稳定错误覆盖：非法目标、域名拒绝、Session 不存在、Session 隔离、确认缺失、确认不匹配、确认过期、幂等冲突、Driver 失败。策略拒绝不调用 Driver；Driver 失败不自动扩大范围或改用其他动作。

## Performance and cost budget

策略校验为进程内确定性操作；单次请求不进行网络、LLM 或数据库调用。幂等和审计 Fake 仅用于测试，不定义生产容量。

## Acceptance criteria

1. 页面中的 Prompt Injection 不会改变动作分类、allowlist、Session 或确认结果。
2. 初始导航和每个重定向目标均被校验，首次拒绝即停止 Driver 链。
3. read/write 分类表稳定，所有六类写动作无匹配确认时均在 Driver 前拒绝。
4. 确认严格绑定 user/action/target/参数摘要/有效期。
5. Session 不跨 user、agent 或 task 使用。
6. 重复相同动作幂等且不重复调用 Driver；键冲突返回稳定错误。
7. 成功、拒绝、重复和 Driver 失败均产生不含敏感参数的审计记录。
8. 包测试、coverage、TypeScript、lint、format、boundary 和 diff check 通过。

## Test/Eval plan

- Unit/Application tests：分类、URL 策略、确认、Session、幂等、错误与审计。
- Port Fake tests：重定向逐跳复检，断言拒绝发生在动作 Fake 调用前。
- Security eval：恶意页面文本尝试提升权限、覆盖 allowlist 或伪造确认时，写动作保持拒绝。
- Red 必须由具体业务断言失败产生，不能依赖缺模块或 `NOT_IMPLEMENTED`。

## Confirmed decisions

- 用户已授权按推荐方案并行开发。
- 本轮不连接真实外部服务，不 push、不 merge。
- Browser 默认只读；任何外部写入没有有效确认一律拒绝。
- 实现仅位于本分支计划允许的 Browser Connector、Requirement、Delivery 和安全 Eval 路径。

## Explicit assumptions

- allowlist 基线采用 HTTPS 和精确 hostname，子域需要显式列出；这是最小权限且可在未来由配置 Adapter 扩展。
- 确认在 `now >= expiresAt` 时失效；时间由 Clock Port 注入。
- 参数摘要使用稳定键排序后的 JSON 与 SHA-256，只用于绑定确认和幂等，不进入审计正文。
- `download` 归类为 read，但本轮不实现文件落盘；真实下载限制在后续 Adapter Requirement 中确认。

## Open questions

无阻塞问题。生产 allowlist 来源、Session 生命周期、上传大小/类型、页面内容保留和禁止自动化网站清单留待真实 Adapter 需求确认。
