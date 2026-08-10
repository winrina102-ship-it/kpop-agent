# Web Workspace Shell baseline delivery

## Scope delivered

- React workspace shell with independent Travel and Creative sessions.
- Session-local transcripts, run state, stream cursor, and artifact download
  links.
- Injected Gateway client port using only gateway-contract public contracts.
- Explicit external-action confirmation with pending-state duplicate protection.
- Event resume without command replay, ordered-event validation, duplicate cursor
  suppression, cancellation, and explicit retry.
- Empty, loading, disconnected, version, authorization, conflict, and
  rate-limit states with accessible names and live status/alert semantics.
- Responsive baseline styling with reduced-motion handling.

No production HTTP/SSE client, authentication, persistence, connector, payment,
booking, or real external side effect was added.

## TDD evidence

Red was recorded with:

```text
pnpm --dir apps/web test
Test Files  1 failed (1)
Tests       9 failed (9)
Expected reason: the loadable shell rendered only its heading and did not yet
provide the specified controls or behavior.
```

A cursor replay regression was separately demonstrated before its fix:

```text
Tests  1 failed | 9 passed (10)
Expected reason: a previously applied cursor was treated as corrupt instead of
being ignored before the following ordered event.
```

Green/Refactor result:

```text
Test Files  1 passed (1)
Tests       10 passed (10)
```

## Acceptance coverage

- Agent switching preserves each session and prevents message/artifact leakage.
- Resume requests the last cursor and leaves start-command count unchanged.
- Duplicate cursors are ignored; descending unseen events are rejected
  atomically.
- Opening confirmation performs no command; double activation submits once and
  carries `confirmed: true`.
- Cancel and retry target explicit active/failed operations.
- 401, 403, 409, 429, incompatible version, and stream-order failures have
  deterministic user-facing behavior.
- Tabs, input, dialog, status, alerts, and artifact links use accessible roles
  and names.

## Quality results

```text
pnpm --dir apps/web test                 passed (10 tests)
pnpm --dir apps/web test:coverage        passed
statements 95.87%, branches 90.38%, functions 92.30%, lines 95.87%
pnpm --dir apps/web check:types          passed
pnpm --dir apps/web check:lint           passed
pnpm --dir apps/web check:format         passed
pnpm check:boundaries                    passed
git diff --check                         passed
```

All tests use a deterministic in-memory Gateway fake and perform no network
request.
