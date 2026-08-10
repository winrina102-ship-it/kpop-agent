# Requirement: Information Acquisition Baseline

> Status: Ready for TDD
> Confirmed: 2026-08-06

## Goal

Provide deterministic, traceable ingestion and verification of external facts so
downstream contexts consume evidence-backed projections rather than raw page
content.

## User scenario

An information-acquisition application records observations from normalized
source snapshots, reconciles current evidence, and returns a stable v1 fact
projection together with an explainable decision reason.

## In scope

- Validate sources and UTC observation times.
- Record observations idempotently while retaining append-only evidence history.
- Detect reuse of an idempotency key with a different semantic payload.
- Publish a deterministic `FactObserved` event only after a new observation is
  stored successfully.
- Calculate freshness with an injected clock and predicate-specific TTL policy.
- Reconcile rumor, official cancellation/postponement, and same-tier conflicts.
- Produce `VerifiedFactProjectionV1` from `@kpop-workspace/domain-contracts`.
- Exercise the rules with deterministic fakes and frozen JSON fixtures.

## Out of scope

- Browser, search, ticketing, social-network, database, queue, or network adapters.
- Ownership of Artist, Concert, TripPlan, or other downstream aggregates.
- Live source scoring, scraping budgets, human-review UI, and persistent storage.
- Payments, bookings, message sending, or any other external side effect.

## Inputs and outputs

An observation contains a caller-assigned observation ID and idempotency key, a
typed fact subject, predicate, JSON value, normalized source, UTC `observedAt`,
and evidence. Recording returns the canonical observation and whether it was
new; a newly stored observation also produces one internal `FactObserved`
event. Verification returns a decision with status, reason code, participating
evidence, freshness records, and a stable shared-contract projection.

## Business rules and edge cases

- Source and `observedAt` are mandatory; timestamps must be ISO 8601 UTC (`Z`).
- Source tiers, from strongest to weakest, are `official`, `primary`,
  `secondary`, and `rumor`.
- Reusing an idempotency key with the same semantic observation is idempotent.
  New evidence is appended once; existing evidence is never overwritten.
- `FactObserved` is published once after a successful new repository write.
  Repository failure and idempotent retry publish no success event.
- Reusing an idempotency key with a different subject, predicate, value, source,
  or observation time fails with `IDEMPOTENCY_PAYLOAD_CONFLICT`.
- Freshness uses `now - observedAt <= TTL`. Future observations are invalid.
- TTL is injected by predicate. The test baseline uses 24 hours for
  `ticketStatus` and 72 hours for other concert facts; production policy is not
  fixed by this package.
- Rumor-only evidence never produces `verified`.
- A newer fresh official `cancelled` or `postponed` observation wins over an
  older `on_sale` observation.
- Different fresh values at the same highest source tier are `disputed`.
- Otherwise, mutually consistent fresh non-rumor evidence at the highest tier
  is `verified`; no fresh evidence is `unverified`.
- Decisions expose stable reason codes rather than relying on prose.

## Data, memory and privacy

Only synthetic fixtures and normalized fact metadata are stored in Git. The
baseline has no user memory, personal data, database, or retention side effect.

## Permissions and side effects

The use cases are local and deterministic. The event sink is an injected
application Port backed only by a test fake in this baseline. There is no
network access or external write, so user confirmation and external idempotency
are not applicable. The observation idempotency key protects the local
application boundary.

## Failure and recovery behavior

Invalid observations fail before repository mutation with a categorized domain
error. An idempotency collision preserves the original observation and evidence
history. A repository failure is propagated and cannot publish a `FactObserved`
success event. Verification returns an explicit unverified/disputed decision
instead of fabricating certainty.

## Performance and cost budget

The baseline uses an in-memory fake and a linear scan of observations in one
fact set. There are no provider calls or monetary costs. Persistent indexing and
high-volume limits are deferred to an adapter requirement.

## Acceptance criteria

1. Missing source or observation time and non-UTC timestamps are rejected.
2. Identical retries return one canonical observation and append unique
   evidence; a changed payload under the same key is rejected.
3. Freshness is reproducible using injected clock and TTL policy.
4. Rumor-only facts cannot be verified.
5. New official cancellation/postponement overrides old on-sale evidence.
6. Conflicting values at the same strongest tier are disputed with all
   participating evidence and a reason code.
7. Verification emits a valid `VerifiedFactProjectionV1` matching a frozen
   fixture.
8. A successful new repository write publishes one `FactObserved`; repository
   failure and idempotent retry publish none.

## Test/Eval plan

- Domain unit tests cover validation, freshness, and deterministic resolution.
- Application tests use an in-memory observation repository and fixed clock for
  idempotent recording, repository-failure event ordering, and projection
  creation.
- A frozen official-cancellation fixture proves status, evidence, reason, and
  shared projection shape without network access.
- Run package tests and coverage, TypeScript, repository lint/format and boundary
  checks, then `git diff --check`.

## Confirmed decisions

The user approved the recommended Wave 1 defaults: UTC timestamps, schema v1,
deterministic rules, fakes/fixtures only, no real provider, payment, booking,
message, or browser side effect.

The implementation-plan baseline already declares `FactObserved` as a domain
event. The follow-up clarification requires an Application test proving that a
Repository failure cannot emit that success event.

## Explicit assumptions

- JSON values are compared structurally with object keys normalized; array order
  remains meaningful.
- Evidence uniqueness is `(sourceId, sourceUri, observedAt, claim)`.
- `cancelled`, `postponed`, and `on_sale` are normalized ticket-status values.
- Projection IDs and run IDs are caller supplied because random ID generation is
  outside the deterministic domain.

## Open questions

None block this baseline. Production TTL values, source registry governance,
human review, persistence, and live provider selection require separate
requirements.
