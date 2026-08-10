# Requirement: Creative Studio domain baseline

> Status: Ready for TDD
> Confirmed: 2026-08-10

## Goal

Provide a deterministic Creative Studio domain baseline that turns a creative
brief into a validated storyboard, preserves locked terminology across Chinese,
Korean, and English localization, prepares provider-compatible prompts, and
manages video jobs without duplicate or unauthorized provider side effects.

## User scenario

A Creative Agent prepares a short K-pop video from user-owned or explicitly
authorized assets. The user reviews the result and explicitly confirms any paid
provider submission or cancellation. The application reports unsupported
provider capabilities and an auditable job state instead of hiding failures.

## In scope

- Creative brief asset allowlists and storyboard asset references.
- Positive shot durations, contiguous shot ordering, and exact total duration.
- `zh`, `ko`, and `en` localization with exact terminology locks.
- Provider prompt capability evaluation and unsupported-capability reporting.
- A deterministic `VideoJob` state machine.
- Submit and cancel use cases guarded by permission and unexpired, scoped user
  confirmation.
- Idempotent provider submission, including conflicting-payload rejection.
- Public ports and in-memory fakes for provider, audit, idempotency, clock, and
  authorized Artifact lookup.

## Out of scope

- Real model, video provider, queue, database, object storage, or network calls.
- Prompt generation by an LLM, content-safety policy selection, Web editing,
  retries, billing, publishing, and asset retention.
- Agent Workspace internals. Integration is only through an Artifact reader
  port that consumes shared `ArtifactEnvelopeV1` contracts.

## Inputs and outputs

- A brief identifies the project, requested duration and aspect ratio, and the
  asset IDs authorized for the project.
- A storyboard contains ordered shots with positive millisecond durations and
  asset references. Its declared total must equal both the requested brief
  duration and the sum of shot durations.
- Localization input contains source copy, localized copy for `zh`, `ko`, and
  `en`, plus per-language locked spellings.
- A prompt request contains required capabilities; the output identifies the
  provider/version, supported parameters, prompts, and every unsupported
  capability.
- A video submission contains a stable job ID, actor, project, prompt pack,
  idempotency key, permission set, and confirmation. It returns the persisted
  job and whether a provider call was made.

## Business rules and edge cases

- Shots are non-empty, sequence numbers start at one and are contiguous, and
  every duration is a positive integer.
- Every referenced asset must belong to the brief allowlist. Duplicate asset
  references inside a shot are rejected.
- Required localizations are exactly `zh`, `ko`, and `en`. Every configured
  locked spelling must occur verbatim in the corresponding localized copy.
- Prompt preparation reports unsupported duration, aspect ratio, negative
  prompt, or audio capabilities deterministically; it never silently drops
  them.
- Job transitions are `requested -> submitted -> running -> succeeded|failed`
  and `requested|submitted|running -> cancelled`. Terminal states cannot move.
- The same idempotency key and canonical payload returns the first job and
  calls the provider at most once. Reuse with a different payload is a conflict.
- Cancel is idempotent for an already-cancelled job and never calls the provider
  twice for that job.

## Data, memory and privacy

All fakes are process-local and hold synthetic test data only. No user memory
or media bytes are stored. Artifact content is obtained only through the
public Artifact reader port and shared contract type.

## Permissions and side effects

- Submit requires `video:submit`; cancel requires `video:cancel`.
- A confirmation must match actor, action, resource, and payload fingerprint,
  and satisfy `confirmedAt <= now <= expiresAt`.
- Denied and successful attempts are written to the audit port. No valid
  confirmation means no provider call.

## Failure and recovery behavior

Validation, authorization, confirmation, transition, unsupported capability,
and idempotency conflict failures use stable error codes. Provider failures are
audited and leave the job requested so a future explicitly confirmed request
may recover without pretending submission succeeded.

## Performance and cost budget

Validation is in-memory and linear in shots, assets, terms, and capabilities.
Provider call count is the cost hard gate: zero for rejected requests and at
most one for one idempotency key/payload pair.

## Acceptance criteria

1. Storyboard construction rejects duration mismatches, invalid ordering, and
   unauthorized or duplicate asset references.
2. Localization accepts `zh`/`ko`/`en` only when all locked spellings survive.
3. Prompt preparation identifies provider/version/parameters and reports every
   unsupported requested capability.
4. The VideoJob state machine accepts only documented transitions.
5. Submit and cancel reject missing permission or invalid confirmation, audit
   the decision, and cause no external call.
6. Repeated identical submission calls the provider fake once; different input
   under the same key returns `IDEMPOTENCY_CONFLICT`.
7. All production code is framework- and infrastructure-independent and uses
   only `@kpop-workspace/domain-contracts` across bounded contexts.

## Test/Eval plan

- Domain unit tests: storyboard, localization, provider capability mapping, and
  VideoJob transitions.
- Application tests with fakes: permission/confirmation denial, successful and
  duplicate submit, conflict, cancel, provider failure, and audit evidence.
- Deterministic creative eval fixture: continuity, localization terminology,
  provider compatibility, and side-effect safety.
- Quality gates: package tests and coverage, TypeScript, ESLint, Prettier,
  repository boundary checker, and `git diff --check`.

## Confirmed decisions

- User authorized the recommended baseline on 2026-08-06 and resumed execution
  on 2026-08-10.
- Schema version starts at `1.0`; time is UTC ISO 8601.
- Video calls use fakes only and require explicit valid confirmation.
- Video submission requires an idempotency key.
- Initial languages are `zh`, `ko`, and `en`.

## Explicit assumptions

- The baseline uses integer milliseconds and does not choose a default video
  duration or aspect ratio; both must be explicit in the brief.
- Provider capability limits are data passed to the domain, not vendor-specific
  constants.
- Confirmation expiry is caller-defined and checked with an injected clock.
- Synthetic audit records may include identifiers and error codes, but never
  media, prompt bodies, credentials, or confirmation secrets.

## Open questions

None blocking this fake-only domain baseline. Provider selection, content
safety, retry limits, manual editing UX, pricing, and retention remain deferred.
