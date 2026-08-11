# Delivery: 强制执行真实端到端测试的 Pre-push 门禁

## Outcome

- 新增真实 `pnpm test:e2e`，运行跨 bounded context、Gateway 与 Web 的端到端场景。
- 新增 `pnpm mdd:check`，按 lockfile、format、lint、types、unit、contract、integration、coverage、eval、boundaries 的顺序执行。
- 新增 `pnpm quality:pre-push`，严格按 MDD 后 E2E 执行并失败关闭。
- `.githooks/pre-push` 调用统一入口；`pnpm hooks:install` 已将当前仓库的 `core.hooksPath` 设置为 `.githooks`。
- GitHub Actions 在 push 与 pull request 上运行同一个统一入口。
- 阶段结果写入被 Git 忽略的 `.reports/quality/*.json`。

## TDD evidence

### Red

- 命令契约最初 2/2 失败：根 manifest 没有 MDD、E2E 和 pre-push 命令，质量脚本不存在。
- 编排契约最初 4/4 失败：pre-push 入口不存在，无法验证顺序、短路和中断行为。
- CI 契约先因 `.github/workflows/quality.yml` 不存在而失败。
- 第一轮 E2E 暴露 Web 测试运行时缺少 React 导入；修复运行时入口后转绿。

### Green

- `pnpm exec vitest run tests/quality`：2 files，7 tests passed。
- `pnpm quality:pre-push`：MDD 的 10 个阶段全部通过，随后 E2E 2 files、3 tests passed。
- `pnpm hooks:install` 后 `git config --get core.hooksPath` 返回 `.githooks`，Hook 文件可执行。

## End-to-end coverage

1. Identity 偏好与 Consent → Information Acquisition 观测与验证 → Fan Discovery → Trip Planning 完整行程。
2. Agent Workspace 授权 Handoff 与跨用户拒绝 → 最小 Artifact/Memory 隔离 → Storyboard、本地化、Prompt Pack → VideoJob 幂等提交，Fake Provider 只调用一次。
3. React WorkspaceShell → GatewayService → Travel/Creative 显式路由，并验证两个 UI session 相互隔离。

所有外部副作用均使用 Fake/本地实现；没有真实 Telegram、浏览器写入、视频计费、支付或预订。

## Operational note

本地 Hook 可以被 Git 的 `--no-verify` 绕过，因此 CI 重复执行相同入口。远程 protected branch 的 Required Check 仍需仓库管理员在托管平台启用。
