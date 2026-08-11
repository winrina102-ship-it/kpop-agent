# Delivery: GitHub Actions Node 24 升级

## Outcome

- Quality gate 的项目运行时从 Node.js 22 升级到 Node.js 24。
- `checkout@v7`、`setup-node@v7`、`upload-artifact@v7` 和 `pnpm/action-setup@v6` 均使用 Node 24 Action runtime。
- CI 契约测试阻止配置退回 `@v4` 或 Node.js 22。

## TDD evidence

- Red：新增契约测试因 `checkout@v4` 和 Node.js 22 按预期失败。
- Green：契约测试 4/4 通过；完整 `pnpm quality:pre-push` 通过。
- GitHub：push 与 pull_request 的两次 `mdd-and-e2e` 均通过，两个 check run 的 annotations 均为空，不再出现 Node.js 20 弃用警告。
