# Trip Planning Baseline Requirement Brief

> Status: Ready for TDD
> Branch: `codex/trip-planning-domain`
> Updated: 2026-08-10

## Goal and user scenario

The Travel Agent creates a deterministic, comparable trip guide for a verified,
currently plannable concert. A fan supplies an origin, a budget, and a planning
time. The guide compares lodging, transit, and food candidates without booking,
paying, or writing to any external service.

## Inputs and boundaries

- Concert input is a minimal Trip-owned `ConcertPlanningProjection` ACL DTO. A
  future application adapter maps Fan Discovery's public projection into this
  DTO; Trip Planning does not depend on the Fan package, import its aggregate,
  or access its repository.
- A concert must have `verificationStatus: verified`, `plannable: true`, and a
  lifecycle state that Fan Discovery considers plannable.
- UTC instants use ISO 8601 `Z` timestamps. Local context uses an IANA time zone.
- Budget and quoted prices use valid ISO 4217 codes and safe integer minor units.
- Hotel, transit, food, FX, and rounding behavior are read-only Ports. This
  baseline supplies fixed fakes only.

## Business rules

1. Unverified, disputed, rumoured, postponed, or cancelled concerts cannot
   create a full trip plan.
2. A complete guide contains at least two lodging, two transit, and two food
   options. Fewer candidates produce an explicit `partial` result with category
   shortfalls; no option is invented.
3. Expired price quotes are excluded and contribute to a shortfall when needed.
4. Prices are converted into the requested budget currency with an injected,
   timestamped rational FX quote and an injected integer rounding policy.
5. Options sort deterministically by converted price, then stable option ID.
   The cheapest option in each category forms the deterministic baseline total.
6. A baseline total over budget remains visible with a budget violation. It is
   never silently clamped or represented as affordable.
7. Each option exposes an HTTPS information link, collection time, validity
   time, and conditions. The model has no booking or payment Port.
8. Refreshing a cancelled concert invalidates every prior option. Refreshing a
   postponed concert also invalidates prior options and reports the schedule
   change. Refreshing a still-plannable concert obtains current candidates,
   reports removed/expired and added option IDs, and emits a new revision.

## Failure and partial behavior

- Invalid currency, timestamp, time zone, URL, negative price, or unsafe integer
  is rejected as a classified input error before Port calls.
- Missing FX data is a classified application failure; no assumed rate is used.
- Candidate shortages are a successful partial result, not an exception.
- Fake Ports perform no network, database, booking, payment, or messaging action.

## Acceptance checks

- Tests demonstrate the verified/plannable gate, UTC/IANA validation, integer
  Money conversion with injected FX and rounding, deterministic sorting and
  budget violation behavior.
- Tests demonstrate at least two candidates per category for `complete`, honest
  partial results for shortages, and refresh diffs for cancellation,
  postponement, removed/expired, and added options.
- Package unit/application tests, scenario eval, coverage thresholds, TypeScript,
  lint, formatting, boundary checks, and `git diff --check` pass.

## Non-goals

Real supplier adapters, persistence, maps UI, ticketing, booking, payment,
messaging, automatic refresh scheduling, and cross-agent orchestration are out
of scope.
