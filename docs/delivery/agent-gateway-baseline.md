# Delivery: Agent Gateway Baseline

> Branch: `codex/agent-gateway-baseline`
> Date: 2026-08-10

## Delivered scope

- Added `@kpop-workspace/gateway-contracts` as the only public request,
  response, error, and SSE event contract for Web and connector consumers.
- Added public Agent Host, Workspace Access, Event Store, Clock, and Timeout
  ports without importing Agent Workspace entities.
- Added explicit Travel/Creative routing, session ownership enforcement,
  confirmation enforcement, idempotent starts, stable errors, run routing,
  cancellation propagation, fixed-window limiting, and timeout mapping.
- Added an in-process HTTP `inject` adapter for versioned start/cancel endpoints
  and ordered SSE cursor recovery.
- Added deterministic fakes. No database, network, real Agent, or external side
  effect is used.
- Added an enforced dependency-direction rule: production modules cannot import
  the testing Fake layer. The stable host-timeout signal is owned by the
  production error boundary and consumed by timeout adapters.

## TDD evidence

Requirement status was set to `Ready for TDD` before behavior implementation.

Initial Red command:

```text
pnpm exec vitest run apps/agent-gateway/test/gateway.red.test.ts
```

The module loaded successfully and failed only on the intended public business
contract: `UNKNOWN_AGENT` returned message `Agent unavailable` and
`retryable: true`, while the required stable response was
`Unknown agent type` and `retryable: false`. The subsequent implementation made
that assertion pass before the remaining scenarios were expanded.

The follow-up architecture Red loaded all modules and reported exactly
`gateway.ts` because production imported `src/testing/fakes`. Moving the stable
timeout signal to `src/errors.ts` made the dependency-direction test Green.

## Verification

| Check                        | Result                                                           |
| ---------------------------- | ---------------------------------------------------------------- |
| Gateway + consumer tests     | 23/23 passed                                                     |
| Full workspace regression    | 53/53 passed                                                     |
| Agent Gateway coverage       | 98.66% statements, 91.66% branches, 100% functions, 98.66% lines |
| Gateway Contracts coverage   | 100% statements, branches, functions, and lines                  |
| Agent Gateway TypeScript     | Passed                                                           |
| Gateway Contracts TypeScript | Passed                                                           |
| Scoped ESLint                | Passed with zero errors                                          |
| Scoped Prettier              | Passed                                                           |
| Domain boundary check        | Passed with zero violations                                      |
| `git diff --check`           | Passed                                                           |

Coverage commands use package-local Vitest configs so generated reports remain
scoped to the delivered production code and the repository root configuration
is unchanged.

## Safety and limitations

- In-memory idempotency and run routing are baseline-only and are not suitable
  for a horizontally scaled deployment.
- Authentication is represented by a trusted actor header at the delivery
  boundary; verification against a real identity provider is intentionally not
  included.
- Timeout behavior is enforced through an injected port. Production timer and
  distributed limiter adapters require separate infrastructure requirements.
- SSE recovery depends on an Event Store port honoring retention; production
  retention and backpressure policy remain future work.
