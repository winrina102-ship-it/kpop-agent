# Telegram Connector 实施计划

> 状态：Proposed
> 分支：`codex/telegram-connector`
> 基线：`main@3ce299b`

## 目标

把 Telegram 更新安全地转换为 Gateway 可接受的渠道命令，并把 Agent 响应、进度和确认请求转换回 Telegram 消息，同时保持用户绑定、幂等和审计。

## 边界与模型

- Adapter 模型：Connector Account、External Message Reference、Delivery Attempt、Channel Confirmation。
- Telegram User/Chat 与内部 User/Session 的绑定必须显式且可撤销。
- 每个 Update ID 和发送命令必须幂等，防止重复 Run 或重复消息。
- Telegram 只负责渠道协议，不解释 Travel/Creative 领域规则。
- 外部发送、文件上传和账号绑定属于可审计副作用。

## 范围

包含 Webhook/Update 解析、账号绑定、Agent 选择、消息/附件映射、确认交互、发送重试和错误分类。依赖 Gateway API、Asset Upload Port 和 Secret Provider。暂不包含群组协作、支付、广播营销和业务数据持久化实现。

## TDD 交付步骤

1. 先写签名/Token 校验、重复 Update、跨账号绑定、恶意 Payload、发送重试和确认回调测试，并确认 Red。
2. 建立 Telegram DTO 到渠道命令的纯映射层。
3. 先写 Adapter Contract Test，再实现 Gateway Client、附件上传和消息发送 Ports。
4. 增加 Webhook 集成测试，覆盖乱序、超时、429、删除消息和部分发送失败。
5. 建立端到端沙盒验证流程，但默认不向真实用户发送测试消息。

## 验收标准

- 未绑定或签名无效的更新不会启动 Agent Run。
- 重复 Update ID 最多处理一次，重试不会重复发送成功消息。
- 用户可明确选择 Agent，并看到当前 Session/确认对象。
- 文件类型、大小和访问权限在进入 Artifact Store 前被校验。
- Token 不进入日志，发送和绑定动作具备完整审计记录。

## 实施前门禁

需确认 Bot 类型、Webhook 部署地址、账号绑定流程、群聊是否支持、允许的附件类型/大小、消息长度与分片策略、真实发送确认规则和数据保留期限。
