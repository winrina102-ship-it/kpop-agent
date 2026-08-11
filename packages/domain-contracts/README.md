# `@kpop-workspace/domain-contracts`

Versioned runtime contracts shared between bounded contexts. The package owns
exchange shapes only; it contains no domain aggregates, application ports, or
infrastructure DTOs.

## Parse an artifact

```ts
import { artifactEnvelopeSchema } from "@kpop-workspace/domain-contracts";

const artifact = artifactEnvelopeSchema.parse(untrustedJson);
```

All v1 envelope timestamps are UTC ISO 8601 strings, IDs are opaque, evidence
is mandatory, and unsupported versions fail closed. Money uses an ISO 4217 code
and an integer `minorAmount`.

## Authorize a handoff

Use `handoffEnvelopeSchema.parse` before accepting a handoff. The consent must
be active and exactly match the source, target, purpose, and artifact set. A
valid envelope proves only that declared exchange; parsing performs no side
effect.

Profile projections additionally require every exported `ProfileField` to be
listed in the consent's field-level scope.

## Compatibility

Additive optional fields may be introduced in a new minor contract release.
Breaking field, meaning, or validation changes require a new `schemaVersion`
and migration documentation. This package currently accepts only `1.0`.
