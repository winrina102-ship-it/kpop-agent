# Trip Planning 实施计划

> 状态：Proposed
> 分支：`codex/trip-planning-domain`
> 基线：`main@3ce299b`

## 目标

针对已核验演唱会，在预算、时间、时区、币种和用户约束内生成可比较的住宿、交通与美食方案，并在事实变化时可解释地刷新攻略。

## 领域模型与不变量

- 聚合：`TripPlan`、`TripGuideRevision`。
- 实体/值对象：Stay Option、Transit Option、Food Option、Money、Time Window、Constraint、Comparison Score。
- 领域事件：`TripPlanCreated`、`TripGuideRefreshed`、`TripConstraintViolated`。
- 未核验 Concert 不得创建完整 TripPlan。
- 每个模块至少两个可比较方案；价格必须包含币种、采集时间和适用条件。
- 预算、汇率、时间、距离和排序由确定性代码计算。
- 本上下文提供链接，但不预订、不支付。

## 范围

包含约束建模、候选方案归一化、预算计算、比较、组合、版本差异和刷新用例。依赖 Concert Facts、Fan Profile Projection 和外部选项查询 Ports。暂不包含供应商 Adapter、地图 UI、支付或票务交易。

## TDD 交付步骤

1. 先写未核验活动拒绝、币种转换、跨时区、预算超限、少于两个方案和刷新差异测试。
2. 实现 Money、Time Window、Constraint 与 TripPlan 聚合。
3. 先写 Application Test，再实现生成、比较、刷新和导出用例。
4. 定义 Hotel/Transit/Food/FX/Distance Ports，使用固定 Fixture Fake。
5. 增加单 Agent 业务 Eval；Subagent 编排留给后续独立任务和消融评测。

## 验收标准

- 三个模块均至少返回两个满足或明确标记违反约束的方案。
- 总预算和分项预算可重复计算，舍入与汇率时间明确。
- 活动取消/延期后刷新结果突出显示变化和失效方案。
- 不发生预订、支付或其他未经确认的外部写入。
- 冻结 Fixture 下计算、排序和引用结果稳定。

## 实施前门禁

需确认默认币种与时区、预算容差、方案排序权重、无足够候选时的降级行为、刷新触发方式、价格 TTL 和用户确认 UX。
