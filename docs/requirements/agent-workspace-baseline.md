# Requirement: Agent Workspace Baseline

> Status: Ready for TDD
> Confirmed: 2026-08-06

## Goal

Provide a deterministic workspace domain and application baseline that keeps
Travel and Creative top-level agents isolated while coordinating sessions,
runs, bounded subagents, artifacts, cancellation, and consented handoffs.

## User scenario

A user can maintain independent Travel and Creative sessions. A top-level agent
may run bounded internal subagents, cancel work, publish final state, and—with
explicit user confirmation—hand off the smallest selected artifacts to the
other top-level agent.

## In scope

- Independent Travel and Creative sessions owned by one user.
- Explicit run state machine and two-phase cancellation.
- Top-level-agent-only final business-state writes.
- Subagent depth, concurrency, per-parent count, and positive budget limits.
- Default denial of memory writes and external side effects for subagents.
- Per-run tool allowlists.
- Consent-gated, minimal, idempotent handoff orchestration.
- Ports and deterministic fakes for runtime, artifact, memory, audit, and
  subagent execution, including cancellation and partial failure.

## Out of scope

- Pi, MCP, BullMQ, database, web framework, or network adapters.
- Real memory persistence, paid actions, bookings, messages, or external writes.
- Web UX, retention jobs, production recovery objectives, and probabilistic
  orchestration evaluation.

## Inputs and outputs

Inputs are opaque user/session/run IDs, a top-level agent type, execution
budgets, tool names, optional artifact references, and a version `1.0` handoff
envelope from `@kpop-workspace/domain-contracts`. Outputs are immutable domain
snapshots, explicit result types, audit records, and fake-port observations.

## Business rules and edge cases

- Only `travel-agent` and `creative-agent` can own a top-level session.
- Session lookup is scoped by both user and agent; switching agents does not
  close or mutate the other session.
- A run moves `queued -> running -> completed|failed`, or
  `queued|running -> cancellation-requested -> cancelled`. Invalid transitions
  are rejected. Cancellation is not reported complete before propagation.
- Only the owning top-level agent can publish the run's final business state.
- A subagent has maximum depth 1, maximum three concurrent siblings, maximum
  five children per parent run, and strictly positive limits for rounds,
  timeout, and cost.
- Subagent permissions default to no memory writes and no external side effects.
  Tool invocation must be present in the effective allowlist.
- A handoff creates no target run before confirmation. Confirmation transfers
  exactly the artifact IDs in the validated envelope, no ambient session data.
- Repeating a handoff command with the same ID is idempotent and cannot create a
  second target run.

## Data, memory and privacy

All state is in-memory domain state or deterministic test fakes in this phase.
Private session context is never copied between agents. Memory reads/writes and
artifact access are explicit ports; subagent memory writes are denied by
default. Retention is not implemented.

## Permissions and side effects

The domain enforces ownership, tool allowlists, and subagent permission
envelopes. Real external side effects are excluded. A handoff needs a validated,
active consent embedded in the shared contract before a target run can start.

## Failure and recovery behavior

Invalid state, ownership, permission, budget, and handoff operations fail with
stable domain error codes. Cancellation propagates to active child executions;
individual child cancellation failures are reported while successful
propagations remain recorded. Fake ports expose deterministic partial failures
without retries or hidden recovery.

## Performance and cost budget

Domain operations are in-memory and bounded by five child runs per parent.
Budgets are caller-provided positive integers; no default can authorize an
unbounded run or incur real cost.

## Acceptance criteria

1. Travel and Creative sessions for the same user remain independently owned,
   resumable, and closable.
2. Every allowed and representative forbidden run transition is tested,
   including two-phase cancellation.
3. A subagent cannot publish final state, exceed depth 1, exceed concurrency 3,
   exceed five children, use a non-positive budget, write memory, execute a side
   effect, or call a tool outside its allowlist.
4. Only the owning top-level agent can publish final run state.
5. An unconfirmed handoff starts no target run; a confirmed handoff passes only
   selected artifacts and repeated confirmation is idempotent.
6. Cancellation propagation and partial child failure are reproducible with
   fakes and leave auditable results.
7. Domain/application production code has at least 90% statements, functions,
   and lines coverage and at least 85% branch coverage.
8. Package tests, coverage, TypeScript, lint/format, boundary check, and
   `git diff --check` pass.

## Test/Eval plan

- Domain unit tests: sessions, run transitions, ownership, permissions, budgets,
  subagent limits, and handoff lifecycle.
- Application tests with fakes: run start/final write, cancellation propagation,
  artifact-scoped handoff, idempotency, and partial failures.
- No stochastic Agent behavior is introduced, so an Agent eval is not required.

## Confirmed decisions

- Shared cross-context schemas start at `1.0`.
- External side effects without valid confirmation are denied.
- This phase uses ports/fakes only and does not call real external services.
- The user approved implementing and committing this baseline without push or
  merge.

## Explicit assumptions

- Session retention and production recovery targets remain deferred because no
  persistence adapter is in scope.
- Budget units are integer round count, milliseconds, and minor currency units;
  currency conversion is outside this context.
- Cancellation propagation reports partial failures instead of undoing already
  successful child cancellation requests.

## Open questions

None blocking this baseline. Production retention, retry, and UX policies must
be clarified before their adapters or UI are implemented.
