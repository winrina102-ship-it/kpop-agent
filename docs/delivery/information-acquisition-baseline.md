# Delivery: Information Acquisition Baseline

> Branch: `codex/information-acquisition-domain`
> Date: 2026-08-06

## Outcome

Implemented a framework-independent Information Acquisition bounded-context
baseline with normalized observations, append-only evidence, deterministic
freshness and conflict resolution, repository/clock/TTL ports, an in-memory
fake, and shared-contract `VerifiedFactProjectionV1` output.

## Requirement gate

`docs/requirements/information-acquisition-baseline.md` was marked Ready for
TDD before tests or production implementation. It records the approved Wave 1
defaults, scope, non-goals, failure behavior, side-effect policy, acceptance
criteria, and deferred production decisions.

## TDD evidence

### Red

Command:

```text
pnpm --filter @kpop-workspace/information-acquisition test
```

Observed failure before any `src` implementation existed:

```text
FAIL test/information-acquisition.test.ts
Error: Cannot find module '../src/index.js'
Test Files 1 failed (1)
```

This was the expected failure: the acceptance tests and frozen fixtures were
discoverable, but the Information Acquisition capability had not been
implemented.

### Green

The same package test passed all nine tests after the smallest domain,
application, and fake-port implementation. The repository-wide test run passed
39 tests across three test files.

## Delivered behavior

- Missing/invalid source and missing/non-UTC observation time fail closed.
- Semantic retries are idempotent; unique evidence is appended and repeated
  evidence is not duplicated.
- Changed payload under an existing idempotency key fails with
  `IDEMPOTENCY_PAYLOAD_CONFLICT` without mutating the canonical record.
- Predicate TTL and current time are injected; expired and future observations
  have deterministic outcomes.
- Rumor-only evidence remains unverified.
- A newer official cancellation/postponement supersedes older on-sale evidence.
- Same-strongest-tier conflicts are disputed with participating evidence.
- Every decision exposes a stable reason code.
- The official-cancellation frozen fixture produces a shared-contract-valid v1
  projection.

## Verification

```text
pnpm --filter @kpop-workspace/information-acquisition test
pnpm --filter @kpop-workspace/information-acquisition test:coverage
pnpm --filter @kpop-workspace/information-acquisition check:types
pnpm test
pnpm check:types
pnpm check:lint
pnpm check:format
pnpm check:boundaries
git diff --check
```

Package coverage after refactor: 96%+ statements/lines, 90%+ branches, and 100%
functions, above the configured 90/85/90/90 thresholds.

## Boundary and side-effect review

Domain and application code import only the shared contracts and local inward
dependencies. There is no Pi, MCP, database, queue, web framework, browser,
provider SDK, network request, random clock, or external side effect. All test
data is synthetic.

## Deferred risks

- Source registry governance and production source-tier assignment remain open.
- Production TTL values require product and operations approval.
- Persistent repository concurrency, indexing, audit retention, and migration
  behavior require an adapter-specific requirement.
- Human review and disputed-fact UX are not part of this baseline.
