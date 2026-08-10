# Telegram Connector Baseline Delivery

> Branch: `codex/telegram-connector`
> Status: Implemented and verified
> Date: 2026-08-10

## Delivered

- A strict, token-gated Telegram webhook application service.
- Explicit, audited account binding/revocation with cross-actor overwrite
  protection.
- Travel and Creative Agent selection mapped to Gateway contract `1.0`.
- Update-ID fingerprinting with exact replay and conflicting-payload rejection.
- JPEG, PNG, and MP4 attachment validation with a 20 MiB default limit and
  access checks before the fake upload port.
- User/chat/message/object-bound confirmation callbacks with stable Gateway
  idempotency keys.
- Deterministic message splitting, chunk-level idempotency, and bounded retry
  for classified rate-limit and timeout failures.
- Gateway, Asset, Sender, Account, Confirmation, Update, Audit, Delay, and Logger
  ports with in-memory test fakes only.
- Secret-safe logging: webhook tokens and request secrets never enter metadata.

No real Telegram send, upload, binding service, Gateway host, database, or other
external network operation is implemented or invoked.

## TDD evidence

The first executable test was intentionally run against a loadable minimal
module and failed on a concrete security assertion:

```text
Telegram Connector security baseline > rejects a non-matching webhook token
AssertionError: expected true to be false
```

After defining the full acceptance suite against loadable port shapes, the Red
run produced 14 concrete application assertion failures (zero missing-module or
`NOT_IMPLEMENTED` failures). Green/refactor completed with 16 passing tests.

## Verification

Commands are run from the repository worktree unless a package directory is
explicitly shown.

```text
cd apps/telegram-connector && pnpm exec vitest run
16 passed

cd apps/telegram-connector && pnpm exec vitest run --coverage
Statements 98.06%, Branches 87.84%, Functions 100%, Lines 98.06%

pnpm exec tsc -p apps/telegram-connector/tsconfig.json --pretty false
passed

pnpm exec eslint apps/telegram-connector/**/*.ts
passed

pnpm exec prettier --check apps/telegram-connector \
  docs/requirements/telegram-connector-baseline.md \
  docs/delivery/telegram-connector-baseline.md
passed

pnpm check:boundaries
passed

git diff --check
passed
```

## Operational follow-ups

Production webhook routing, TLS, credential provisioning, persistence,
retention, provider SDK error mapping, and real-send authorization remain
outside this baseline and require a separate requirement gate.
