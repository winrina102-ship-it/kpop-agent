# Requirement: GitHub Actions Node 24 升级

> 状态：Ready for TDD

## Goal

消除 Quality gate 中 Action runtime 的 Node.js 20 弃用警告，并让项目 CI 在 Node.js 24 上执行。

## In scope

- 升级 Quality gate 使用的官方 GitHub Actions 与 pnpm setup Action。
- 将项目 CI 的 `node-version` 从 22 升级到 24。
- 保持现有 `MDD → E2E` 顺序、报告和分支保护检查名称不变。

## Out of scope

- 修改应用业务逻辑、领域契约或本地最低 Node.js 版本声明。
- 修改分支保护规则或其他工作流。

## Acceptance criteria

- `checkout@v7`、`setup-node@v7`、`upload-artifact@v7`、`pnpm/action-setup@v6`。
- CI 项目运行时为 Node.js 24。
- Quality contract、完整 pre-push gate 与远端 `mdd-and-e2e` 全部通过。
- 新的 GitHub Actions 运行不再产生 Node.js 20 弃用警告。

## Test plan

- 先让 CI workflow contract 因旧版本失败，再升级配置使其通过。
- 执行 `pnpm quality:pre-push`。
- 推送草稿 PR 并检查 GitHub Actions annotations。

## Confirmed decisions

- 使用 2026-08-11 官方仓库当前 Node 24 runtime 版本。
- 保持 pnpm 版本为 10.28.2。

## Open questions

无。
