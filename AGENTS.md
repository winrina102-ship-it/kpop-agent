# Repository Agent Instructions

All contributors and coding agents must read and follow
`docs/development-standards.md` before changing this repository.

## Mandatory workflow

- After the repository has its initial commit, perform implementation work in a
  dedicated Git worktree. Use one task, one branch, and one worktree.
- Treat the primary checkout as a control plane for coordination, review, and
  integration. Do not implement features directly on `main`.
- Codex-created branches must use the `codex/` prefix.
- Never reuse a worktree that contains changes belonging to another task or
  contributor.
- Inspect `git status`, the active branch, and applicable nested `AGENTS.md`
  files before editing.
- Preserve unrelated and pre-existing changes. Do not reset, overwrite, stash,
  or delete them unless the user explicitly requests it.

## Engineering rules

- Every requirement starts with a requirement-clarification gate. Before
  creating tests or implementation, confirm the goal, scope, acceptance
  criteria, edge cases, permissions, side effects, failure behavior, non-goals,
  and relevant UX details with the user as completely as practical.
- Consolidate material questions instead of asking them piecemeal. Record minor
  non-behavioral assumptions explicitly and continue only when they do not
  change product behavior, safety, cost, data handling, or acceptance results.
  Material ambiguity must be resolved with the user before implementation.
- Every implementation request starts with TDD. Before editing production code,
  define the acceptance criteria, create or update the relevant test/eval, run
  it, and confirm that it fails for the expected reason. Then make it pass with
  the smallest production change and refactor while keeping the suite green.
- Do not write production code first and add tests afterward. If an automated
  test is genuinely impractical, document why and define a reproducible manual
  verification procedure before implementation.
- Keep domain code independent from Pi, MCP, databases, queues, web frameworks,
  and storage SDKs. Access infrastructure through ports and adapters.
- Travel Agent and Creative Agent are independent top-level applications. Their
  internal subagents must not bypass application permissions or domain rules.
- Use deterministic code for calculations, state transitions, permissions,
  idempotency, and schema validation. Do not delegate these guarantees to an
  LLM prompt.
- Any external side effect must be explicit, auditable, idempotent where
  applicable, and protected by the required user confirmation.
- Run the smallest relevant tests during Red/Green iterations and the complete
  affected quality gates before handoff.
- Do not claim an Agent behavior improvement without a corresponding eval or
  reproducible test result.
- Before pushing code, run the repository pre-push quality pipeline in this
  strict order: MDD metrics gate first, then end-to-end tests. A failure in
  either stage blocks the push.
- Local hooks are not the authority: CI must repeat the same MDD and E2E gates,
  and protected branches must require them before merge.

## Bootstrap exception

Before the first repository commit exists, Git cannot create a normal linked
worktree from `main`. Initial repository documentation and scaffolding may be
created in the primary checkout only to establish that first baseline. This
exception ends immediately after the initial commit.

Documentation-only, planning-only, and repository-instruction changes do not
require a failing product test. They still require explicit acceptance checks
such as link validation, formatting checks, or review against the requested
requirements.
