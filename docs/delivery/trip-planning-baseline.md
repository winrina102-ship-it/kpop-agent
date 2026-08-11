# Trip Planning Baseline Delivery

> Branch: `codex/trip-planning-domain`
> Date: 2026-08-10

## Delivered

- Added a verified/plannable gate over a minimal Trip-owned
  `ConcertPlanningProjection` anti-corruption DTO.
- Added deterministic Money validation, timestamp/time-zone validation,
  injected rational FX rates, and injected integer rounding.
- Added read-only hotel, transit, and food search Ports with fixed fakes.
- Added complete and explicit partial guide outcomes, deterministic comparison,
  baseline budget totals, and budget violations.
- Added cancellation/postponement invalidation and refresh diffs for schedule,
  status, added, removed, and expired options.
- Added unit/application tests, a package boundary test, a travel scenario eval,
  and a machine-readable eval declaration.

No real external service was called. The package defines no booking or payment
Port and performs no external write.

Trip Planning has no source or manifest dependency on Fan Discovery. A future
application-layer adapter owns the explicit mapping from Fan Discovery's public
projection to the Trip ACL DTO; that adapter is outside this domain baseline.

## TDD evidence

After the package could load, the first business test failed because a verified,
`on_sale`, explicitly plannable projection returned `false` from the planning
gate (`expected false to be true`). The implementation then made that rule pass
and expanded the suite across the accepted edge cases.

A follow-up architecture test then failed against the production import and
manifest dependency on `@kpop-workspace/fan-discovery`. Introducing the
Trip-owned ACL DTO and removing that dependency made the boundary test pass.

## Verification

- Package tests: 4 files, 21 tests passed.
- Scenario eval: 1 file, 1 test passed.
- Coverage: 96.18% statements/lines, 91.26% branches, 95.83% functions;
  configured thresholds passed.
- Package and root TypeScript checks passed.
- Package architecture and root domain-contract boundary checks passed.
- Repository ESLint and Prettier checks passed without errors.
- `git diff --check` passed.
