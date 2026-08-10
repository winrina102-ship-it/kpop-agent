# Creative Studio 实施计划

> 状态：Proposed
> 分支：`codex/creative-studio-domain`
> 基线：`main@3ce299b`

## 目标

把用户主题、素材或授权的 Travel Artifact 转换为结构化分镜、多语言本地化和供应商兼容的 Prompt Pack，并安全管理视频生成任务状态。

## 领域模型与不变量

- 聚合：`CreativeProject`、`Storyboard`、`VideoJob`。
- 实体/值对象：Creative Brief、Shot、Duration、Localization、Prompt Pack、Provider Capability。
- 领域事件：`StoryboardCreated`、`PromptPackPrepared`、`VideoJobRequested`、`VideoJobCancelled`。
- 镜头时长与总时长必须确定性校验；本地化不能静默改变关键事实。
- 视频提交必须有幂等键，避免重复计费。
- 外部提交、重试和取消必须经过权限与所需确认，并留下审计记录。

## 范围

包含 Brief、Storyboard、Localization、Prompt Pack 与 VideoJob 生命周期，以及对应 Application Ports。暂不包含具体视频供应商、队列、对象存储实现和 Web 编辑器。

## TDD 交付步骤

1. 先写镜头时长、素材引用、语言覆盖、幂等提交、非法状态转换和取消权限测试。
2. 实现 Storyboard 与 VideoJob 聚合。
3. 先写 Application Test，再实现生成分镜、审核本地化、准备 Prompt Pack、请求/查询/取消视频任务用例。
4. 定义 Model、Localization、Video Provider、Artifact Store 与 Audit Ports。
5. 增加 KPopAgentBench 场景 Eval，分别评估连续性、本地化和供应商兼容性。

## 验收标准

- Storyboard 输出通过 Schema、时长和素材引用校验。
- 中/韩/英本地化保持已锁定名称、地点和品牌术语。
- Prompt Pack 明确供应商、版本、参数和不支持能力。
- 相同幂等键最多产生一个外部 VideoJob。
- 未确认的提交或取消请求被拒绝并审计。

## 实施前门禁

需确认首批视频供应商、支持语言、默认时长/画幅、内容安全策略、人工修订流程、付费确认点、重试上限和资产保留期限。
