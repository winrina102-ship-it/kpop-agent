# Requirement: 强制执行真实端到端测试的 Pre-push 门禁

> 状态：Verified

## Goal

任何代码 push 前必须先通过完整 MDD，再通过真实的本地 E2E 命令；不能因为 E2E 命令尚未定义而跳过测试。

## User scenario

开发者执行 `git push`。Hook 调用版本化质量入口，先运行 MDD；仅当 MDD 成功时运行端到端场景。任一步失败都拒绝 push，并提供失败阶段和报告位置。

## In scope

- `pnpm test:e2e`、`pnpm mdd:check`、`pnpm quality:pre-push`。
- 原生 `.githooks/pre-push` 与 `hooks:install`。
- Web/Gateway、Travel、Creative、VideoJob、Memory 隔离与跨 Agent Handoff 的本地 E2E。
- workspace/lockfile/typecheck/boundary 的集成修复。
- 本地与 CI 共用命令契约及机器可读报告。

## Out of scope

- 真实 Telegram 发送、真实浏览器写入、真实视频计费、支付、预订。
- push 或合并 `main`。
- 远程仓库分支保护的实际管理操作。

## Business rules and edge cases

- 顺序固定为 MDD 后 E2E，不能并行或反转。
- MDD 失败时不得启动 E2E。
- E2E 失败或进程中断时必须失败关闭。
- 本次按用户要求，每次 push 都执行 E2E，不设置文档-only 跳过。
- E2E 必须执行用户可观察的跨组件流程，不能是空脚本、文件存在检查或单一 Unit Test 别名。
- 所有外部副作用使用 Fake/沙箱并保留幂等与权限验证。

## Permissions and side effects

允许设置当前仓库的 `core.hooksPath=.githooks`。不允许真实外部写入、push 或 merge main。

## Failure and recovery behavior

失败报告写入 `.reports/quality/`。重新修复后再次执行同一命令，不通过环境变量静默绕过阶段。

## Acceptance criteria

- Hook Contract Tests 覆盖成功、MDD 短路、E2E 失败、中断和报告。
- `test:e2e` 覆盖独立 Session、Travel、Creative、VideoJob 幂等、Memory 隔离和授权 Handoff。
- clean checkout 的 frozen install 成功。
- 根 format、lint、typecheck、测试、覆盖率、Eval、边界和 E2E 全部通过。
- Hook 已安装并通过成功/故意失败演练。

## Test/Eval plan

- Vitest Hook Contract Tests。
- Vitest 本地 E2E Project。
- 子进程 Fixture 验证严格阶段顺序与退出码。
- Fake Provider、Memory、Browser、Gateway 和 Artifact Store。

## Confirmed decisions

- 新增真实 E2E 命令，不以“缺少命令”作为长期阻断方案。
- pnpm、TypeScript、Vitest、原生 `core.hooksPath`。
- 每次 push 均执行 E2E。
- 本阶段仅本地 Fake/沙箱，无真实供应商。

## Explicit assumptions

- Node.js 22 与 pnpm 10 可用。
- CI 配置可以提交，但远程 Required Check/分支保护需仓库管理员启用。

## Open questions

无阻塞问题。
