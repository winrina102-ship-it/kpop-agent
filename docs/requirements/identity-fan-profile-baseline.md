# Requirement: Identity & Fan Profile Baseline

> Status: Ready for TDD
> Confirmed: 2026-08-06
> Branch: `codex/identity-fan-profile-domain`

## Goal

Provide the deterministic identity, fan-preference, and consent rules required
to personalize downstream experiences without leaking private data across users
or Agent boundaries.

## User scenario

An authenticated user maintains a private fan profile through its owning Agent.
The user may grant a downstream bounded context access to selected profile
fields for one stated purpose, revoke that access, and obtain a projection that
contains only the fields needed by the current task.

## In scope

- A fan-profile aggregate with versioned preference updates.
- User and owning-Agent isolation for private profile access and mutation.
- Field-level consent grant and revocation.
- Consent with no implicit expiration.
- Idempotent mutation commands: an identical key and payload reuses the prior
  result; the same key with a different payload is rejected.
- A minimal `FanProfileProjectionV1` built with
  `@kpop-workspace/domain-contracts`.
- Repository, clock, ID, idempotency, and audit ports with in-memory Fakes.
- Deterministic domain and application tests; no network or real clock.

## Out of scope

- Login, authentication-provider, minor-account, UI, database, MemoryLake, MCP,
  queue, or external Agent Runtime integrations.
- Consent expiration, data retention/deletion workflows, and migrations.
- Real external writes, messages, payments, reservations, or provider calls.
- Changes to the shared v1 contract or root workspace configuration.

## Inputs and outputs

Inputs use opaque user, profile, consent, run, and idempotency IDs. Preference
fields are limited to the shared `ProfileField` vocabulary. Mutations return an
immutable domain snapshot. Projection output is validated by the shared
`fanProfileProjectionSchema` before it crosses the context boundary.

The authenticated identity is supplied by a trusted upstream delivery layer;
this baseline compares it deterministically but does not authenticate it.

## Business rules and edge cases

- Only the owning user acting through the profile's owning Agent may read or
  mutate the private profile.
- Downstream Agents never read the private aggregate; they receive a projection
  only after an active, matching consent grant.
- Consent is scoped by owner, source `identity`, target context, purpose, and a
  unique field set.
- Requested projection fields may be a subset of the grant and the output must
  contain exactly that subset; empty projections are rejected.
- A revoked grant authorizes no subsequent projection.
- No `expiresAt` is manufactured when consent is granted.
- Missing fields, fields outside the grant, version conflicts, cross-user
  access, and cross-Agent access fail closed.
- Reusing an idempotency key with a semantically identical payload returns the
  original result without another state write or audit entry. Reusing it with a
  different payload returns an idempotency conflict.

## Data, memory and privacy

All test data is synthetic and held by in-memory Fakes only. Private profile
state never appears in the audit payload; audit records contain actor, action,
resource, outcome, idempotency key, and timestamp metadata. Private data is not
shared unless an explicit active consent covers the exact exported fields.

## Permissions and side effects

Profile and consent persistence plus audit recording are explicit port calls.
There are no external side effects. Grant and revoke are user-controlled. A
projection is read-only and does not widen or renew consent.

## Failure and recovery behavior

Failures use classified application errors and do not partially mutate state.
Optimistic-version conflict and idempotency conflict are non-retryable without
changing the command. A missing or revoked consent must be re-granted with a
new command before sharing can resume.

## Performance and cost budget

No external cost is permitted. Fake operations and deterministic policy checks
are expected to complete in process with linear work in the small requested
field set.

## Acceptance criteria

1. Tests prove cross-user private reads and writes are denied.
2. Tests prove a non-owning Agent cannot read or update a private profile.
3. Tests prove consent shares only named fields with the named target and
   purpose, and that revocation immediately blocks new projections.
4. Tests prove newly granted consent has no default expiration.
5. Tests prove identical idempotent mutation retries reuse the original result
   without duplicate persistence or audit, while key/payload mismatch fails.
6. Tests prove a projection contains exactly the requested, authorized fields
   and validates as `FanProfileProjectionV1`.
7. Tests prove audit Fakes observe successful and rejected security-sensitive
   operations without capturing profile values.
8. Package tests and coverage, TypeScript, lint, format, boundary checks, and
   `git diff --check` pass.

## Test/Eval plan

- Domain unit tests cover ownership, Agent isolation, field updates, consent
  state transitions, unique scopes, and optimistic versions.
- Application tests use only Fakes and cover authorization, projection,
  auditing, and idempotent replay/conflict behavior.
- Contract assertions parse every produced projection with the shared schema.
- The Red run must fail on behavioral assertions against a deliberately
  incomplete implementation, not because a module or dependency is missing.

## Confirmed decisions

- Private data is not shared by default.
- Consent is revocable and has no default expiration.
- Cross-context schema version is `1.0`.
- UTC ISO 8601 timestamps are used.
- Only Fakes are implemented in this baseline.
- No push, merge, or real external service call is authorized.

## Explicit assumptions

- The delivery layer provides a trustworthy authenticated user ID; provider
  selection is deferred.
- `identity-agent` is the initial owning Agent for newly created profiles.
- A downstream bounded context maps to its corresponding Agent outside this
  package; this package authorizes the context named by the consent.
- Consent remains active until explicitly revoked because expiration is
  intentionally outside this baseline.

## Open questions

None block this baseline. Identity-provider choice, minor policy, retention,
deletion, and production persistence must pass a new clarification gate before
implementation.
