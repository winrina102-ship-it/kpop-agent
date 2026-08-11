# Identity & Fan Profile 实施计划

> 状态：Proposed
> 分支：`codex/identity-fan-profile-domain`
> 基线：`main@3ce299b`

## 目标

提供用户身份、K-pop 偏好、授权和隐私策略的业务真相，保证 Travel 与 Creative 可以个性化服务，但不能隐式跨用户、跨 Agent 或跨隐私范围共享数据。

## 领域模型与不变量

- 聚合：`User`、`FanProfile`、`ConsentGrant`。
- 值对象：Artist Preference、Locale、Home Region、Budget Preference、Privacy Scope。
- 领域事件：`FanPreferenceChanged`、`ConsentGranted`、`ConsentRevoked`。
- 私有偏好默认仅对所属 Agent 可见；进入 shared scope 必须有显式授权。
- 撤销授权后不得继续产生新的共享读取或写入。
- 权限判断、范围合并和状态转换必须由确定性代码完成。

## 范围

包含领域模型、用例、Repository/Clock/Consent Audit Ports，以及面向其他上下文的只读 Profile Projection。暂不包含登录供应商集成、UI、MemoryLake Adapter、数据库实现和真实数据迁移。

## TDD 交付步骤

1. 为跨用户隔离、跨 Agent 隔离、授权授予/撤销、重复命令和非法范围先写领域测试并确认 Red。
2. 实现最小聚合和值对象，使领域测试通过。
3. 先写 Application Test，再实现读取偏好、更新偏好、授予和撤销 Consent 的用例。
4. 为 Port 建立 Fake，验证审计、幂等和并发版本冲突。
5. 增加 Profile Projection 与共享契约的兼容测试。

## 验收标准

- 跨用户和未授权跨 Agent 数据泄露测试为零。
- Consent 的授予、拒绝、撤销和过期行为可重复验证并有审计事件。
- 领域层不依赖 MemoryLake、数据库、Web 或 Agent Runtime。
- 相同幂等键不会重复产生授权或偏好变更。
- Travel/Creative 只能获得当前任务所需的最小 Projection。

## 实施前门禁

需确认用户身份来源、未成年人策略、Consent 有效期、shared scope 字段白名单、数据保留/删除规则和默认语言。登录与持久化供应商不属于本分支。
