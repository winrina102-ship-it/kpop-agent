# Fan & Discovery 实施计划

> 状态：Proposed
> 分支：`codex/fan-discovery-domain`
> 基线：`main@3ce299b`

## 目标

围绕艺人、组合、成员、资讯和演唱会建立 K-pop 发现模型，根据用户偏好返回可解释、可追溯且状态明确的推荐结果。

## 领域模型与不变量

- 聚合：`ArtistCatalog`、`Concert`、`DiscoveryFeed`。
- 实体/值对象：Artist、Group、Member、Concert Schedule、Venue、Sale Phase、Discovery Reason。
- 领域事件：`ConcertDiscovered`、`ConcertStatusChanged`、`DiscoveryFeedGenerated`。
- Concert 状态只能按合法状态机转换；取消或延期不能被旧观察覆盖。
- 推荐理由必须能追溯到用户偏好或已核验事实。
- 未核验演唱会可展示不确定性，但不能触发完整旅行攻略。

## 范围

包含目录归一化、演唱会生命周期、个性化发现和查询用例。依赖 Identity 的最小 Profile Projection 与 Information Acquisition 的 verified Fact Projection。暂不包含网页采集、购票、行程规划和 UI。

## TDD 交付步骤

1. 先写艺人别名归一化、成员归属、演唱会状态转换、重复活动合并和不确定信息展示测试。
2. 实现 Catalog 与 Concert 聚合，使领域测试通过。
3. 先写 Application Test，再实现发现、筛选、排序和状态刷新用例。
4. 建立 Profile、Verified Facts 和 Catalog Repository Ports 的 Fake。
5. 增加 Discovery Scenario Eval，验证相关性、来源覆盖和错误推荐率。

## 验收标准

- 同一活动的多来源观察被归一为稳定 Concert ID，并保留证据链接。
- 官宣、预售、开售、售罄、取消、延期和传闻状态可区分。
- 推荐结果提供来源、采集时间及个性化理由。
- 未核验事实不会发布可规划标记。
- 领域层不依赖搜索、浏览器、数据库或 Agent SDK。

## 实施前门禁

需确认艺人/活动身份匹配规则、推荐排序目标、地区和年龄限制、状态转换矩阵，以及“最新资讯”的时间窗口与最大结果数。
