# Information Acquisition 实施计划

> 状态：Proposed
> 分支：`codex/information-acquisition-domain`
> 基线：`main@3ce299b`

## 目标

建立可追溯的外部事实采集与核验能力，为资讯、演唱会和旅行规划提供带来源、采集时间、置信度及冲突状态的事实，而不是把网页文本直接当作业务真相。

## 领域模型与不变量

- 聚合：`FactObservation`、`VerificationCase`。
- 实体/值对象：Source、Evidence、ObservedFact、Freshness、Confidence、Conflict Set。
- 领域事件：`FactObserved`、`FactConflictDetected`、`FactVerified`、`FactExpired`。
- 每项时效性事实必须带来源和 `observedAt`。
- 推测不能升级为已核验事实；取消/延期证据优先级高于旧开售状态。
- 事实归并、时效判断和冲突分类使用确定性规则。

## 范围

包含来源分级、观察记录、冲突检测、核验决策和事实查询 Ports。暂不包含具体浏览器、搜索、票务或社交平台 Adapter，也不拥有 Artist、Concert 或 TripPlan 聚合。

## TDD 交付步骤

1. 为缺失来源、过期事实、相互冲突状态、重复观察和来源优先级创建失败测试。
2. 实现 Observation 与 Verification 领域规则。
3. 先写 Application Test，再实现记录观察、检测冲突、核验和查询用例。
4. 定义 Source Reader、Evidence Store、Clock Ports 及契约 Fixture。
5. 用冻结来源快照建立可复现 Eval，验证引用覆盖率和状态准确性。

## 验收标准

- 无来源或无采集时间的时效性事实不能进入 verified 状态。
- 相同事实重复采集保持幂等并保留证据历史。
- 冲突输出包含参与证据和可解释的决策原因。
- 下游只通过稳定 Fact Projection 消费核验结果。
- 冻结 Fixture 的状态合并、时效和引用测试通过。

## 实施前门禁

需确认可信来源分级、各类事实 TTL、冲突裁决矩阵、传闻展示规则和人工复核入口。实时供应商选择及抓取成本预算另立 Adapter 需求。
