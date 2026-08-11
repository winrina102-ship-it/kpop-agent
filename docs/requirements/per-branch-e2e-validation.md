# Requirement: 原始分支逐项端到端验证矩阵

> 状态：Verified

## Goal

在当前集成主线上，为原先未执行独立 E2E 的 11 个业务与 Connector 分支建立可长期运行、可追溯的端到端验证。

## In scope

- contracts、identity、information acquisition、agent workspace、fan discovery、creative studio、agent gateway、trip planning、web、telegram、browser。
- 每个原分支对应一个独立 E2E 文件、独立执行结果和报告条目。
- `pnpm test:e2e` 执行完整矩阵；pre-push 与 CI 继续通过该命令强制执行。

## Out of scope

- 修改已经合并的旧分支历史。
- 真实 Telegram、浏览器写入、视频计费、支付、预订或外部网络副作用。
- 用 Unit Test、文件存在检查或空脚本冒充 E2E。

## Business rules

- 测试必须从公开 driving boundary 进入，经过实际 application/domain code，并观察输出、持久化、审计或 Fake driven adapter。
- 每个场景必须独立运行，某个场景失败不能阻止其余场景生成结果。
- 任一场景失败时 `test:e2e` 返回非零，并让 push/CI 失败关闭。
- 报告写入 `.reports/quality/e2e-branches.json`，包含原分支名、测试文件、状态、退出码和时间。

## Branch matrix

1. `codex/contracts-domain-baseline`
2. `codex/identity-fan-profile-domain`
3. `codex/information-acquisition-domain`
4. `codex/agent-workspace-domain`
5. `codex/fan-discovery-domain`
6. `codex/creative-studio-domain`
7. `codex/agent-gateway-baseline`
8. `codex/trip-planning-domain`
9. `codex/web-workspace-shell`
10. `codex/telegram-connector`
11. `codex/browser-connector`

## Acceptance criteria

- 命令与报告契约测试先 Red 后 Green。
- 11 个分支条目全部执行并通过，各自至少包含一个真实 E2E 场景。
- 完整 `pnpm quality:pre-push` 通过。
- GitHub `mdd-and-e2e` 通过并保留逐分支报告 artifact。

## Permissions and side effects

所有外部端口使用 Fake 或内存实现；不产生真实外部写入或费用。

## Open questions

无。

## Verification evidence

- Red：矩阵命令契约因 runner 不存在而失败；失败续跑契约因只执行 11 项、未保留 2 个既有集成套件而失败。
- Green：`pnpm test:e2e` 通过，报告为 11/11 个分支、2/2 个既有集成套件通过。
- Gate：`pnpm quality:pre-push` 严格按 MDD → E2E 顺序执行并通过。
- CI：push run `31464459314` 与 PR run `31464510460` 均通过；PR run 的 `quality-reports` artifact `9091017194` 已核验为 11/11 + 2/2 全部通过。
