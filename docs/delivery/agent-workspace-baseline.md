# Delivery: Agent Workspace Baseline

> Date: 2026-08-10
> Branch: `codex/agent-workspace-domain`
> Worktree: `kpop-workspace-worktrees/agent-workspace-domain`

## Outcome

Implemented a ports-first Agent Workspace baseline for independent Travel and
Creative sessions, deterministic run orchestration, bounded subagents,
two-phase cancellation, top-level final writes, and consented minimal handoffs.
No Pi, MCP, BullMQ, database, network, memory provider, or real external side
effect adapter is included.

## Requirement gate

The Requirement Brief is `Ready for TDD` and records scope, non-goals, failure
behavior, privacy, permissions, budgets, assumptions, and testable acceptance
criteria. Production retention, retries, and UI behavior remain explicitly
deferred.

## Design

- `AgentSession`, `AgentRun`, and `HandoffRequest` own their state invariants.
- `ExecutionBudget` rejects unbounded or non-positive limits.
- `SubagentPolicy` enforces depth 1, concurrency 3, five children per parent,
  default-denied memory writes and side effects, and explicit tool allowlists.
- `AgentWorkspaceService` scopes sessions by user and top-level agent, records
  state-changing actions through the audit port, and coordinates runtime,
  artifact, subagent, and memory ports.
- Handoff commands use the shared version `1.0` contract, start no target run
  before confirmation, pass only selected artifacts, return the original result
  on an identical retry, and reject ID reuse with different content.
- Deterministic fakes expose runtime calls, artifact reads, audit records,
  denied memory writes, and partial subagent cancellation failures.

## TDD evidence

### Red

Initial domain and application tests failed because `src/index.js` and all Agent
Workspace behavior were absent:

```text
pnpm exec vitest run packages/agent-workspace
FAIL  packages/agent-workspace/test/application.test.ts
FAIL  packages/agent-workspace/test/domain.test.ts
Error: Cannot find module '../src/index.js'
```

A focused business-rule Red was also captured after the initial Green. Reusing
a handoff ID with a different artifact command incorrectly returned success:

```text
pnpm exec vitest run packages/agent-workspace/test/application.test.ts \
  -t 'rejects reuse of a handoff id with a different command payload'
1 failed: expected function to throw an error, but it didn't
```

### Green

The smallest follow-up added deterministic payload comparison for an existing
handoff command and a stable `IDEMPOTENCY_CONFLICT` rejection. The same focused
command then passed (`1 passed`, `11 skipped`), followed by the full suite.

A consent-ownership security case was also proven Red: a Creative session owned
by a different user could initially confirm a handoff (`promise resolved`
instead of rejecting). The Green change checks the confirming user against the
validated consent grant before any artifact read or runtime start; its focused
test then passed (`1 passed`, `12 skipped`).

## Verification

- Package suite: 24 tests passed across 2 files.
- Coverage gate: 99.22% statements, 97.63% branches, 100% functions, and 99.22%
  lines for executable domain/application/fake sources. Type-only `ports.ts` and
  the export-only `index.ts` are not counted as executable production logic.
- TypeScript: `pnpm exec tsc -p packages/agent-workspace/tsconfig.json --pretty false`.
- Lint: `pnpm exec eslint packages/agent-workspace`.
- Format: `pnpm exec prettier --check packages/agent-workspace docs/requirements/agent-workspace-baseline.md`.
- Repository boundary check and final whitespace check are recorded after their
  final execution immediately before commit.

## Known risks and follow-up

- All repositories are in-memory; process restart recovery and retention policy
  require a separately clarified persistence task.
- Audit records provide stable business correlation IDs but no production trace
  exporter yet.
- Cancellation deliberately remains `cancellation-requested` after partial
  child failure; production retry/backoff policy is deferred.
- Handoff idempotency comparison is deterministic for the validated shared Zod
  shape. A future durable command store should persist a canonical digest.
- Deterministic orchestration introduced no prompt or probabilistic behavior, so
  no Agent eval was applicable in this phase.
