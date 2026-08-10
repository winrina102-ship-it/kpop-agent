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

### Initial Red (not accepted as TDD evidence)

Command:

```text
pnpm --filter @kpop-workspace/information-acquisition test
```

The first implementation commit recorded this failure before any `src`
implementation existed:

```text
FAIL test/information-acquisition.test.ts
Error: Cannot find module '../src/index.js'
Test Files 1 failed (1)
```

This proves only missing scaffolding. It does **not** meet the repository's TDD
gate because no business assertion executed. It is retained here for an honest
audit trail and is not claimed as valid Red evidence.

### Remediation Red (business assertion)

After the initial commit, an Application test was added without changing
production code. It runs a successful repository write followed by a failing
repository write through the same event fake and asserts that exactly one
`FactObserved` success event exists.

Command:

```text
pnpm --filter @kpop-workspace/information-acquisition test
```

Observed failure:

```text
FAIL record observation > publishes FactObserved only after repository success
AssertionError: expected [] to deeply equal [ { schemaVersion: '1.0', ... } ]
Test Files 1 failed (1)
Tests 1 failed | 9 passed (10)
```

The module loaded and the previous nine tests passed. The failure was the
specific missing business behavior: a successful new observation published no
`FactObserved` event. The test simultaneously protects the rejection path by
requiring repository failure not to increase the event count.

### Green

The same package command passed all ten tests after adding the minimal
`FactEventSink` Port and publishing only after `saveIdempotently` reports a new
record. An idempotent retry and a rejected repository write publish no event.
The repository-wide test run passed 40 tests across three test files.

## Delivered behavior

- Missing/invalid source and missing/non-UTC observation time fail closed.
- Semantic retries are idempotent; unique evidence is appended and repeated
  evidence is not duplicated.
- A new observation publishes one deterministic `FactObserved` after repository
  success; repository failure and idempotent retry publish none.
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
- A persistent adapter must use a transactional outbox (or equivalent atomic
  mechanism) to close the save-success/event-publish-failure gap; this fake-only
  baseline intentionally does not claim that infrastructure guarantee.
- Human review and disputed-fact UX are not part of this baseline.
