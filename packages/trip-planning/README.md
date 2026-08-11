# Trip Planning

Deterministic Trip Planning bounded-context baseline for verified K-pop concert
projections. The package compares read-only stay, transit, and food candidates;
calculates integer-minor-unit budgets through injected FX and rounding Ports;
and explains partial or invalidated guides.

It accepts a Trip-owned anti-corruption projection. A future application adapter
maps upstream discovery results into that DTO, so this bounded context has no
compile-time or manifest dependency on Fan Discovery. It contains no booking,
payment, persistence, or supplier SDK.

## Checks

```bash
pnpm --filter @kpop-workspace/trip-planning test
pnpm --filter @kpop-workspace/trip-planning test:coverage
pnpm --filter @kpop-workspace/trip-planning check:types
pnpm --filter @kpop-workspace/trip-planning check:boundaries
pnpm --filter @kpop-workspace/trip-planning eval:smoke
```
