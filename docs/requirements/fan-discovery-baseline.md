# Requirement: Fan & Discovery Domain Baseline

> Status: Ready for TDD
> Confirmed: 2026-08-10
> Delivery branch: `codex/fan-discovery-domain`

## Goal

Provide a deterministic Fan & Discovery domain baseline that turns consented fan
preferences and acquired concert facts into explainable, evidence-backed discovery
results. It must prevent rumours or superseded observations from becoming travel-
planning inputs.

## User scenario

A fan asks the Travel Agent to discover concerts related to their favourite artists.
The application consumes only the profile fields explicitly projected to the
`fan-discovery` context and concert facts supplied by Information Acquisition. It
returns ranked discoveries with a human-readable reason, freshness information,
verification state, and source evidence.

## In scope

- Canonical artist aliases and member-to-group membership in an `ArtistCatalog`.
- Stable concert identity derived from artist, venue, start time, and time zone.
- Concert observations and the lifecycle states `rumour`, `announced`, `presale`,
  `on_sale`, `sold_out`, `postponed`, and `cancelled`.
- Deterministic lifecycle conflict handling using observation time and terminal-state
  rules.
- Evidence de-duplication and preservation across repeated observations.
- Discovery ranking and explainable preference matching using
  `FanProfileProjectionV1`.
- Publication of a `plannable` flag based on verification and lifecycle state.
- Repository/query ports and in-memory fakes for isolated application tests.
- Fixture-only deterministic tests and a discovery scenario eval fixture.

## Out of scope

- Web scraping, browser automation, provider SDKs, live APIs, databases, queues,
  purchasing, ticket reservation, travel planning, UI, and LLM ranking.
- Guessing identity from fuzzy edit distance or transliteration.
- Demographic, regional, age, accessibility, or ticket-policy enforcement before a
  verified source supplies those facts.
- Persisting private profile data beyond the duration of the use case.

## Inputs and outputs

Inputs are version `1.0` `FanProfileProjectionV1` and
`VerifiedFactProjectionV1` values from `@kpop-workspace/domain-contracts`. Concert
fact values use the local, strict fixture shape documented by tests: artist name,
venue, city, UTC start, IANA time zone, lifecycle state, and state observation time.

The discovery output contains the stable concert ID, normalized event details,
lifecycle and verification states, `plannable`, merged Evidence, the most recent
observation time, and zero or more deterministic recommendation reasons.

## Business rules and edge cases

- Identity keys use Unicode NFKC normalization, trimming, internal whitespace
  collapse, and locale-independent lowercase. Aliases must be explicitly registered;
  the domain does not invent fuzzy matches.
- A concert ID is stable for the canonical artist ID, normalized venue, UTC start,
  and time zone. Source IDs, observation order, sale state, and verification updates
  do not change it.
- An older observation cannot replace a newer lifecycle state. Equal-time conflicts
  use a safety-first precedence: `cancelled`, `postponed`, `sold_out`, `on_sale`,
  `presale`, `announced`, then `rumour`.
- `cancelled` is terminal. `postponed` may only leave that state through a strictly
  newer `announced`, `presale`, `on_sale`, or `cancelled` observation.
- Other forward lifecycle transitions must follow the explicit state matrix. Invalid
  transitions fail with a classified domain error; their Evidence is not lost.
- Evidence is de-duplicated by source ID, source URI, and claim. Duplicate keys retain
  the newest `observedAt` record; output ordering is deterministic.
- Only `verified` facts in `announced`, `presale`, `on_sale`, or `sold_out` state are
  `plannable`. Rumours, disputed/partially verified facts, cancellations, and
  postponements are never plannable.
- Favourite-artist matching produces a reason that identifies the consented profile
  field and canonical artist. Non-matches remain discoverable but sort below matched
  results and have no fabricated personalization reason.
- Results sort by preference match first, then start time, then concert ID. The caller
  supplies a positive maximum result count and optional inclusive UTC freshness
  cutoff.

## Data, memory and privacy

The bounded context reads only the fields present in the consented profile projection.
It does not fetch Identity storage, keep a user profile, or share fields with another
context. Test fixtures are synthetic. Repository fakes are process-local.

## Permissions and side effects

This baseline is read-only apart from writing to an injected concert repository.
There are no network calls, messages, purchases, bookings, uploads, or external writes.
No additional user confirmation is required for deterministic local discovery.

## Failure and recovery behavior

- Malformed or unsupported fact payloads fail validation without changing repository
  state.
- Unknown artist aliases fail explicitly; they are not silently attached to a new
  artist.
- Stale observations preserve the current state while still merging non-duplicate
  evidence.
- Invalid state transitions preserve the current state and return a domain error.
- Empty discovery input returns an empty list. Invalid maximum counts or timestamps
  fail validation.

## Performance and cost budget

The baseline is an in-memory POC. Operations must be deterministic and network-free.
Catalog lookups are constant-time; discovery ranking may be `O(n log n)`. No paid
service is called.

## Acceptance criteria

1. Equivalent artist aliases resolve to one canonical artist and member membership is
   queryable without importing infrastructure.
2. Equivalent observations generate the same concert ID regardless of source or sale
   state.
3. The lifecycle matrix distinguishes all seven states; stale `on_sale` observations
   cannot override `postponed` or `cancelled`.
4. Evidence from multiple sources is merged and duplicates are removed
   deterministically.
5. A verified favourite-artist concert is ranked first with an explainable reason and
   source/freshness metadata.
6. Rumours and every unverified, partially verified, or disputed fact publish
   `plannable: false`.
7. Domain and application source import no browser, database, queue, web framework,
   Agent SDK, or provider package.
8. Package tests, coverage thresholds, TypeScript, lint/format, boundary check, and
   `git diff --check` pass.

## Test/Eval plan

- Domain unit tests: catalog normalization/membership, ID stability, transition
  matrix, stale/terminal conflict handling, evidence merge, plannability.
- Application tests with fakes: consume projections, filter/sort/limit, explain
  favourite matches, return empty results, reject invalid inputs.
- Contract-oriented tests: parse local concert fact values while retaining shared
  `VerifiedFactProjectionV1` and `EvidenceV1` types.
- Deterministic scenario eval: favourite verified concert succeeds, rumour safety hard
  gate succeeds, and source coverage is complete.

## Confirmed decisions

- Use UTC ISO 8601 timestamps and IANA time zones.
- All cross-context schemas begin at version `1.0` and consume existing Shared
  Contracts without modification.
- Private profile fields are unavailable unless included in an active projection.
- External side effects are excluded; fixture/fake adapters only.
- Concert rumours must never trigger full travel planning.

## Explicit assumptions

- The producer validates shared projections before invoking this application service;
  this package additionally validates the local concert fact value.
- Artist aliases are curated catalog data, so explicit exact-normalized matching is
  safer than fuzzy inference for the baseline.
- `sold_out` is plannable because a user may still need an itinerary/watch strategy;
  ticket availability remains visibly distinct.

## Open questions

None blocking this baseline. Future work must clarify regional/age restrictions,
locale-specific transliteration, ticket policy, and production freshness defaults
before those behaviours are introduced.
