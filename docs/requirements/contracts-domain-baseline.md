# Requirement: Shared Domain Contracts v1

> Status: Ready for TDD

## Goal

Provide a small, versioned shared kernel that lets bounded contexts exchange
artifacts and authorized handoffs without sharing internal entities or
infrastructure DTOs.

## User scenario

Travel, Creative, Workspace, Gateway, and Connector applications independently
validate JSON messages before accepting facts, generated artifacts, or a
cross-context handoff.

## In scope

- A strict TypeScript pnpm workspace and Vitest contract-test baseline.
- Runtime schemas for common metadata, evidence, consent, artifacts, handoffs,
  domain-event metadata, money, and serializable errors.
- Version 1 artifacts for Concert Facts, Trip Guide, Storyboard, Prompt Pack,
  and Verification Report.
- A dependency-boundary gate and JSON fixtures/examples.

## Out of scope

- Internal domain entities, persistence, queues, HTTP/Pi/MCP DTOs, UI, provider
  integrations, real external calls, publishing, payment, and booking.
- Automatic migration between major schema versions.

## Inputs and outputs

Inputs are untrusted JSON values. Successful parsing returns typed immutable
data; invalid data returns deterministic Zod validation issues. Errors intended
for transport use the versioned `ContractError` schema.

## Business rules and edge cases

- Version 1 is the string `1.0`; unknown versions fail closed.
- IDs are non-empty opaque strings and identifier kinds remain distinct in
  TypeScript. Consumers must not infer an ID's storage or generation strategy.
- Timestamps are ISO 8601 UTC strings ending in `Z`; named time zones are valid
  IANA zones.
- Money combines an ISO 4217 currency code with an integer minor-unit amount.
- Every envelope includes stable ID, producer, run ID, creation time, and at
  least one evidence item.
- Handoffs require explicit consent whose source, target, purpose, and complete
  artifact scope match the handoff. Revoked consent is rejected. Consent has no
  implicit expiry.
- JSON serialization followed by parsing preserves accepted v1 messages.

## Data, memory and privacy

The contracts contain only the minimum exchange fields. Consent is explicit,
private data is not shared by default, and this package persists nothing.

## Permissions and side effects

Schema parsing has no external side effects. A valid handoff is authorization
evidence for the declared exchange only; it does not execute the exchange.

## Failure and recovery behavior

Consumers reject malformed or unsupported messages and may serialize a
classified `ContractError`. Validation errors are not retryable by default;
consumers may correct the input and submit a new message.

## Performance and cost budget

Validation is synchronous, deterministic, local, and network-free. No provider
or database costs are introduced.

## Acceptance criteria

- All five v1 artifact fixtures parse independently and survive JSON roundtrip.
- Fan profile and verified fact projections expose only stable exchange fields;
  profile projection fields are limited by field-level consent.
- Unknown versions, non-UTC timestamps, invalid IANA zones, invalid currencies,
  fractional minor units, and missing evidence are rejected.
- Missing, revoked, mismatched, or under-scoped consent rejects a handoff.
- Errors serialize and parse without losing their stable classification.
- Type checking, lint, formatting, contract tests, coverage thresholds, and the
  domain dependency-boundary gate pass.

## Test/Eval plan

Vitest contract tests cover valid fixtures, all rejection rules, roundtrip, and
error serialization. A deterministic source/package inspection script rejects
imports or dependencies on apps, frameworks, databases, queues, Pi/MCP, or
provider SDKs.

## Confirmed decisions

- User approved pnpm, strict TypeScript, Vitest, fake/local-only execution, UTC
  ISO 8601, IANA zones, ISO 4217 integer minor units, v1 schemas, private by
  default data, and revocable consent with no default expiry.
- Shared contracts are implemented before other bounded contexts synchronize.

## Explicit assumptions

- Opaque, branded string IDs provide stable cross-context identifiers without
  coupling consumers to UUIDs or a persistence technology.
- BCP 47 language tags are validated with the platform `Intl.Locale` API.
- Consent is granted by a user ID and is valid only for one declared purpose,
  source context, target context, and artifact set.

## Open questions

None blocking this baseline.
