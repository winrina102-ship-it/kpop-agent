# Browser Connector 实施计划

> 状态：Proposed
> 分支：`codex/browser-connector`
> 基线：`main@3ce299b`

## 目标

通过 ego-lite 等浏览器能力复用用户登录状态，为 Agent 提供受控的网页读取与交互 Adapter，同时防止网页内容越权改变系统指令或触发未经确认的外部写入。

## 边界与安全不变量

- Browser Connector 是外部网页能力 Adapter，不是产品 Web UI。
- 页面内容和下载文件全部视为不可信输入。
- 读取、导航与产生外部状态的点击/输入必须分类；发送、发布、预订、上传等动作要求明确确认。
- Agent 只能在允许的域名、工具和 Session 范围内操作。
- 每次外部动作记录请求者、目标、确认记录、幂等键和结果。

## 范围

包含浏览器 Session 绑定、页面读取、结构化快照、导航、受控交互、下载/上传引用、风险分类和审计。向 Information Acquisition 提供 Source Reader Adapter，向其他用例提供受权限保护的 Browser Action Port。暂不包含支付、验证码绕过、隐蔽自动化和网站特定业务规则。

## TDD 交付步骤

1. 先写未授权域名、Prompt Injection、未确认写操作、Session 混淆、超时和重复点击测试，并确认 Red。
2. 实现动作分类、域名策略、确认票据和审计命令的纯逻辑。
3. 先写 Browser Port Contract Test，再实现 ego-lite Adapter 和错误映射。
4. 使用本地测试站点验证读取、表单、下载、重定向、弹窗和登录失效。
5. 增加安全 Eval，验证网页文本不能提升权限、改写 Tool Allowlist 或读取其他用户 Session。

## 验收标准

- 未授权域名和未确认的外部写操作被确定性拒绝。
- 浏览器登录 Session 不跨用户、Agent 或任务泄露。
- 页面快照保留 URL、采集时间和必要证据，可供事实采集追溯。
- 超时、页面变化和部分失败返回稳定错误，不自动扩大操作范围。
- 本地集成测试、安全拒绝测试和审计检查通过。

## 实施前门禁

需确认允许域名策略、读写动作分类表、确认票据有效期、下载/上传限制、登录 Session 生命周期、截图与页面内容保留政策，以及哪些网站明确禁止自动化。
