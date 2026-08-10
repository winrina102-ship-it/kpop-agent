# Requirement: Telegram Connector Baseline

> Status: Ready for TDD
> Confirmed: 2026-08-10

## Goal

Safely translate Telegram webhook updates into versioned Gateway run commands and
deliver Gateway-facing messages through auditable, idempotent ports without
contacting Telegram or another external system in the baseline.

## User scenario

A fan explicitly binds a Telegram account, selects the Travel or Creative Agent,
starts a run from a text message or permitted attachment, and can confirm the
specific pending action shown in a callback. Retries must not duplicate work or
delivery.

## In scope

- Webhook secret-token and request-shape validation.
- Explicit account binding and revocation through ports and audit records.
- Travel/Creative Agent selection.
- Update-ID idempotency, including conflicting payload detection.
- Gateway run creation through the versioned `gateway-contracts` contract.
- Attachment type, size, and access checks before upload.
- Confirmation callbacks bound to user, chat, message, and confirmation object.
- Idempotent message delivery, deterministic splitting, and bounded safe retry.
- Classified 429, timeout, permanent, and unknown delivery failures.
- Secret-safe structured logging.

## Out of scope

- Real Telegram HTTP calls, file downloads, uploads, webhooks, and credentials.
- Group collaboration, payments, broadcasts, and production persistence.
- Travel or Creative domain interpretation.
- Implicit account linking or cross-user/cross-chat confirmation.

## Inputs and outputs

Input is an untrusted webhook request carrying a configured secret header and an
unknown JSON-like body. Successful message updates produce a Gateway start-run
request. Delivery input is plain text plus a stable logical delivery key and
produces one or more idempotent chunk attempts.

## Business rules and edge cases

- Only schema version `1.0` Gateway commands are emitted.
- `/agent travel` and `/agent creative` select an Agent for the bound account.
- Invalid or unbound updates never call Gateway or Asset ports.
- An Update ID may replay only the exact same payload; a different payload under
  the same ID is rejected as an idempotency conflict.
- Allowed attachments are JPEG, PNG, and MP4, at most 20 MiB.
- Attachment ownership/access is checked before upload.
- Callback confirmation must match its stored confirmation ID, actor, chat, and
  originating message.
- Text is split deterministically at 4,096 UTF-16 code units or a smaller
  configured limit; each chunk has its own stable idempotency key.
- Only rate-limit and timeout failures are retryable, with at most three total
  attempts per chunk. A rate-limit retry honors its supplied delay through a
  delay port. Completed chunk keys are never sent twice.

## Data, memory and privacy

Only opaque internal/external IDs and audit metadata cross ports. Tokens,
authorization headers, raw secrets, and attachment bytes are not logged. Data
retention is delegated to future production adapters.

## Permissions and side effects

Binding, revocation, upload, Gateway start, and delivery are explicit auditable
side effects. They are represented only by ports and in-memory fakes here.
Binding requires explicit confirmation. External-side-effect Gateway actions
must carry an approved confirmation; ordinary user prompts remain read-only.

## Failure and recovery behavior

Validation failures are permanent and safe to acknowledge without starting a
run. Update conflicts are surfaced for investigation. Retryable delivery errors
are bounded; permanent/unknown errors fail immediately. A retried update returns
the recorded outcome and does not repeat side effects.

## Performance and cost budget

Validation and mapping are synchronous and bounded by payload size. Connector
retry is capped at three attempts. No network or paid operation is permitted.

## Acceptance criteria

- Invalid token/request and unbound accounts start zero runs.
- Binding and revocation are explicit and audited.
- Agent selection maps only to supported Gateway agent types.
- Exact duplicate Update IDs replay; conflicting payloads reject.
- Attachments fail type, size, or permission checks before any upload.
- Confirmation callbacks cannot confirm a different object or identity.
- Sending is split, idempotent, and retries only 429/timeouts safely.
- Secret material is absent from logs.

## Test/Eval plan

Application tests use Gateway, Asset, Sender, binding, confirmation, audit,
logger, delay, and idempotency fakes. Unit tests cover validation, mapping,
splitting, classification, permissions, conflicts, and callback ownership.
Package coverage, TypeScript, lint, formatting, boundary, and diff checks are
required before delivery.

## Confirmed decisions

- No real external service is called.
- Gateway is consumed only through `@kpop-workspace/gateway-contracts` types.
- UTC ISO 8601 timestamps and schema version `1.0` are used.
- External side effects require explicit confirmation and audit.

## Explicit assumptions

- Baseline supports private chat semantics only.
- Maximum attachment size is 20 MiB; JPEG, PNG, and MP4 are allowed.
- Telegram's 4,096-unit text limit is the default splitter limit.
- Token comparison is exact; production TLS and secret provisioning sit outside
  this package.

## Open questions

None block this fake-only baseline. Production deployment URL, retention,
provider credentials, and real-send confirmation remain future decisions.
