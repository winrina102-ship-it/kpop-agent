# K-pop Agent Workspace 开发规范

> 状态：Draft / 团队协作基线
> 更新时间：2026-08-06
> 适用范围：人类开发者、Codex、Claude Code、Pi Agent 和 CI Worker

## 1. 目的

本规范定义项目的日常开发方式，重点保证：

- 并行开发互不覆盖；
- 每项改动可追踪、可测试、可回滚；
- DDD 边界不会被框架和基础设施侵蚀；
- Agent、Skills、Tools 和 Subagent 的行为可评测；
- 用户数据、记忆和外部副作用受到强制保护。

规范分为“已确认规则”和“待团队确认建议”。已确认规则必须遵守；待确认建议可以在开始对应实现前调整。

## 2. 已确认规则

### 2.1 Git Worktree 是默认开发方式

首个基线提交完成后，所有功能开发、修复、重构和实验都必须在独立 worktree 中进行。

基本原则：

```text
一个任务 = 一个分支 = 一个 worktree = 一个明确负责人
```

主工作目录 `kpop-workspace` 是控制平面，仅用于：

- 查看整体状态；
- 创建和管理 worktree；
- 审阅差异；
- 合并已经验证的分支；
- 维护仓库级文档和集成状态。

除首次 bootstrap 外，不直接在 `main` 中实现产品功能。

### 2.2 Worktree 命名

Codex 创建的分支统一使用：

```text
codex/<scope>-<short-description>
```

建议示例：

```text
codex/travel-concert-domain
codex/memorylake-mcp-adapter
codex/creative-storyboard
codex/evals-travel-baseline
codex/fix-video-job-idempotency
```

Worktree 目录使用分支去掉 `codex/` 后的名称：

```text
../kpop-workspace-worktrees/<scope>-<short-description>
```

例如：

```text
branch:   codex/travel-concert-domain
worktree: ../kpop-workspace-worktrees/travel-concert-domain
```

名称必须表达业务范围，不使用 `test1`、`tmp`、`new-feature` 等模糊名称。

### 2.3 创建 Worktree 的标准流程

在主工作目录中先执行只读检查：

```bash
git status --short --branch
git worktree list
git branch --list 'codex/*'
```

确认目标分支和目录不存在后：

```bash
git worktree add \
  ../kpop-workspace-worktrees/travel-concert-domain \
  -b codex/travel-concert-domain \
  main
```

然后进入新 worktree 再执行安装、测试和编辑。

创建前必须满足：

- `main` 已存在首个 commit；
- 基线分支明确；
- 目标分支不存在；
- 目标目录不存在或为空；
- 不会覆盖其他开发者的工作；
- 当前任务范围清晰。

### 2.4 Worktree 隔离规则

- 不在两个 worktree 中检出同一分支；
- 不让两个 Agent 同时修改同一业务模块，除非任务明确拆分且文件所有权不重叠；
- 不在其他任务的 worktree 中顺手修复无关问题；
- 发现无关缺陷时记录为独立任务，在新的 worktree 中处理；
- 每个 worktree 使用自己的构建输出、临时文件和进程；
- 共享 PostgreSQL/Redis 开发实例时，测试必须使用独立 database/schema、queue prefix 或 run namespace；
- 不把 `.env`、凭据、供应商 Token 提交到 Git；
- 不使用 worktree 作为长期文件存储，用户媒体和测试 Artifact 应进入指定 AssetStore/fixture 目录。

### 2.5 Worktree 收尾

交付前在对应 worktree 中：

```bash
git status --short
git diff --check
```

并完成所有受影响的质量门。确认改动已经合并或不再需要后，才能从主工作目录移除 worktree：

```bash
git worktree remove ../kpop-workspace-worktrees/travel-concert-domain
git worktree prune
```

约束：

- Worktree 有未提交变更时不得强制移除；
- 不自动删除未合并分支；
- 不使用 `rm -rf` 删除 worktree；
- 不使用 `git worktree remove --force`，除非用户明确确认并已验证内容可丢弃；
- 分支删除和远程清理是独立动作，不能因移除 worktree 自动推断授权。

### 2.6 Bootstrap 例外

当前仓库在制定本规范时还没有首个 commit。Git 无法从未出生的 `main` 创建正常链接 worktree，因此允许在主目录完成以下一次性工作：

- 初始架构文档；
- 根 `AGENTS.md`；
- 最小仓库脚手架；
- 首个基线提交所需的非业务配置。

首个 commit 创建后，bootstrap 例外立即结束。

## 3. 分支与提交规范

### 3.1 分支范围

一个分支只解决一个可说明、可验证的任务。以下内容应拆分：

- 无关的重构与功能；
- 两个独立限界上下文的大规模修改；
- 供应商接入与领域逻辑重写；
- 基础设施升级与业务功能。

如果一个任务必须跨上下文，先定义共享契约，再分别实现 Adapter 或 Application Service。

### 3.2 Commit 原则

- Commit 必须保持意图单一；
- 不提交无法通过相关测试的中间状态；
- 不混入格式化整个仓库等无关变更；
- 不改写或 squash 他人的 commit，除非得到明确授权；
- 不直接向 `main` 推送实现 commit；
- 是否提交、推送或创建 PR 服从当前用户任务授权。

推荐 Conventional Commits：

```text
feat(travel): add concert fact verification
fix(video): prevent duplicate provider submissions
test(memory): cover cross-agent isolation
refactor(pi-bridge): extract subagent event parser
docs(architecture): record handoff policy
```

### 3.3 合并前要求

- 分支已经与目标基线完成必要同步；
- 没有未解释的冲突或生成文件；
- 受影响测试和 Evals 已通过；
- 数据库迁移具备向前和回滚说明；
- 新增外部动作具备权限、审计和幂等策略；
- 新增配置提供示例但不包含秘密；
- 文档与实际契约一致。

## 4. 需求澄清与创建规范

### 4.1 需求澄清门

每个需求在创建任务、测试或 worktree 之前，都应尽可能与用户确认完整细节。未经澄清的需求不能直接进入实现。

标准流程：

```text
用户提出需求
    ↓
复述目标与业务价值
    ↓
识别已知信息、歧义和风险
    ↓
集中确认关键细节
    ↓
形成 Requirement Brief + 验收标准 + 非目标
    ↓
创建任务分支/worktree
    ↓
进入 TDD Red 阶段
```

### 4.2 必须尽量确认的内容

每个 Requirement Brief 至少检查：

| 类别 | 需要确认的问题 |
|---|---|
| 目标 | 用户最终希望看到或完成什么，业务价值是什么 |
| 用户与场景 | 谁使用、从哪个入口使用、发生在什么上下文 |
| 范围 | 必须包含什么，可以推迟什么 |
| 非目标 | 本次明确不做什么，避免隐式扩张 |
| 输入 | 数据来源、格式、语言、大小、空值和非法值 |
| 输出 | 内容、结构、排序、展示、下载或持久化要求 |
| 交互 | 页面状态、加载、取消、重试、确认和错误提示 |
| 业务规则 | 状态转换、优先级、预算、时区、币种和冲突策略 |
| 数据 | 保存位置、保留时间、删除、版本、共享和隐私范围 |
| 权限 | 谁能读写，哪些动作需要用户确认 |
| 外部副作用 | 消息、上传、视频生成、付费、预订和幂等要求 |
| 失败行为 | 超时、供应商失败、部分成功、降级和恢复方式 |
| 性能 | 延迟、并发、成本、文件大小和调用次数预算 |
| 兼容性 | API/Schema 版本、迁移和已有行为是否必须保持 |
| 可观测性 | 需要记录哪些日志、指标、Trace 和审计信息 |
| 验收 | 可自动验证的成功条件和必须覆盖的边界场景 |

不适用的项目应标记为“不适用”，不能因为没有讨论而默认遗漏。

### 4.3 澄清问题的沟通方式

- 先复述当前理解，让用户可以快速纠正方向；
- 将相关问题合并成一轮，避免逐个问题反复打断；
- 优先询问会改变架构、数据、安全、成本、UX 或验收结果的问题；
- 提供推荐选项时说明影响和取舍；
- 不用技术术语代替产品问题；
- 用户已经明确回答过的内容不重复询问；
- 需求变化时更新 Requirement Brief，而不是依赖聊天记忆；
- 发现新歧义时暂停受影响的实现部分，未受影响工作可以继续。

### 4.4 假设与阻塞规则

可以自行记录并采用的假设必须同时满足：

- 不改变用户可观察行为；
- 不扩大数据或权限范围；
- 不产生新增费用或外部副作用；
- 不改变公共 API/Schema；
- 容易撤销；
- 不影响验收标准。

任何涉及以下内容的歧义都必须先询问用户：

- 产品范围或核心流程；
- 用户数据、记忆共享或隐私；
- 真实付费、预订、消息发送和外部写入；
- 破坏性操作或不可逆迁移；
- 公共 API 和数据库兼容性；
- 明显不同的 UX 方案；
- 可能显著增加成本、延迟或运维复杂度的方案；
- 无法从现有验收标准判断对错的行为。

“尽量确认每个细节”不等于对无关实现细节逐项索取批准。变量命名、私有函数拆分等不影响契约的局部选择由开发者负责，并在必要时记录。

### 4.5 Requirement Brief 模板

```markdown
# Requirement: <名称>

## Goal

## User scenario

## In scope

## Out of scope

## Inputs and outputs

## Business rules and edge cases

## Data, memory and privacy

## Permissions and side effects

## Failure and recovery behavior

## Performance and cost budget

## Acceptance criteria

## Test/Eval plan

## Confirmed decisions

## Explicit assumptions

## Open questions
```

Requirement Brief 建议保存在：

```text
docs/requirements/<requirement-id>-<short-name>.md
```

只有关键问题已确认、验收标准可测试、Open Questions 不阻塞实现后，需求才能进入 `Ready for TDD` 状态。

## 5. TDD 规范

每次提出可实现的需求，都必须先使用 TDD 思考和执行。所有产品代码遵循：

```text
Red → Green → Refactor
```

强制顺序：

```text
需求与验收标准
    ↓
选择测试层级
    ↓
先创建测试或 Eval
    ↓
执行并确认因预期原因失败（Red）
    ↓
修改产品实现（Green）
    ↓
重构并运行完整受影响测试（Refactor）
```

禁止先修改产品实现，再补写一个会通过的测试。开发交付记录必须能证明 Red 阶段确实发生过，例如保留测试命令和关键失败原因。

开始实现前必须先回答：

- 用户可观察到的预期行为是什么；
- 哪些输入、边界和失败场景必须覆盖；
- 应该使用 Unit、Contract、Integration、E2E 还是 Agent Eval；
- 如何证明测试失败是因为能力尚未实现，而不是环境故障；
- 完成后需要运行哪些回归测试。

### 5.1 Red

在修改实现前，先创建能够稳定失败的测试或 Eval：

- 领域规则：Domain Unit Test；
- API/Tool Schema：Contract Test；
- Adapter 行为：Integration Test；
- Agent/Skill 行为：Scenario Eval；
- 线上缺陷：Regression Test。

Red 阶段要确认测试因预期原因失败，而不是环境、拼写或无效 Fixture。

### 5.2 Green

- 只实现使当前测试通过的最小改动；
- 不在 Green 阶段顺便进行大规模重构；
- 优先修复领域模型，而不是在测试中绕过不变量；
- 外部服务使用契约 Fake/Stub，不能让普通单元测试依赖实时网络。

### 5.3 Refactor

- 测试保持绿色；
- 删除重复逻辑；
- 改善命名和边界；
- 检查依赖方向；
- 运行完整受影响测试集。

### 5.4 Agent 行为的 TDD

概率性 Agent 不能只靠字符串相等测试。每次新增或修改 Skill、Prompt、Tool 选择和 Subagent 策略时：

1. 先在 `KPopAgentBench` 增加失败案例；
2. 定义确定性字段和 Rubric；
3. 修改 Skill/Prompt/编排；
4. 多次运行并记录方差；
5. 与当前基线比较成功率、成本和延迟；
6. 只有整体收益满足门槛才替换默认路径。

### 5.5 不同需求类型的测试入口

| 需求类型 | 实现前必须先创建或更新 |
|---|---|
| 领域规则 | Domain Unit Test |
| Application Use Case | Application Test，使用 Port Fake |
| Tool | Schema/Contract Test 和错误、权限、幂等测试 |
| Infrastructure Adapter | Integration Test 或供应商 Contract Fixture |
| HTTP/WebSocket API | API Contract/Integration Test |
| Web 交互 | Component Test，关键流程补 E2E |
| Skill/Prompt | `KPopAgentBench` Scenario Eval |
| Subagent 编排 | Orchestration Test + 单/多 Agent 消融 Eval |
| 缺陷修复 | 能稳定复现缺陷的 Regression Test |
| 数据库迁移 | Migration Up/Compatibility Test |
| 安全或权限 | 先写拒绝路径和越权测试 |

### 5.6 允许的例外

以下工作不要求创建“失败的产品测试”：

- 纯文档；
- 纯计划和调研；
- 仓库级说明或开发规范；
- 不改变行为的格式化；
- 尚未进入实现阶段的架构决策记录。

这些工作仍必须先定义验收方式，例如 Markdown 格式检查、链接检查、文档章节清单或人工审阅清单。

如果某项产品行为确实无法合理自动化测试，必须在实现前记录：

- 无法自动化的具体原因；
- 可复现的人工验证步骤；
- 风险范围；
- 将来补充自动化测试的触发条件。

“时间不够”“改动很小”“看起来明显”不能作为跳过测试的理由。

## 6. DDD 与依赖方向

### 6.1 分层

```text
Domain
  ↑
Application
  ↑
Ports
  ↑
Adapters / Infrastructure / Delivery
```

依赖只能指向更内层。

### 6.2 Domain 层禁止依赖

Domain 不得直接导入：

- Pi SDK/CLI/RPC；
- MemoryLake MCP/REST SDK；
- PostgreSQL ORM；
- Redis/BullMQ；
- Web 框架；
- Telegram/浏览器 SDK；
- 视频供应商 SDK；
- 对象存储 SDK。

Domain 使用实体、值对象、领域服务、领域事件和纯 TypeScript 契约。

### 6.3 Application 层

Application 负责：

- 用例编排；
- 事务边界；
- 权限和 Consent；
- Port 调用；
- Artifact/Handoff；
- 一级 Agent 与 Subagent 的业务策略。

Application 不直接解析供应商响应，也不把第三方 DTO 暴露给 Domain。

### 6.4 Adapter 层

Adapter 负责：

- 供应商认证和协议；
- DTO 与领域类型转换；
- 超时、重试和限流；
- 错误分类；
- 日志和 Trace；
- 幂等键传递；
- 供应商特性隔离。

### 6.5 跨上下文协作

- Travel 与 Creative 不直接访问对方数据库表；
- 跨 Agent 使用版本化 `HandoffEnvelope` 和 Artifact；
- 共享类型放入 `domain-contracts`，不共享内部实体实现；
- 领域事件使用过去时命名，例如 `ConcertFactsVerified`；
- 外部事件和命令必须包含 `schemaVersion`；
- 破坏性 Schema 变更必须提供迁移策略。

## 7. Agent、Skills、Tools 与 Subagent 规范

### 7.1 一级 Agent

Travel Agent 和 Creative Agent 是独立应用边界：

- 独立入口、Session、配置和部署；
- 独立 Tool Allowlist；
- 独立 MemoryLake Project Token；
- 一级 Agent 对最终响应和业务状态负责；
- Web 切换不能隐式共享私有上下文。

### 7.2 Skills

- Skill 表达领域知识、SOP、模板和推理工作流；
- Skill 不作为权限或安全控制；
- Skill 描述必须说明适用和不适用场景；
- Skill 内容变更必须增加或更新 Scenario Eval；
- 不在多个 Skill 中复制同一核心规则；
- 需要实时数据或副作用的能力必须通过 Tool 实现。

### 7.3 Tools

每个 Tool 必须定义：

- 稳定名称和职责；
- 输入/输出 Schema；
- 超时；
- 错误类型；
- 是否只读；
- 所需权限；
- 是否需要用户确认；
- 是否具有副作用；
- 幂等策略；
- 审计字段；
- 契约测试。

工具名称应表达一个可执行动作，例如 `search_concerts`、`calculate_trip_cost`、`submit_video_job`，不能使用 `do_everything` 一类宽泛命名。

### 7.4 Subagent

- 只用于边界明确、高噪声、可并行或需要独立审查的工作；
- 简单 Tool Call、确定性计算和状态机不得改成 Subagent；
- POC 最大嵌套深度为 1；
- Subagent 默认不能写 MemoryLake；
- Subagent 默认不能执行外部副作用；
- Subagent 必须使用 Tool Allowlist；
- 输入输出必须是版本化 Schema；
- 父 Agent 是唯一最终状态写入者；
- 新增 Subagent 必须提供相对单 Agent 的消融 Eval；
- 并发数、最大轮数、超时和成本预算必须由代码强制。

## 8. 数据、记忆和隐私规范

### 8.1 数据归属

- PostgreSQL：业务事实、事务状态和审计；
- MemoryLake：跨 Session 用户记忆；
- Redis/BullMQ：短期队列和异步执行；
- AssetStore/S3：大型文件和媒体；
- Git：代码、文档、Schema 和非敏感 Fixture。

不得因为接入方便而在多个系统重复保存完整敏感数据。

### 8.2 MemoryLake

- Travel、Creative、Shared Project 使用不同 project-scoped token；
- 私有记忆默认不跨 Agent；
- Shared 写入必须有用户 Consent；
- Subagent 只接收任务所需的最小记忆摘要；
- 记忆写入包含来源、时间、Agent 和 Session；
- 冲突记忆必须经过检测和策略处理；
- 删除、撤销和导出行为必须可审计。

### 8.3 个人数据与日志

- 不把 Token、Cookie、密码和完整认证 Header 写入日志；
- 用户文件使用不可预测 ID 和授权检查；
- 测试 Fixture 使用合成数据或脱敏快照；
- Trace 中保存必要元数据，不保存无界完整对话；
- 数据保留期限和删除流程在生产前必须明确。

## 9. 外部副作用与幂等性

以下动作默认需要用户确认：

- 发送消息；
- 发布内容；
- 上传到第三方；
- 创建付费视频任务；
- 预订、购买或支付；
- 跨 Agent 共享私人 Artifact；
- 写入具有长期影响的外部系统。

POC 不执行真实支付。

每个可能重复计费或重复写入的请求必须包含幂等键：

```text
idempotencyKey = userId + operation + logicalResourceId + version
```

重试前必须查询已有状态，不能盲目重复提交。

## 10. TypeScript 代码规范

- 开启 `strict`；
- 禁止无理由使用 `any`，边界输入先视为 `unknown` 并验证；
- 公共 Port、DTO、Artifact 和事件必须显式声明类型；
- 供应商 DTO 不得穿透 Adapter；
- 时间统一使用带时区的 ISO 8601 字符串或明确的值对象；
- 金额使用整数最小货币单位或可靠 Decimal 类型，不能使用裸浮点进行结算；
- ID 使用品牌化类型或明确值对象，避免混用 `UserId`、`RunId`、`ArtifactId`；
- 错误使用可分类的 Domain/Application/Infrastructure Error；
- 业务状态使用显式状态机，不依赖散落布尔字段；
- 公共函数优先小而明确，复杂流程由 Application Use Case 编排；
- 注释解释“为什么”，代码和类型表达“是什么”。

具体 Formatter、Linter 和包管理器在仓库脚手架阶段确认后写入本规范，命令以根 `package.json` 为准。

## 11. 测试隔离和命名

- Unit Test 不访问网络、真实数据库和真实时间；
- Integration Test 使用独立命名空间并可重复清理；
- 测试名称描述业务行为，而不是实现函数；
- 测试遵循 Arrange/Act/Assert 或 Given/When/Then；
- 时间、随机数、ID 和供应商响应通过可注入 Port 控制；
- 不通过提高重试次数掩盖 Flaky Test；
- 发现 Flaky Test 必须先隔离原因，再恢复质量门；
- Snapshot 只用于稳定结构，不能替代关键业务断言；
- 实时 Canary 不进入每次本地快速测试，但必须有计划任务和报告。

## 12. MDD 指标门禁与 Git Hooks

### 12.1 MDD 定义

本项目中的 MDD 指 Metrics-Driven Development（指标驱动开发）。MDD 不是用覆盖率替代业务正确性，而是要求每次代码交付提供一组可重复测量的质量证据。

MDD 检查至少覆盖：

- 编译和类型安全；
- Formatter/Linter；
- Unit、Application、Contract 和 Integration Tests；
- 代码覆盖率；
- 变更代码覆盖率；
- Agent/Skill 确定性 Smoke Evals；
- 安全、权限、隔离和幂等硬门槛；
- 与已保存基线相比的质量回归；
- Flaky Test 和跳过测试数量。

MDD 通过后才能进入 E2E；E2E 通过后才能把代码提交到远程仓库。

### 12.2 初始覆盖率指标

POC 初始阈值如下：

| 范围 | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| 全仓生产代码 | 80% | 75% | 80% | 80% |
| Domain + Application | 90% | 85% | 90% | 90% |
| 本次新增/修改代码 | 90% | 85% | 90% | 90% |

额外硬门槛：

- 权限、Consent、跨用户/跨 Agent 隔离、幂等状态机的已定义不变量必须全部有测试；
- `only`、聚焦测试和意外跳过测试数量为 0；
- 单元、契约和集成测试通过率为 100%；
- TypeScript 类型错误为 0；
- Linter error 为 0；
- 未授权外部副作用和记忆泄露 Eval 为 0；
- 关键 Agent Smoke Eval 的硬门槛用例通过率为 100%。

覆盖率不是追求 100% 的单一目标。生成代码、纯类型声明和无法执行的防御性分支可以按工具配置排除，但必须集中配置并说明理由，不能在单个文件中随意忽略。

阈值只能保持或提高。确需降低时，必须提供基线数据、原因、影响范围和恢复计划，并经过明确审阅。

### 12.3 Pre-commit 与 Pre-push 分工

#### `pre-commit`：快速反馈

目标是在数十秒内发现低成本问题：

- staged 文件格式；
- staged 文件 Lint；
- 受影响 TypeScript 类型检查；
- 与变更直接相关的快速单元测试；
- 禁止提交秘密、超大文件、聚焦测试和明显生成物。

`pre-commit` 不替代完整 MDD 和 E2E。

#### `pre-push`：完整本地门禁

必须严格顺序执行：

```text
Stage 1: MDD Metrics Gate
    ├── install/lockfile consistency
    ├── format check
    ├── lint
    ├── typecheck
    ├── unit/application/contract/integration tests
    ├── coverage + changed coverage
    ├── deterministic Agent smoke evals
    └── security/idempotency/isolation hard gates
                ↓ only when passed
Stage 2: End-to-End Tests
    ├── Web Agent switch and independent sessions
    ├── Travel simple request
    ├── Travel complex guide orchestration
    ├── Creative storyboard workflow
    ├── video job idempotency and progress
    ├── MemoryLake adapter isolation fixture
    └── consented cross-agent handoff
                ↓ only when passed
            allow git push
```

任何 Stage 1 检查失败时不得启动 Stage 2，任何 Stage 2 检查失败时 Hook 必须以非零状态退出并阻止 push。

### 12.4 计划中的标准命令

脚手架完成后，根目录必须提供稳定命令；底层工具可以更换，但命令契约保持稳定：

```text
pnpm check:format
pnpm check:lint
pnpm check:types
pnpm test:unit
pnpm test:contract
pnpm test:integration
pnpm test:coverage
pnpm eval:smoke
pnpm mdd:check
pnpm test:e2e
pnpm quality:pre-push
```

其中：

```text
quality:pre-push = mdd:check && test:e2e
```

`mdd:check` 和 `quality:pre-push` 必须生成机器可读报告，供本地、CI 和评测报告复用。

### 12.5 Hook 的 TDD 验收场景

实现 Hook 前先创建失败的 Hook Contract Tests，至少覆盖：

1. MDD 成功、E2E 成功时允许 push；
2. MDD 失败时阻止 push，且不执行 E2E；
3. 覆盖率低于任一阈值时阻止 push；
4. 变更覆盖率不足时阻止 push，即使全仓覆盖率达标；
5. Agent 安全硬门槛失败时阻止 push；
6. MDD 成功但 E2E 失败时阻止 push；
7. Hook 收到中断信号时退出失败，不残留测试进程；
8. 输出明确指出失败阶段、命令和报告位置；
9. 文档-only 变更只运行文档质量门，不伪造代码覆盖率；
10. CI 调用与本地 Hook 调用执行相同的核心脚本。

Hook 只负责调用版本化脚本，不在 Hook 文件中堆积业务逻辑。核心实现建议位于：

```text
scripts/quality/mdd-check.ts
scripts/quality/pre-push.ts
scripts/quality/changed-coverage.ts
scripts/quality/__tests__/
.githooks/pre-commit
.githooks/pre-push
```

### 12.6 CI 与分支保护

本地 Git Hook 可以被 `--no-verify` 绕过，因此不能作为唯一质量保障。远程仓库必须配置：

- CI 重新运行 `mdd:check`；
- MDD 成功后才运行或解锁 E2E Job；
- MDD 和 E2E 都是合并 `main` 的 Required Checks；
- 禁止直接 push 到 `main`；
- 至少一次审阅后才能合并；
- 覆盖率和 Eval 报告作为 CI Artifact 保存；
- 失败不能通过修改基线文件静默消除；
- E2E 使用隔离环境、测试账号和 Mock/沙箱供应商，不能产生真实付费或消息发送。

CI 是最终权威，本地 Hook 是开发者的提前反馈。

### 12.7 文档-only 与紧急情况

文档、注释和不影响运行行为的纯规范变更可以走轻量门禁：

- Markdown/链接检查；
- `git diff --check`；
- 秘密和大文件检查；
- 文档引用一致性检查。

是否为文档-only 必须由版本化脚本根据 diff 判断，不能依赖手工环境变量声明。

紧急生产修复也不能静默跳过质量门。若因基础设施故障必须绕过本地 Hook：

- 需要明确授权；
- 远程 Required Checks 仍应执行；
- 记录绕过原因和风险；
- 在后续任务中补齐缺失检查；
- 不允许通过永久降低阈值解决临时失败。

### 12.8 当前落地状态

当前仓库尚无首个 commit、`package.json`、测试框架和 CI，因此本节先定义 Hook 契约和验收标准。实际 Hook 将在 Phase 0 脚手架任务中按以下 TDD 顺序实现：

1. 创建 Hook Contract Tests 并确认 Red；
2. 创建稳定的质量命令；
3. 实现 MDD 指标采集与阈值；
4. 实现 E2E Runner；
5. 实现 `.githooks/pre-push` 薄入口；
6. 配置 `core.hooksPath=.githooks` 的安装命令；
7. 配置 CI Required Checks；
8. 用故意失败用例验证本地和 CI 都能正确阻断。

在上述实现完成前，不宣称仓库已经具备自动 Hook 保护。

## 13. 验证与交付报告

每次任务交付至少说明：

- 改了什么；
- 为什么这样设计；
- 对应的测试/Eval；
- 实际运行了哪些命令；
- 哪些验证没有运行及原因；
- 已知风险和后续工作；
- 所在分支和 worktree；
- 是否存在数据库迁移或配置变化。

不得使用“应该通过”“看起来没问题”代替真实验证结果。

## 14. 禁止操作

除非用户明确授权，不得：

- 在 `main` 直接实现功能；
- 覆盖或删除他人的未提交变更；
- 使用 `git reset --hard`、强制 checkout 或强制清理；
- 强制删除有改动的 worktree；
- 修改不属于当前任务的文件；
- 提交秘密或真实用户数据；
- 绕过测试、权限、Consent 或幂等保护；
- 让多个 Agent 同时写同一业务聚合；
- 为了“更 Agentic”而把确定性逻辑改成 LLM 调用。
- 绕过或静默禁用 MDD、覆盖率和 E2E 门禁；
- 仅为了通过门禁而删除断言、排除生产文件或降低覆盖率阈值；

## 15. 待团队确认建议

以下内容在脚手架阶段确认：

| 主题 | 当前建议 | 状态 |
|---|---|---|
| 包管理器 | pnpm workspace | 待确认 |
| 构建编排 | Turborepo 或仅 pnpm scripts | 待确认 |
| 单元测试 | Vitest | 待确认 |
| API 契约 | TypeBox 或 Zod，统一一种 | 待确认 |
| Web | Next.js | 待确认 |
| Agent/API Host | Fastify | 待确认 |
| ORM/SQL | Drizzle 或 Kysely | 待确认 |
| Formatter/Linter | Biome，必要时补 ESLint | 待确认 |
| Commit 校验 | Conventional Commits + commitlint | 待确认 |
| 版本与发布 | Changesets | 待确认 |
| 本地基础设施 | Docker Compose | 待确认 |
| PR 合并策略 | Squash merge | 待确认 |
| CI | GitHub Actions | 待确认 |
| Git Hook 管理 | 原生 `core.hooksPath=.githooks`，避免额外运行时依赖 | 待确认 |
| 变更覆盖率 | Vitest coverage + diff coverage 脚本 | 待确认 |

这些建议不能在没有实际脚手架和验证的情况下升级为强制规则。

## 16. 规范变更

- 规范与实现冲突时，应先确认冲突是否代表规范过时；
- 修改已确认规则必须在 PR/任务说明中给出理由；
- 架构边界变化应同步更新架构文档和 ADR；
- 临时例外必须记录范围、负责人和结束条件；
- 所有长期例外最终要么转为正式规则，要么被删除。
