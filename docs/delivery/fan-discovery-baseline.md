# Fan & Discovery Baseline Delivery

> Status: Complete locally
> Branch: `codex/fan-discovery-domain`
> Date: 2026-08-10

## Delivered scope

- Added the `@kpop-workspace/fan-discovery` TypeScript package with strict package
  compilation and isolated Vitest/coverage commands.
- Added a pure `ArtistCatalog` with explicit alias normalization, alias ownership,
  and member-to-group lookup.
- Added deterministic 64-bit concert identity, the seven-state concert lifecycle,
  stale/equal-time conflict handling, terminal cancellation, and explicit invalid
  transition results.
- Added deterministic multi-source Evidence merge and duplicate replacement by the
  newest observation.
- Added `ConcertDiscoveryService`, `ConcertRepository`, and
  `InMemoryConcertRepository` for atomic fact refresh and read-only discovery.
- Consumed `FanProfileProjectionV1`, `VerifiedFactProjectionV1`, and `EvidenceV1`
  from Shared Contracts without changing that package.
- Added consent-scope checks, favourite-artist ranking and explanations, freshness
  filtering, deterministic sorting, and result limits.
- Added a fixture-only KPopAgentBench discovery smoke suite. No network, browser,
  purchase, booking, or external write was performed.

## TDD evidence

### Domain Red

Command:

```text
pnpm --dir packages/fan-discovery test
```

Observed: 13 tests loaded and ran; 11 failed on business assertions. The failures
covered NFKC normalization, stable ID normalization, stale state suppression,
terminal cancellation, Evidence de-duplication, and plannability. There were no
missing-module, environment, or `NOT_IMPLEMENTED` failures.

### Domain Green

The same command passed 13/13 after the smallest lifecycle/catalog implementation.
Additional state-matrix and boundary cases were then added during refactor.

### Application Red

Command:

```text
pnpm --dir packages/fan-discovery test
```

Observed: domain tests remained green; 3 of 6 application tests failed on missing
preference ranking/explanation, freshness/limit behaviour, and query validation.
Projection parsing, repository refresh, and module loading were already functional.

### Application Green and refactor

The service implemented deterministic profile matching, query controls, atomic input
validation, and sorting. The final suite contains domain, application, architecture,
and scenario-eval tests.

## Final verification

The delivery was verified with:

```text
pnpm --dir packages/fan-discovery test
pnpm --dir packages/fan-discovery eval:smoke
pnpm --dir packages/fan-discovery test:coverage
pnpm --dir packages/fan-discovery check:types
pnpm --dir packages/fan-discovery check:boundaries
pnpm test
pnpm check:lint
pnpm check:format
pnpm check:boundaries
git diff --check
```

Observed final results:

- Fan & Discovery: 27/27 tests passed; deterministic scenario eval: 1/1 passed.
- Full workspace regression: 57/57 tests passed.
- Fan & Discovery coverage: 98.38% statements, 95.52% branches, 100%
  functions, and 98.38% lines, exceeding the 90/85/90/90 threshold.
- Package and root TypeScript/lint/format checks pass.
- Both the package-specific infrastructure boundary test and the existing Shared
  Contracts boundary check pass.
- The worktree contains no lockfile change and no files outside the approved scope.

## Side effects and operational notes

- `pnpm install --lockfile=false` was used to create local workspace links; the lockfile
  was not modified.
- Repositories are in-memory fakes only. There is no persistence migration or rollback.
- The 64-bit deterministic ID has a theoretical hash-collision risk; a future public
  identifier service can introduce collision detection without changing event matching
  inputs.
- Locale-specific transliteration, fuzzy identity matching, production freshness
  defaults, demographic restrictions, and real acquisition adapters remain explicitly
  out of scope.
