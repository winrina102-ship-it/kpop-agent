# Integration E2E Gate 实施计划

> 状态：Approved
> 分支：`codex/integration-e2e-gate`

## 目标

提供真实、稳定的 `pnpm test:e2e` 命令，并让版本化 pre-push Hook 严格执行 `MDD → E2E`。命令缺失、MDD 失败或 E2E 失败均阻止 push；不得使用空命令或仅检查文件存在冒充 E2E。

## 范围

- 集成现有领域、应用、Gateway、Web 与 Connector 基线。
- 统一 pnpm workspace、lockfile、根类型检查和质量命令。
- 使用本地 Fake/沙箱运行跨上下文 E2E，不调用真实外部服务。
- 实现机器可读 MDD 与 pre-push 报告。
- 提供原生 `.githooks/pre-push` 薄入口和安装命令。

## TDD 顺序

1. Hook/命令契约测试先因能力不存在而 Red。
2. 编排顺序和失败短路测试先 Red，再实现质量脚本。
3. 端到端用户流程测试先执行，再补足集成适配与 Fixture。
4. 运行 clean frozen install、MDD、E2E 和 Hook 成功/失败路径。

## 验收标准

- `pnpm test:e2e` 运行真实跨包流程并返回准确退出码。
- `pnpm quality:pre-push` 仅在 MDD 成功后启动 E2E。
- E2E 失败、MDD 失败和中断均以非零退出，阻止 push。
- `.githooks/pre-push` 只调用版本化核心脚本。
- 本地 Hook 与 CI 复用相同根命令。
- 不产生真实付费、消息、浏览器写入或供应商任务。
