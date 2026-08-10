# Requirement: Web Workspace Shell baseline

> Status: Ready for TDD

## Goal

Provide one accessible workspace where a user can work with Travel and Creative
agents without messages, runs, or artifacts leaking across sessions.

## User scenario

An authenticated user starts a Travel run, switches to Creative while it is in
progress, then returns to the unchanged Travel session. The user can resume an
interrupted event stream, cancel or retry a run, and explicitly approve an
external side effect.

## In scope

- React and Vite workspace shell with Travel and Creative session tabs.
- Session-local messages, run state, event cursor, and artifact summaries.
- Gateway v1 run start, event resume, and cancellation through an injected
  client port.
- Explicit confirmation before an external-side-effect command.
- Empty, loading, disconnected, and error states.
- Keyboard-operable controls, labels, status announcements, and dialog
  semantics.

## Out of scope

Authentication implementation, session creation/deletion, persistence,
production networking, connector configuration, payments, booking, maps,
media editing, and complete visual branding.

## Inputs and outputs

The input is user text or a predefined external-action request. Output is a
session-local transcript, run status, ordered progress, and artifact links. The
UI consumes only `@kpop-workspace/gateway-contracts` public types.

## Business rules and edge cases

- Travel and Creative keep distinct stable session IDs and state.
- Switching tabs never destroys either session.
- Events apply only when their cursor is greater than the stored cursor and in
  ascending order; invalid ordering is shown as a recoverable error.
- Resuming starts after the stored cursor and never starts a second run.
- A confirmation dialog never submits on open. A confirmed request is guarded
  against repeated clicks with one idempotency key.
- Retry creates a new explicit command after a failed start. Cancel targets the
  active run only.

## Data, memory and privacy

State is in-memory and session-scoped for this baseline. No private data is
shared between agents and no browser persistence is introduced.

## Permissions and side effects

The browser performs no real network or external side effect in tests. An
external-side-effect request is sent only after the user activates the confirm
button and carries `confirmed: true`.

## Failure and recovery behavior

Loading is visible and controls are disabled while commands are pending. HTTP
401, 403, 409, 429, unsupported schema versions, stream ordering failures, and
generic disconnects receive distinct user-facing guidance. Retryable failures
offer retry; disconnects offer event-stream resume from the latest cursor.

## Performance and cost budget

No polling or background network work occurs while a session is inactive.
Duplicate events are ignored. Tests are deterministic and offline.

## Acceptance criteria

- Messages and artifacts remain isolated and survive agent switching.
- Ordered stream events advance the cursor; resume uses that cursor and does
  not repeat `startRun`.
- Confirmation does not auto-submit and double activation submits once.
- Users can cancel, retry, and understand empty/loading/error states.
- 401, 403, 409, 429, schema-version, and invalid-order errors are rendered.
- Core flows are accessible by name and expose status/dialog semantics.

## Test/Eval plan

Component tests use an injected deterministic Gateway fake. State tests cover
cursor/order and isolation. Type checking, lint, formatting, package coverage,
repository boundary checks, and diff checks are required before handoff.

## Confirmed decisions

React with Vite; Gateway v1 contracts; SSE-style cursor recovery; no real
external services; no push or merge.

## Explicit assumptions

The shell receives an already authenticated actor context. Download URLs are
safe opaque Gateway outputs. Chinese copy is used for the first UI baseline.

## Open questions

None blocking this baseline. Authentication and durable history UX remain for
a later requirement.
