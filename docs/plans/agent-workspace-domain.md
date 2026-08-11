# Agent Workspace 实施计划

> 状态：Proposed
> 分支：`codex/agent-workspace-domain`
> 基线：`main@3ce299b`

## 目标

管理 Travel 与 Creative 两个一级 Agent 的 Session、Run、Artifact、Subagent Run 和显式 Handoff，保证二者可独立运行且不会隐式共享私有上下文。

## 领域模型与不变量

- 聚合：`AgentSession`、`AgentRun`、`HandoffRequest`。
- 实体/值对象：Agent Type、Run State、Artifact Reference、Execution Budget、Confirmation Record。
- 领域事件：`AgentSessionStarted`、`AgentRunCompleted`、`HandoffConfirmed`、`HandoffRejected`。
- Travel 与 Creative 使用独立 Session；Web 切换不能销毁另一 Session。
- Subagent 深度最多 1、默认无记忆写入和外部副作用权限。
- 一级 Agent 是最终业务状态唯一写入者。
- Handoff 只能传递用户确认的最小 Artifact。

## 范围

包含 Session/Run 状态机、Artifact 引用、复杂度策略、Subagent 权限包络和 Handoff 用例。定义 AgentRuntime、Subagent、Artifact Store、Memory 与 Audit Ports，但不实现 Pi、MemoryLake、BullMQ、数据库或网络传输 Adapter。

## TDD 交付步骤

1. 先写双 Session 隔离、非法 Run 转换、取消传播、Subagent 上限、权限拒绝和 Handoff Consent 测试。
2. 实现 Session、Run 与 Handoff 聚合。
3. 先写 Application Test，再实现启动/恢复/取消 Run、登记 Artifact 和确认 Handoff 用例。
4. 建立各 Port Fake，验证超时、幂等、部分失败与恢复。
5. 增加编排测试和单/多 Agent 消融 Eval 入口，但不预设多 Agent 一定优于单 Agent。

## 验收标准

- 两个一级 Agent 可独立创建、恢复和关闭 Session。
- 未授权 Artifact、记忆和 Tool 不会进入 Subagent 输入。
- 并发、深度、轮数、超时和成本预算由代码强制。
- Handoff 在确认前不产生目标 Agent Run。
- 所有状态变化有 Trace/Audit 关联，重复命令保持幂等。

## 实施前门禁

需确认 Session 保留期、Run 状态机、取消语义、复杂度阈值、预算默认值、Handoff 确认 UX、Artifact 可见范围和故障恢复目标。
