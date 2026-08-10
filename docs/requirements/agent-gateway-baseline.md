# Requirement: Agent Gateway Baseline

> Status: Ready for TDD
> Confirmed: 2026-08-10

## Goal

Provide one controlled, versioned entry point that routes authenticated callers
to the explicitly requested Travel or Creative Agent host while enforcing
session ownership, confirmation, idempotency, cancellation, rate limits, and
timeouts.

## User scenario

Web and connector clients start or resume an Agent run through the Gateway and
consume ordered run events. A reconnecting client resumes after its last SSE
cursor without starting a second run.

## In scope

- Explicit `travel-agent` and `creative-agent` routing.
- Session ownership checks before reads, starts, streams, and cancellation.
- Stable versioned request, response, event, and error contracts.
- Confirmation denial for declared external side effects.
- Per-user deterministic fixed-window limiting and request timeout handling.
- Command idempotency and ordered SSE cursor recovery.
- Cancellation propagation to the host that owns a run.
- Public host/workspace ports and deterministic in-memory fakes for tests.

## Out of scope

- Real identity providers, databases, queues, networks, Agent hosts, Web UI, or
  Telegram SDKs.
- Travel or Creative domain reasoning and Workspace internal entities.
- WebSocket transport, distributed rate-limit storage, and production event
  retention.
- Payments, reservations, or any real external side effect.

## Inputs and outputs

Clients submit a version `1.0` request with actor ID, session ID, explicit agent
type, idempotency key, and an action classified as read-only or external side
effect. Successful starts return a run ID and replay status. Failures return a
stable error code, HTTP status, trace ID, retryability, and safe message.

Events contain a strictly increasing integer cursor, run ID, event type, UTC
timestamp, and JSON payload. SSE responses use the cursor as the event ID.

## Business rules and edge cases

- No implicit or fallback Agent selection is allowed.
- Unknown Agents fail before a host is invoked.
- Only the session owner may start, stream, or cancel its runs.
- An external side effect without explicit confirmation is rejected before a
  host invocation.
- The same user, operation, and idempotency key returns the original result and
  never invokes the host twice.
- Event recovery returns only events whose cursor is greater than the supplied
  cursor; non-monotonic stored events fail safely.
- Cancellation is sent to exactly the host that started the run.
- The baseline limiter is per user and fixed-window; the timeout uses an
  injected clock/timer boundary and maps to a stable retryable error.

## Data, memory and privacy

The baseline stores only in-memory idempotency and run-routing records. It does
not store conversation content, private memory, tokens, cookies, or complete
authorization headers. Ports expose opaque IDs, not Workspace entities.

## Permissions and side effects

The caller identity is supplied by a trusted delivery adapter in this baseline.
Ownership is mandatory. External-side-effect actions require `confirmed: true`.
All real external writes remain disabled.

## Failure and recovery behavior

Errors are allowlisted and do not expose host internals. Unknown Agent,
forbidden ownership, confirmation required, rate limited, timeout, invalid
cursor, missing run/session, and host unavailable are distinguishable. Retrying
with the same idempotency key is safe.

## Performance and cost budget

Defaults are 10 starts per user per 60-second fixed window and a 5-second host
timeout. Both are injectable configuration. No external cost is incurred.

## Acceptance criteria

- Explicit valid Agent types invoke only their matching host.
- Unknown Agent, cross-user session, and unconfirmed side effect requests are
  rejected without host invocation.
- Duplicate starts return one run and one host invocation.
- Every public error has the stable `1.0` envelope and trace ID.
- SSE events are ordered and reconnecting after cursor N receives only events
  after N.
- Cancellation reaches the original host once and respects ownership.
- The deterministic limit and timeout have passing boundary tests.
- Consumer contract tests prove Web and connectors need only
  `gateway-contracts`.

## Test/Eval plan

Use application tests with fake ports for routing, authorization, confirmation,
idempotency, cancellation, limiting, and timeout. Use delivery contract tests
through an in-process `inject` interface for stable HTTP errors and SSE cursor
recovery. Run package tests, coverage, TypeScript, lint/format, repository
boundary checks, and diff checks.

## Confirmed decisions

- API/schema version starts at `1.0`.
- SSE is the baseline streaming protocol.
- Side effects without effective confirmation are denied.
- Hosts and storage are fakes; no live service is contacted.
- Web and Telegram consume only `gateway-contracts`.

## Explicit assumptions

- Authentication verification is an outer delivery concern; the application
  receives a non-empty authenticated actor ID.
- In-memory idempotency and routing state are acceptable only for this baseline.
- Limit and timeout defaults are local baseline values, not production SLOs.

## Open questions

None block the baseline. Production authentication, deployment topology,
distributed state, and retention require later requirements.
