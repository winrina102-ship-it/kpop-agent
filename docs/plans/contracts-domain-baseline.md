# Shared Domain Contracts 实施计划

> 状态：Proposed
> 分支：`codex/contracts-domain-baseline`
> 基线：`main@3ce299b`

## 目标

建立各限界上下文之间稳定、版本化的交换契约，使 Travel、Creative、Workspace、Gateway 和 Connector 只共享消息与值对象，不共享内部实体或基础设施类型。

## 范围

- 建立 `packages/domain-contracts` 的最小 TypeScript 包结构。
- 定义 `ArtifactEnvelope`、`HandoffEnvelope`、Evidence、Consent Context、领域事件元数据及错误契约。
- 为 Concert Facts、Trip Guide、Storyboard、Prompt Pack 和 Verification Report 定义首批版本化 Schema。
- 约定 `schemaVersion`、ID、时间、币种、语言和来源等跨上下文值的表示方式。
- 提供运行时 Schema 校验、兼容性策略和契约示例。

不包含任何上下文内部实体、数据库表、Pi/MCP DTO、HTTP 路由或供应商响应模型。

## 边界与依赖

该包是共享内核，不是新的业务限界上下文。它不得依赖任何 `apps/*`、数据库、队列、Web 框架或供应商 SDK。各上下文通过发布契约版本消费它，破坏性变更必须创建新版本并给出迁移说明。

## TDD 交付步骤

1. 先创建契约兼容性测试，覆盖未知版本、缺失来源、非法时间/币种及越权 Handoff，并确认 Red。
2. 建立最小包结构与 Schema，使首批契约测试通过。
3. 增加 JSON 往返、向后兼容、错误序列化和 Fixture 测试。
4. 添加依赖边界检查，阻止基础设施类型进入共享契约。
5. 生成契约文档和示例，运行受影响的完整质量门。

## 验收标准

- 所有跨上下文消息包含 `schemaVersion`、稳定 ID、生产者、Run、创建时间和必要证据。
- 未授权或 Schema 不合法的 Handoff 被确定性拒绝。
- v1 Fixture 可被所有目标消费者独立解析。
- 包不依赖 Pi、MCP、数据库、队列或 Web 框架。
- 兼容性测试、类型检查和文档示例验证通过。

## 实施前门禁

需确认首批 Artifact 清单、版本策略、时间格式、ID 方案、错误码所有权，以及哪些字段可在 Travel 与 Creative 之间传递。未确认前只允许完善 Requirement Brief 和失败测试设计。
