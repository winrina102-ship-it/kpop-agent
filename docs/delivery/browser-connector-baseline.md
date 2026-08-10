# Delivery: Browser Connector 安全基线

> 状态：Complete
> 分支：`codex/browser-connector`
> Worktree：`/Users/d-robotics/Documents/kpop-workspace-worktrees/browser-connector`
> 日期：2026-08-10

## Delivered

- 定义供应商中性的 `BrowserReader`、`BrowserAction`、`BrowserDriver`、Session、审计和原子幂等 Port。
- 实现确定性 read/write 分类；点击、输入、上传、发送、发布和预订全部视为 write。
- 实现仅 HTTPS、无 URL 凭据、精确 hostname allowlist；初始目标和每个重定向目标逐次复检。
- 实现确认票据校验，绑定 user、action、target、稳定参数 SHA-256 摘要与有效期。
- 实现 user、agent、task、session 四维 Session 隔离。
- 实现原子 `executeOnce` 幂等契约及内存 Fake；并发相同请求合并为单次 Driver 调用，键复用于不同请求则拒绝。
- 实现稳定错误分类及不保存参数正文的允许、拒绝、重放、失败审计。
- 增加纯内存 Driver、Session、幂等与审计 Fake，不访问网络或真实浏览器。
- 增加 KPopAgentBench 安全 Eval，验证恶意网页文本不能提升权限、伪造确认或触发外部写入。

## Design notes

网页内容仅存在于 `PageSnapshot.text`，没有任何从页面文本到策略、确认或 allowlist 的解析路径。导航 Driver 必须在跟随每一个 URL 前调用 Connector 提供的授权回调。外部动作在进入 Driver 前依次通过 Session、目标、确认和幂等检查。

参数摘要采用递归稳定键排序的 JSON 与 SHA-256。审计只记录作用域 ID、动作、目标、确认 ID、幂等键、结果和错误 code，不记录输入值、Cookie 或认证信息。

## TDD evidence

### Initial Red

命令：

```text
pnpm exec vitest run packages/connectors/browser/test/browser-connector.test.ts
```

结果：32 个测试中 29 个按具体业务断言失败。代表性失败包括 `click` 实际返回 `read`、恶意重定向正常完成、无确认动作调用 Driver、跨用户 Session 正常读取、重复动作得到不同 action ID。模块正常加载，失败不来自缺模块或占位异常。

### Concurrent idempotency Red

命令：

```text
pnpm exec vitest run packages/connectors/browser/test/browser-connector.test.ts -t 'coalesces concurrent'
```

结果：并发重复请求返回 `action-1` 和 `action-2`，Driver 被重复调用；随后将幂等 Port 收敛为原子的 `executeOnce` 契约。

### Green and regression

- Browser package + security Eval：36/36 tests passed。
- Full repository regression：66/66 tests passed。
- Browser production coverage：Statements 93.60%、Branches 90.62%、Functions 100%、Lines 93.60%。

## Commands run

```text
pnpm install --lockfile=false
pnpm exec vitest run packages/connectors/browser/test evals/kpop-agent-bench/security/browser
pnpm exec vitest run packages/connectors/browser/test evals/kpop-agent-bench/security/browser --coverage --coverage.include='packages/connectors/browser/src/**/*.ts' --coverage.thresholds.statements=90 --coverage.thresholds.branches=85 --coverage.thresholds.functions=90 --coverage.thresholds.lines=90
pnpm test
pnpm check:types
pnpm exec tsc -p packages/connectors/browser/tsconfig.json --pretty false
pnpm check:lint
pnpm check:format
pnpm check:boundaries
git diff --check
```

## Side effects and configuration

- 没有真实浏览器、网络、上传、发送、发布、预订或付费调用。
- 没有数据库迁移、环境变量、凭据或根配置变更。
- 安装使用 `--lockfile=false`，未修改 `pnpm-lock.yaml`。

## Known integration notes

- 当前根 workspace glob 是 `packages/*`，本任务受文件所有权限制不能修改；因此位于 `packages/connectors/browser` 的包通过显式 Vitest/TypeScript 路径验证。集成分支需要将 `packages/connectors/*` 纳入 workspace 与根 TypeScript references。
- 生产 allowlist 来源、真实 Session 生命周期、上传大小/类型、内容保留及禁止自动化网站清单仍属于未来 ego-lite Adapter Requirement。
- 本分支没有实现或接入真实 ego-lite Adapter。
