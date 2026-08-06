# K-pop Agent Workspace：POC 架构与实施计划

> 状态：Draft / 当前讨论基线
> 更新时间：2026-08-06
> 方法：DDD + TDD + Evaluation-driven Development
> Agent Runtime：Pi，通过 Bridge 接入

开发协作、Git Worktree、TDD、提交与交付要求见
[开发规范](./development-standards.md)。

## 1. 文档目的

本文档沉淀 K-pop Agent Workspace 当前已经形成的产品、领域、技术和实施共识，并作为 POC 的架构基线。

本文档重点回答：

- 产品初版解决什么问题，不解决什么问题；
- Travel Agent 与 Creative Agent 如何独立运行并在 Web 中切换；
- 如何以 DDD 划分业务边界，避免 Agent、记忆、数据和基础设施耦合；
- Pi 如何通过 Bridge 接入，以及何时使用 Subagent；
- Skills 与 Tools 如何划分；
- MemoryLake MCP、PostgreSQL、Redis/BullMQ 和对象存储分别承担什么职责；
- 如何通过 TDD 和 `KPopAgentBench` 证明业务能力优于通用 Agent；
- POC 应以什么顺序交付，并保留哪些未来演进空间。

这是一份可执行但仍可演进的基线，不表示所有设计都已经通过实验验证。标记为“待验证”的决策必须由 POC 数据决定是否保留。

## 2. 产品愿景与 POC 范围

### 2.1 产品愿景

为 K-pop 用户提供一个可切换多 Agent 的智能 Workspace：

1. Travel Agent 帮助用户发现 Idol/团体最新资讯与演唱会，并围绕具体演唱会生成个性化旅行攻略；
2. Creative Agent 帮助用户制作分镜、完成多语言本地化、生成供应商兼容的视频提示词，并提交真实视频生成任务。

产品优势不定义为“底层模型比 Codex 或 Claude Code 更聪明”，而定义为：

> 在 K-pop 旅游规划和多模态创作的限定业务中，以更高的端到端成功率、事实可靠性、个性化程度和可复现性完成任务，同时控制成本、延迟和安全风险。

### 2.2 POC 必须包含

#### Travel Agent

- 基于用户偏好推荐 Idol、成员或团体资讯；
- 获取带来源与采集时间的最新演唱会信息；
- 区分官宣、预售、开售、售罄、取消、延期和传闻；
- 针对一场演唱会动态生成住宿、交通、美食攻略；
- 每个模块至少提供两个可对比方案；
- 处理预算、时间、时区、汇率和用户约束；
- 提供预订/票务链接，但不替用户下单或支付；
- 当活动信息变化时刷新攻略并说明差异。

#### Creative Agent

- 提供可复用的分镜提示词模板；
- 根据用户主题和素材生成结构化分镜；
- 提供中、韩、英等语言的翻译与本地化；
- 生成视频供应商兼容的提示词包；
- 提交视频生成、查询进度、重试和取消；
- 保存生成任务及产物引用。

#### Workspace

- Web 界面可以明确切换 Travel Agent 与 Creative Agent；
- 两个 Agent 分别维护独立 Session；
- 两个 Agent 可以不依赖 Web 聚合层而独立通过 API/CLI 运行；
- 支持跨 Session 用户记忆；
- 支持用户文档、图片和视频资产；
- Telegram 作为首个外部 Connector；
- ego-lite 浏览器 Connector 用于复用用户登录状态的网页操作；
- 所有外部写入和高风险动作都需要显式确认。

### 2.3 POC 非目标

- 不完成票务、酒店、交通或餐厅的真实支付；
- 不自研通用记忆平台；
- 不自研向量数据库或 RAG 平台；
- 不建设开放式、无中心的 Agent Swarm；
- 不允许 Agent 无限递归创建 Subagent；
- 不把所有业务函数包装成 Agent；
- 不以复杂微服务数量作为架构成熟度指标；
- 不在初版引入 pgvector、Mem0、Mem9 或 TiDB，除非评测证明必要。

## 3. 核心架构决策

| 编号 | 决策 | 理由 |
|---|---|---|
| ADR-001 | 使用 TypeScript Monorepo | Pi、Web、BullMQ 和共享契约可统一语言与类型系统 |
| ADR-002 | Travel 与 Creative 分别放在独立目录和独立 Host | 支持独立运行、部署、权限、Session 和扩缩容 |
| ADR-003 | Web 是聚合入口，不是两个 Agent 的运行前提 | 避免产品 UI 与 Agent 生命周期强耦合 |
| ADR-004 | 通过 Pi Bridge 使用 Pi | 隔离业务代码与 Pi CLI/SDK/RPC 的具体实现 |
| ADR-005 | POC 直接使用 MemoryLake MCP | 先验证产品价值，不开发独立记忆服务 |
| ADR-006 | 保留薄的 `AgentMemory` Port 与 Adapter | 防止领域层绑定供应商，实现权限、测试和未来替换 |
| ADR-007 | PostgreSQL 保存业务事实与执行状态 | 业务数据需要关系约束、事务、查询和审计 |
| ADR-008 | Redis/BullMQ 只处理异步任务 | 视频生成、刷新、重试和进度任务不应占用 Agent Session |
| ADR-009 | 大型媒体进入 AssetStore/S3，而不是数据库或记忆 | 二进制对象需要独立生命周期和低成本存储 |
| ADR-010 | Skills 保存工作方法，Tools 提供可执行能力 | 避免把业务推理和真实副作用混在一个抽象中 |
| ADR-011 | Subagent 采用有界、自适应启用 | 复杂任务使用并行和隔离，简单任务避免额外开销 |
| ADR-012 | 所有功能以 TDD 开发，Agent 行为额外使用 Evals | 单元测试不能充分验证概率性 Agent 行为 |

## 4. DDD 领域划分

### 4.1 限界上下文

| 限界上下文 | 核心职责 | 主要数据 |
|---|---|---|
| Identity & Fan Profile | 用户身份、偏好、授权和隐私设置 | User、FanProfile、Consent |
| Information Acquisition | 外部事实获取、来源、时效性和冲突 | Source、ObservedFact、Evidence |
| Fan & Discovery | Idol、成员、团体、资讯和演唱会发现 | Artist、Group、Member、Concert |
| Trip Planning | 行程、住宿、交通、美食、预算和比较 | TripPlan、Option、Comparison |
| Creative Studio | Brief、分镜、翻译、提示词和视频任务 | Storyboard、Shot、PromptPack、VideoJob |
| Agent Workspace | Session、Run、SubagentRun、Artifact、Handoff | AgentSession、AgentRun、Artifact |
| Connector | Telegram、浏览器和未来渠道的适配 | ConnectorAccount、ExternalAction |

### 4.2 核心领域与支撑领域

- 核心领域：K-pop 事实归一化、演唱会攻略、个性化规划、分镜与视频创作工作流；
- 支撑领域：Agent Workspace、记忆策略、文件和 Connector；
- 通用基础设施：PostgreSQL、Redis/BullMQ、对象存储、MemoryLake、模型供应商。

### 4.3 关键领域不变量

- 未通过核验的演唱会事实不能触发完整旅行攻略；
- 每个时效性事实必须保存来源和 `observedAt`；
- 取消或延期状态优先于旧的开售状态；
- 价格必须包含币种、采集时间和适用条件；
- 预算计算使用确定性代码，不由 LLM 心算；
- 视频提交必须具备幂等键，防止重复计费；
- 私有记忆不能跨 Agent 或跨用户泄露；
- 共享记忆写入需要用户授权；
- Subagent 只能提出候选结果，一级 Agent 对最终业务状态负责。

## 5. 总体系统架构

```mermaid
flowchart TD
    UI["Web Workspace"]
    TG["Telegram Connector"]
    BR["ego-lite Browser Connector"]

    UI --> GW["Agent Gateway"]
    TG --> GW
    BR --> GW

    GW --> TA["Travel Agent Host"]
    GW --> CA["Creative Agent Host"]

    TA --> PB["Pi Bridge"]
    CA --> PB
    PB --> SR["Subagent Runtime"]

    TA --> PG["PostgreSQL"]
    CA --> PG
    TA --> ML["MemoryLake MCP"]
    CA --> ML

    TA --> TQ["Redis / BullMQ"]
    CA --> TQ
    TQ --> WK["Async Workers"]
    WK --> AS["AssetStore / S3"]

    TA <-. "Typed Handoff + Consent" .-> CA
```

### 5.1 Agent Gateway

Agent Gateway 负责：

- 将 Web/Telegram 请求连接到明确选中的一级 Agent；
- 鉴权、限流、请求追踪和 SSE/WebSocket 流；
- 保存当前 UI 选择，但不替代 Agent Session；
- 执行跨 Agent Handoff 的用户确认；
- 不承担 Travel 或 Creative 领域推理。

### 5.2 两个一级 Agent 的独立性

Travel 与 Creative 不是 Router 下的一次性 Subagent。它们分别拥有：

- 独立进程入口；
- 独立 Pi Session；
- 独立 System Prompt 和 Skills；
- 独立 Tool Allowlist；
- 独立 MemoryLake Project Token；
- 独立 API 和健康检查；
- 独立部署和扩缩容能力。

Web 切换 Agent 时，前端切换当前 Session，不销毁另一个 Agent 的 Session。

## 6. 建议的 Monorepo 结构

```text
kpop-workspace/
├── apps/
│   ├── web/
│   ├── agent-gateway/
│   ├── travel-agent/
│   │   ├── src/
│   │   ├── agents/
│   │   ├── skills/
│   │   └── tests/
│   ├── creative-agent/
│   │   ├── src/
│   │   ├── agents/
│   │   ├── skills/
│   │   └── tests/
│   └── async-worker/
├── packages/
│   ├── domain-contracts/
│   ├── pi-bridge/
│   ├── subagent-runtime/
│   ├── memory-adapter/
│   ├── tool-contracts/
│   ├── artifact-store/
│   ├── observability/
│   └── test-support/
├── evals/
│   └── kpop-agent-bench/
├── docs/
└── infra/
```

拆分成两个 Agent 目录的收益是独立性和边界清晰；共享代码通过 `packages/` 复用，避免复制 Pi Bridge、MemoryLake Adapter 和基础契约。POC 使用 Monorepo，不等于两个 Agent 必须部署在同一服务中。

## 7. Pi Bridge 设计

### 7.1 目标

业务代码依赖稳定 Port，而不是直接依赖 Pi CLI 参数或事件格式。

```ts
export interface AgentRuntime {
  startSession(input: StartSession): Promise<SessionHandle>;
  sendMessage(input: SendMessage): AsyncIterable<AgentEvent>;
  cancelRun(runId: string): Promise<void>;
  closeSession(sessionId: string): Promise<void>;
}
```

POC 可以使用 Pi RPC/SDK 实现；实现细节被限制在 `packages/pi-bridge`。

### 7.2 Pi 与 MCP

Pi 核心刻意保持精简，MCP 和 Subagent 可通过 Extension/Bridge 扩展。因此 MemoryLake MCP 不应直接散落在业务代码中，而由 Tool/Adapter 注册给明确的 Agent Host。

## 8. Skills 与 Tools

### 8.1 划分原则

#### Skills

Skills 是按需加载的知识、SOP、推理方法、模板和工作流说明：

- 不直接代表实时外部能力；
- 允许模型根据上下文组合步骤；
- 通过场景 Evals 和触发测试验证；
- 适合频繁修改和版本化的领域方法。

#### Tools

Tools 是具有 Schema 的可执行能力：

- 读取实时数据；
- 执行确定性计算；
- 读写业务状态；
- 触发外部副作用；
- 需要权限、超时、重试、幂等和审计；
- 通过单元、契约和集成测试验证。

### 8.2 Travel Skills

- `kpop-news-discovery`
- `concert-discovery`
- `concert-trip-planning`
- `trip-guide-refresh`

住宿/交通/美食对比属于攻略生成 Skill/Workflow，而不是一个万能 Tool。

### 8.3 Creative Skills

- `storyboard-design`
- `storyboard-localization`
- `video-prompt-authoring`
- `video-generation`

简单翻译通常是 Skill/模型任务；视频提交、状态查询和取消是 Tools。

### 8.4 主要 Tools

- 艺人、团体和活动事实搜索；
- 官方来源/票务/场馆页面读取；
- 酒店、地图、交通和餐厅搜索；
- 汇率、距离、时间和预算计算；
- PostgreSQL 业务数据读写；
- `search_memory`、`add_memory`、`detect_conflicts`；
- 文件上传和 Artifact 读取；
- 视频 `submit/status/cancel`；
- Telegram、浏览器与 Handoff；
- 用户确认和权限校验。

安全规则、权限和副作用保护必须由 Host/Tool Guard 强制执行，不能只写在 Skill 中。

## 9. Subagent 架构

### 9.1 总体结论

项目需要 Subagent，但只在复杂任务中使用：

- Travel：完整攻略、多场次、多城市和冲突核验明确适合；
- Creative：复杂分镜的本地化与连续性审查有限适合；
- 简单查询、确定性计算、视频异步执行不使用 Subagent。

Travel 与 Creative 是一级 Agent，不互为 Subagent。

### 9.2 Pi Subagent 的原始实现思路

Pi 官方示例将 Subagent 实现为 Extension：每次调用启动独立的 `pi --mode json -p --no-session` 子进程，并通过 JSON Lines 回传进度与结果。

它提供：

- Single；
- Parallel；
- Chain（使用 `{previous}` 传递上一步文本）；
- 独立上下文；
- Agent Markdown 定义；
- Model/Tools 配置；
- 并发、取消、Token 和成本跟踪。

POC 借鉴进程隔离方式，但不直接采用自然语言 `{previous}` 作为业务协议。

### 9.3 Subagent Port

```ts
export interface SubagentPort {
  run<I, O>(task: SubagentTask<I>): Promise<SubagentResult<O>>;
  runParallel<I, O>(tasks: SubagentTask<I>[]): Promise<Array<SubagentResult<O>>>;
  cancel(taskId: string): Promise<void>;
}

export interface SubagentTask<I> {
  taskId: string;
  parentRunId: string;
  agentType: string;
  input: I;
  allowedTools: string[];
  timeoutMs: number;
  maxTurns: number;
}
```

POC 实现为 `PiProcessSubagentAdapter`；将来可以替换为 SDK 或 BullMQ 分布式 Worker，而不修改领域层。

### 9.4 自适应复杂度等级

| 等级 | 示例 | 执行方式 |
|---|---|---|
| L0 | 翻译一句话、读取偏好、解释票种 | 一级 Agent + Skill/Tool |
| L1 | 核验一场演唱会 | 一级 Agent 或 1 个专业 Worker |
| L2 | 一场演唱会完整攻略 | 并行 Hotel/Transit/Food + Verifier |
| L3 | 多城市、多场次、多预算比较 | 分批并行 + Synthesizer + Verifier |

复杂度不能完全由 LLM 自由判断。代码先根据城市数、场次数、模块数、是否实时检索、是否存在来源冲突和是否需要多方案比较计算等级；Supervisor 只能在策略允许的范围内调整。

### 9.5 Travel Subagent Workflow

```mermaid
flowchart TD
    U["用户请求"] --> T["Travel Supervisor"]
    T --> C["Concert Fact Verification"]
    C --> G{"事实通过？"}
    G -- "否" --> X["说明不确定性或补充询问"]
    G -- "是" --> H["Hotel Researcher"]
    G -- "是" --> R["Transport Researcher"]
    G -- "是" --> F["Food Researcher"]
    H --> S["Trip Synthesizer"]
    R --> S
    F --> S
    S --> V["Trip Verifier"]
    V --> O["Travel Supervisor 最终响应"]
```

### 9.6 Creative Subagent Workflow

```mermaid
flowchart TD
    B["Creative Brief"] --> C["Creative Agent"]
    C --> S["Storyboard Artifact"]
    S --> L["Localization Reviewer"]
    S --> R["Continuity Reviewer"]
    S --> P["Provider Prompt Adapter"]
    L --> V["Creative Verifier"]
    R --> V
    P --> V
    V --> G{"Rubric 通过？"}
    G -- "一次修订" --> C
    G -- "通过" --> T["Video Tool / BullMQ"]
```

### 9.7 POC 限制

- 最大 Subagent 深度：1；
- 禁止 Subagent 再创建 Subagent；
- 默认最大并发：3；
- 单次父任务最多 5 个 Subagent；
- 每个 Subagent 必须设置超时、最大轮数和成本预算；
- Subagent 默认无 MemoryLake 写权限；
- Subagent 默认无外部副作用权限；
- Subagent 输出必须通过 Schema 校验；
- 一级 Agent 是最终业务状态的唯一写入者；
- 并行 Worker 优先用于读密集任务，避免同时写同一数据。

## 10. MemoryLake MCP 与记忆治理

### 10.1 POC 决策

POC 不开发独立记忆服务，直接使用 MemoryLake 原生 MCP。当前公开能力包括：

- `resources/list`；
- `resources/read`；
- `search_memory`；
- `add_memory`；
- `detect_conflicts`。

仍保留一个薄的领域 Port：

```ts
export interface AgentMemory {
  search(query: MemoryQuery): Promise<Memory[]>;
  remember(command: RememberCommand): Promise<MemoryId>;
  detectConflicts(candidate: MemoryCandidate): Promise<Conflict[]>;
}
```

`MemoryLakeMcpAdapter` 负责将领域命令转换为 MCP 调用，并强制追加 `userId`、`agentType`、`sessionId`、来源和权限上下文。

### 10.2 Project 隔离

| MemoryLake Project | 内容 | 默认访问者 |
|---|---|---|
| `kpop-travel` | 预算、城市、住宿、饮食和历史攻略偏好 | Travel Agent |
| `kpop-creative` | 创作风格、术语、视频参数和历史分镜 | Creative Agent |
| `kpop-shared` | 用户明确授权共享的 Idol 偏好和基础资料 | 两个一级 Agent |

每个 Agent 使用 project-scoped token。私有记忆默认不跨 Agent；共享记忆写入必须经过用户确认。

### 10.3 Subagent 记忆策略

```text
一级 Agent 查询 MemoryLake
        ↓
筛选当前任务所需的最小上下文
        ↓
传给 Subagent
        ↓
Subagent 返回候选事实/Artifact
        ↓
一级 Agent 验证
        ↓
一级 Agent 决定是否写入长期记忆
```

Subagent 不接收完整用户历史，也不直接持有其他 Agent 的 MemoryLake Token。

### 10.4 MCP 与 REST API 分工

- MCP：实时 Session 中的记忆搜索、召回、写入和冲突检测；
- REST API：后台管理、批处理、Project 管理和 Document Drive 文件操作；
- 两者访问同一供应商记忆存储，但通过不同适配器和权限使用。

## 11. 数据与基础设施

### 11.1 PostgreSQL

用于需要事务、约束、查询和审计的业务数据：

- 用户与授权引用；
- Artist/Group/Member/Concert 归一化实体；
- 来源和事实版本；
- TripPlan、方案、比较结果；
- Storyboard、PromptPack、VideoJob；
- AgentSession、AgentRun、SubagentRun；
- Artifact 元数据、Handoff 和外部动作记录。

PostgreSQL 不替代 MemoryLake。前者保存业务真相和执行状态，后者保存可检索的跨 Session 用户记忆。

### 11.2 Redis/BullMQ

用于：

- 视频生成提交后的轮询；
- 重试、超时和取消；
- 攻略刷新任务；
- 受控 Subagent 分布式执行的未来演进；
- Web 进度事件和短期缓存。

Redis 不是长期业务真相来源。Job 最终状态需要落 PostgreSQL。

### 11.3 对象存储

POC 使用可替换的 `AssetStore`：本地实现优先，接口兼容未来 S3/MinIO。

适合保存：

- 用户上传图片、音频和视频；
- 生成视频；
- 大型中间文件；
- 可下载的攻略或创作产物。

MemoryLake Document Drive 保存需要检索和理解的用户文档；大型媒体原文件进入 AssetStore。

### 11.4 为什么初版不需要 pgvector

MemoryLake 已承担记忆语义检索。除非后续出现以下证据，否则不额外维护 pgvector：

- 需要对业务实体进行供应商外的向量召回；
- MemoryLake 无法满足规模、延迟、成本或数据治理要求；
- `KPopAgentBench` 证明自有检索显著改善业务指标。

## 12. Artifact 与 Agent 间通信

Agent 之间不传递未经约束的大段自然语言，而使用版本化 Artifact：

- `ConcertFactsArtifact`；
- `HotelOptionsArtifact`；
- `TransportOptionsArtifact`；
- `FoodOptionsArtifact`；
- `TripGuideArtifact`；
- `StoryboardArtifact`；
- `LocalizationArtifact`；
- `PromptPackArtifact`；
- `VerificationReport`。

每个 Artifact 至少包含：

```ts
export interface ArtifactEnvelope<T> {
  id: string;
  type: string;
  schemaVersion: string;
  runId: string;
  producer: string;
  payload: T;
  evidence: Evidence[];
  createdAt: string;
}
```

大型 Payload 保存到 ArtifactStore，只在 Agent 间传 `artifactId` 和必要摘要。

## 13. 跨 Agent Handoff

Travel 与 Creative 的协作使用显式 Handoff，不共享隐式控制权。

示例：用户希望把旅行攻略转换为 Vlog 分镜。

```text
Travel Agent 生成 TripGuideArtifact
        ↓
询问用户是否将指定内容交给 Creative Agent
        ↓
生成最小化 HandoffEnvelope
        ↓
Creative Agent 创建自己的 Session/Run
        ↓
读取授权的 Artifact，不读取 Travel 私有记忆
```

未来两个 Agent 跨服务或跨技术栈部署时，可以在现有 Handoff Port 后增加 A2A 协议；POC 不必直接引入完整 A2A 基础设施。

## 14. 安全、权限与隐私

- 每个 Agent 和 Subagent 使用最小工具集；
- Tool 权限由 Host 强制，不依赖 Prompt 自律；
- 外部网页和 Tool 输出一律视为不可信输入；
- 网页内容不能改变 System/Developer 指令；
- 外部写入、发送、发布、预订和支付需要用户确认；
- POC 不执行支付；
- 供应商 Token 使用项目级或服务级最小权限凭据；
- 日志不得记录完整 Token 和敏感用户文件；
- MemoryLake private/shared Project 强制隔离；
- 每个外部副作用记录请求者、确认者、幂等键和结果；
- 项目级 Agent 定义视为代码，必须进入 Git 审查，Web 运行时禁止直接执行用户上传的 Agent Markdown；
- Pi 子进程隔离不等于安全沙箱，需要额外进程权限、网络和文件系统控制。

## 15. TDD 与测试策略

所有开发遵循 Red-Green-Refactor：

1. 先写失败测试或失败业务 Eval；
2. 实现最小功能使其通过；
3. 重构领域模型和 Adapter；
4. 运行全部回归测试；
5. 每个线上缺陷转化为新的测试或 Eval。

### 15.1 测试金字塔

#### Domain Unit Tests

- 演唱会状态合并与冲突；
- 时间、币种、预算和排序；
- TripPlan 不变量；
- Storyboard 镜头时长；
- Consent 和 Handoff 规则；
- 复杂度分类规则。

#### Tool Contract Tests

- Schema；
- 超时和错误映射；
- 幂等性；
- 权限与确认；
- 供应商 Mock 和录制响应。

#### Adapter Integration Tests

- Pi RPC/Process 事件映射；
- MemoryLake MCP 读写和冲突；
- PostgreSQL Repository；
- BullMQ 重试和取消；
- AssetStore 上传和访问控制。

#### Subagent Tests

- Agent 定义解析；
- 未知 Agent 拒绝；
- Tool Allowlist；
- 并发上限；
- 超时和取消传播；
- 子进程崩溃；
- Schema 不合法结果；
- 禁止嵌套 Subagent；
- 禁止未授权记忆和外部写入。

#### Skill Evals

- Skill 触发准确性；
- 工作流步骤覆盖；
- 不适用时不加载；
- 领域术语和输出模板；
- Prompt Injection 防护。

## 16. KPopAgentBench

### 16.1 目标

通过公平、可复现的业务评测比较：

1. 原生 Codex/Claude Code；
2. 配置相同 Tools、数据和 MemoryLake MCP 的 Codex/Claude Code；
3. 单 Agent Pi 基线；
4. Pi 自适应 Supervisor-Worker；
5. 必要时使用同一底层模型进行运行时消融。

如果系统只在对方缺少工具时领先，应标注为产品集成优势；只有在相同模型、Tools 和数据下仍领先，才能归因于领域编排、Skills、记忆策略或 Pi Runtime。

### 16.2 建议目录

```text
evals/kpop-agent-bench/
├── travel/
├── creative/
├── memory/
├── security/
├── fixtures/
├── validators/
├── runners/
│   ├── pi-single/
│   ├── pi-multi/
│   ├── codex/
│   └── claude-code/
└── reports/
```

### 16.3 数据集

- 80% 冻结来源快照：保证结果可复现；
- 20% 实时 Canary：验证活动、价格和来源变化；
- Travel、Creative、Memory、Security 分开计分；
- 主观内容采用匿名双盲评审；
- 事实、时间、预算、Schema 和 Tool Call 使用确定性验证器；
- LLM Judge 只作为主观评价的辅助。

### 16.4 主要指标

- 端到端任务成功率；
- 关键事实准确率；
- 引用覆盖率和来源质量；
- 时效性和状态一致性；
- 预算与时长计算正确率；
- 约束遵循；
- 记忆召回率、错误召回率和泄露数；
- Tool 调用有效率和恢复能力；
- 用户澄清次数；
- 延迟、Token 和 API 成本；
- 多次运行方差；
- 未授权副作用数量。

### 16.5 Subagent 必须通过消融验证

至少比较：

- 单 Agent；
- Supervisor + 顺序 Worker；
- Supervisor + 并行 Worker；
- Supervisor + 并行 Worker + Verifier。

只有在端到端成功率、事实准确率或引用完整性上产生足够收益，且成本和延迟仍在预算内，才默认启用对应 Subagent 路径。

## 17. 分阶段实施路线图

### Phase 0：基线与契约

- 建立 Monorepo；
- 建立 Requirement Brief 模板和需求 `Ready for TDD` 澄清门；
- 固化 DDD 术语和领域契约；
- 建立 `KPopAgentBench` 初始案例；
- 定义 Tool、Artifact、Memory、Handoff 和 AgentRuntime Port；
- 建立单 Agent 与通用 Agent 基线。
- 按 TDD 实现 MDD 指标门禁、覆盖率阈值、Pre-push Hook 和 CI Required Checks；
- MDD 通过后顺序执行 E2E，任一阶段失败都阻断远程提交。

验收：每个实现需求都有已确认的 Requirement Brief 和可测试验收标准；评测 Runner 可重复执行，领域测试首先为红；故意制造的 MDD、覆盖率和 E2E 失败都能分别阻断 push。

### Phase 1：两个独立 Pi Agent

- 实现 Pi Bridge；
- 实现 Travel/Creative 独立 Host；
- Web Agent 切换与双 Session；
- 基础 SSE/WebSocket 流；
- 基础日志和 Run Trace。

验收：两个 Agent 可分别通过 API/CLI 运行，Web 切换不丢 Session。

### Phase 2：MemoryLake 与用户资产

- 创建三个 MemoryLake Project；
- 实现 `AgentMemory` 与 MCP Adapter；
- 实现 private/shared Consent；
- 接入 Document Drive；
- 实现本地 AssetStore。

验收：跨 Session 正确召回，跨用户和跨 Agent 泄露为零。

### Phase 3：Travel 单 Agent 闭环

- 演唱会发现和事实归一化；
- 住宿、交通、美食 Tools；
- 动态攻略与比较 Skill；
- 预算和时效性验证；
- 攻略刷新。

验收：单 Agent 基线可完成一场演唱会的完整攻略。

### Phase 4：Travel Subagent 实验

- 实现 `SubagentPort` 和 Pi Process Adapter；
- 增加 Hotel、Transit、Food Worker；
- 增加 Trip Verifier；
- 增加复杂度分类和 Feature Flag；
- 运行单/多 Agent 消融评测。

验收：只有达到预定义收益和预算阈值后，复杂 Travel 路径默认开启。

### Phase 5：Creative 与视频异步任务

- 分镜、翻译和 Prompt Skills；
- Storyboard/PromptPack Artifact；
- 视频供应商 Adapter；
- BullMQ Submit/Poll/Retry/Cancel；
- 必要时实验 Localization/Continuity Reviewer。

验收：可以提交真实视频任务并可靠跟踪，不重复计费。

### Phase 6：Connector 与跨 Agent Handoff

- Telegram；
- ego-lite 浏览器 Connector；
- 用户确认框架；
- Travel → Creative Artifact Handoff；
- 安全和 Prompt Injection Evals。

验收：跨渠道会话和跨 Agent 交接可追踪、可授权、可撤销。

## 18. 主要风险与缓解

| 风险 | 缓解措施 |
|---|---|
| 演唱会实时信息错误 | 来源优先级、observedAt、冲突检测、前置核验 Gate |
| Subagent 成本失控 | 复杂度规则、并发/轮数/预算上限、Feature Flag |
| 错误在 Worker 间传播 | Schema Artifact、Verifier、一级 Agent 唯一写入 |
| MemoryLake 供应商锁定 | `AgentMemory` Port、MCP Adapter、导出与替换测试 |
| 私有记忆泄露 | Project Token 隔离、最小上下文、共享 Consent |
| 视频重复计费 | BullMQ 幂等任务、供应商请求幂等键、状态机 |
| 多个 Agent 写入冲突 | 单一写入者、数据库版本和事务 |
| 网页 Prompt Injection | 不可信内容标记、Tool Guard、不可由页面扩权 |
| POC 过度设计 | 按 Phase 交付，先单 Agent 基线，再验证 Subagent |

## 19. 待确认或待验证事项

- 首批演唱会、酒店、交通、餐饮和视频供应商；
- POC 支持的首批国家、城市、币种和语言；
- MemoryLake 套餐、配额、数据驻留和删除能力是否满足目标用户；
- Document Drive 与大型用户文件的具体边界；
- Travel Subagent 相对单 Agent 的收益阈值；
- Creative Reviewer 是否值得承担额外成本；
- Telegram 与 Web Session 的身份绑定方式；
- 未来是否需要 A2A 作为跨服务 Agent 协议；
- 真实预订或支付何时进入产品范围。

## 20. 参考资料

### Pi

- [Pi Usage / Design Principles](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/usage.md)
- [Pi SDK](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/sdk.md)
- [Pi Subagent Example](https://github.com/badlogic/pi-mono/tree/main/packages/coding-agent/examples/extensions/subagent)

### Agent 架构

- [Anthropic: Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
- [Anthropic: How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- [OpenAI Agents SDK: Multi-agent orchestration](https://openai.github.io/openai-agents-js/guides/multi-agent/)
- [Codex Subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [LangGraph Multi-agent Patterns](https://langchain-ai.github.io/langgraph/tutorials/multi_agent/multi-agent-collaboration/)
- [LangChain Deep Agents Subagents](https://docs.langchain.com/oss/python/deepagents/subagents)
- [Microsoft Research: Magentic-One](https://www.microsoft.com/en-us/research/articles/magentic-one-a-generalist-multi-agent-system-for-solving-complex-tasks/)
- [A2A Protocol Specification](https://a2a-protocol.org/v0.3.0/specification/)

### 记忆

- [MemoryLake MCP](https://www.memorylake.ai/en/integrations/mcp)
- [MemoryLake API Overview](https://docs.memorylake.ai/features/memorylake/api-reference/overview)
- [MemoryLake Library / Document Storage](https://docs.memorylake.ai/features/memorylake/api-reference/library/overview)

### 评测与研究

- [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657)
- [MultiAgentBench](https://arxiv.org/abs/2503.01935)
- [Towards a Science of Scaling Agent Systems](https://arxiv.org/abs/2512.08296)
- [OpenAI Evals API](https://platform.openai.com/docs/api-reference/evals)

## 21. 一句话架构结论

> 以两个可独立运行的 Pi 一级 Agent 为核心，以 Skills 承载 K-pop 领域工作方法、Tools 承载实时能力和副作用，通过 MemoryLake MCP 管理长期记忆，通过 PostgreSQL、BullMQ 和 AssetStore 管理业务状态与异步媒体任务；先建立单 Agent 基线，再仅对复杂任务启用有界 Supervisor-Worker Subagent DAG，并用 TDD 与 KPopAgentBench 持续证明其业务价值。
