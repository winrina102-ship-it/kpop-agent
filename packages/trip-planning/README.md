# Trip Planning

Deterministic Trip Planning bounded-context baseline for verified K-pop concert
projections. The package compares read-only stay, transit, and food candidates;
calculates integer-minor-unit budgets through injected FX and rounding Ports;
and explains partial or invalidated guides.

It consumes Fan Discovery only through the package's public projection type and
contains no booking, payment, persistence, or supplier SDK.

## Checks

```bash
pnpm --filter @kpop-workspace/trip-planning test
pnpm --filter @kpop-workspace/trip-planning test:coverage
pnpm --filter @kpop-workspace/trip-planning check:types
pnpm --filter @kpop-workspace/trip-planning check:boundaries
pnpm --filter @kpop-workspace/trip-planning eval:smoke
```
