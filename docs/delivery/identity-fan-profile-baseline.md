# Identity & Fan Profile Baseline Delivery

> Branch: `codex/identity-fan-profile-domain`
> Date: 2026-08-06
> External services: none

## Delivered scope

- Deterministic private fan-profile ownership and optimistic versioning.
- Cross-user and cross-Agent denial for private reads and writes.
- Field-level consent grant/revoke with no implicit expiration.
- Minimal read-only `FanProfileProjectionV1` validated through
  `@kpop-workspace/domain-contracts`.
- Canonical-payload idempotency for profile, preference, grant, and revoke
  mutations: identical retry reuses the original result; mismatched reuse is
  rejected.
- Repository, clock, ID, audit, and idempotency ports with in-memory Fakes.
- A package-local dependency boundary check that rejects infrastructure SDKs.

## TDD evidence

### Red

Command:

```text
pnpm --filter @kpop-workspace/identity-fan-profile test
```

Result: 1 test file failed, 8 tests failed. Every test loaded successfully and
failed on the explicit behavioral error `NOT_IMPLEMENTED: createProfile is not
implemented`; there were no missing-module, dependency, fixture, or discovery
failures.

### Green and refactor

The smallest domain/application behavior was implemented behind ports. The
initial Green run passed 8/8 tests. Refactor added explicit Port interfaces, a
package boundary check, canonical idempotency, and additional denial/replay
coverage. The final suite passes 10/10 tests.

## Verification

Run from the worktree root:

```text
pnpm --filter @kpop-workspace/identity-fan-profile test:coverage
pnpm --filter @kpop-workspace/identity-fan-profile check:types
pnpm --filter @kpop-workspace/identity-fan-profile check:lint
pnpm --filter @kpop-workspace/identity-fan-profile check:format
pnpm --filter @kpop-workspace/identity-fan-profile check:boundaries
pnpm check:boundaries
git diff --check
```

Final package coverage:

| Metric     | Result | Required |
| ---------- | -----: | -------: |
| Statements | 97.38% |      90% |
| Branches   | 93.47% |      85% |
| Functions  |   100% |      90% |
| Lines      | 97.38% |      90% |

## Security and privacy notes

- Audit records contain metadata only and never preference values.
- A downstream context receives exactly its requested authorized subset.
- Revocation blocks every newly requested projection immediately.
- The Fakes make no network, database, message, payment, or provider call.

## Known limitations and follow-ups

- Authentication is trusted upstream; no provider integration exists.
- Consent expiration, minor-account rules, retention, deletion/export, and
  production persistence require separate clarification and implementation.
- Runtime boundary input validation belongs in a future delivery adapter. This
  package exposes strict TypeScript commands and validates the shared outgoing
  projection at runtime.
- The current in-memory Fakes are for tests and local orchestration only; they
  do not provide durable multi-process transactions.
