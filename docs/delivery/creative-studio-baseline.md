# Creative Studio baseline delivery

> Branch: `codex/creative-studio-domain`
> Worktree: `/Users/d-robotics/Documents/kpop-workspace-worktrees/creative-studio-domain`
> Date: 2026-08-10

## Delivered

- A framework-free Creative Studio package with Storyboard, localization,
  provider Prompt Pack, and VideoJob domain rules.
- Submit and cancel application use cases with explicit permission,
  confirmation, audit, and idempotency ports.
- In-memory provider, audit, job repository, idempotency, clock, and authorized
  Artifact reader fakes. The Artifact port consumes `ArtifactEnvelopeV1` and
  does not copy Agent Workspace internals.
- A deterministic KPopAgentBench creative baseline fixture for continuity,
  localization, provider compatibility, and side-effect safety.
- No real model, provider, queue, database, storage, network, payment, publish,
  or media operation.

## TDD evidence

The API scaffold loaded successfully before implementation of the first rule.

Red command:

```text
pnpm --filter @kpop-workspace/creative-studio test
```

Expected Red observed:

```text
Storyboard > rejects a declared total that differs from the sum of shot durations
AssertionError: expected function to throw an error, but it didn't
Test Files 1 failed (1); Tests 1 failed (1)
```

This was a business-rule failure: the module loaded and returned a storyboard,
but failed to enforce exact shot-total duration. It was not a missing module,
environment failure, or generic `NOT_IMPLEMENTED` placeholder.

Green command after implementing the acceptance slices:

```text
pnpm --filter @kpop-workspace/creative-studio test
```

Result: 4 files and 24 tests passed.

## Quality evidence

Commands run successfully:

```text
pnpm --filter @kpop-workspace/creative-studio test:coverage
pnpm --filter @kpop-workspace/creative-studio check:types
pnpm test
pnpm check:boundaries
pnpm check:lint
pnpm check:types
pnpm exec prettier --check packages/creative-studio docs/requirements/creative-studio-baseline.md docs/delivery/creative-studio-baseline.md evals/kpop-agent-bench/creative
git diff --check
```

Recorded package coverage before final documentation-only changes:

| Metric     | Result | Gate |
| ---------- | -----: | ---: |
| Statements | 94.66% |  90% |
| Branches   | 93.63% |  85% |
| Functions  | 97.56% |  90% |
| Lines      | 94.66% |  90% |

The full workspace test run passed 54 tests across Creative Studio and Shared
Contracts. The boundary checker reported zero violations. Root lint completed
with zero errors; its three warnings came from generated, ignored package-local
coverage HTML files and are not tracked.

## Design notes

- Duration, terminology preservation, capability evaluation, permissions,
  confirmation validity, state transitions, and idempotency are deterministic
  TypeScript rules, never prompts.
- The idempotency port claims before provider access. Identical completed input
  returns the saved job without another call; changed input under the same key
  is rejected. Failed provider calls release an unfinished claim for an
  explicitly confirmed retry.
- Audit records contain identifiers, outcomes, timestamps, and stable error
  codes only; prompt bodies and confirmation contents are excluded.
- Provider capabilities are data, keeping vendor DTOs and SDKs outside the
  domain and application layers.

## Deferred work and risks

- A production idempotency adapter must make claim/complete operations atomic
  and define recovery for abandoned in-progress claims.
- Provider selection, content safety, retries, pricing, asset retention, manual
  editing, and publishing need separate requirement gates.
- The repository root TypeScript project does not reference this package; the
  package-specific typecheck is therefore the authoritative check in this
  branch until integration updates root references.

## Configuration and migrations

No runtime configuration, secrets, database migrations, root configuration, or
lockfile changes were made. Dependencies were installed locally with
`pnpm install --lockfile=false` only to run the quality gates.
