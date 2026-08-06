# Agent Gateway Baseline 实施计划

> 状态：Proposed
> 分支：`codex/agent-gateway-baseline`
> 基线：`main@3ce299b`

## 目标

建立 Web 与外部渠道访问两个一级 Agent 的受控入口，负责鉴权、路由、限流、请求关联、流式传输和确认校验，但不承担 Travel 或 Creative 的领域推理。

## 边界与职责

- 根据显式 `agentType` 和 Session 所有权路由 Travel/Creative Host。
- 校验身份、Consent、Tool/外部动作确认和 Handoff Token。
- 提供版本化 HTTP API 与 SSE/WebSocket 流。
- 生成 Correlation/Trace ID，执行限流、超时与幂等策略。
- 将 Agent Host 错误映射为稳定的公共错误契约。

Gateway 不拥有领域实体，不直接访问其他上下文内部表，不执行 Prompt 推理，也不把 Telegram 或 Browser SDK 嵌入核心路由。

## TDD 交付步骤

1. 先写 API Contract Test：错误 Agent、跨用户 Session、未确认副作用、重复命令、限流、断流和取消传播，并确认 Red。
2. 定义 Gateway Application Ports 与 Host Client Fake，建立最小路由。
3. 实现鉴权/授权、幂等、超时、错误映射和 Trace 中间件。
4. 增加 SSE/WebSocket 集成测试，验证事件顺序、重连游标和背压行为。
5. 添加 Web 与 Connector Consumer Contract Test，并运行安全拒绝路径测试。

## 验收标准

- 用户只能访问自己的 Session、Run 和 Artifact。
- Travel/Creative 路由明确，任何请求都不会被隐式转交另一 Agent。
- 相同幂等键不会重复启动 Run 或外部动作。
- 断线重连不会重复提交命令，事件可按游标恢复或明确终止。
- 公共 API、错误、审计与 Trace 契约稳定且通过消费者测试。

## 实施前门禁

需确认鉴权协议、API 版本策略、SSE 与 WebSocket 选择、限流/超时目标、事件保留窗口、幂等键范围、部署拓扑和 Connector 是否复用同一公共入口。
