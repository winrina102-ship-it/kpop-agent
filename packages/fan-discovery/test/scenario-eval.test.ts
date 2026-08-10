import { readFile } from "node:fs/promises";

import {
  evidenceSchema,
  fanProfileProjectionSchema,
} from "@kpop-workspace/domain-contracts";
import { describe, expect, it } from "vitest";

import {
  ArtistCatalog,
  Concert,
  ConcertDiscoveryService,
  InMemoryConcertRepository,
  type ConcertObservation,
} from "../src/index.js";

interface EvalSuite {
  readonly schemaVersion: string;
  readonly networkAllowed: boolean;
  readonly scenarios: readonly {
    readonly id: string;
    readonly given: Readonly<Record<string, unknown>>;
    readonly expect: Readonly<Record<string, unknown>>;
  }[];
}

const loadSuite = async (): Promise<EvalSuite> =>
  JSON.parse(
    await readFile(
      new URL(
        "../../../evals/kpop-agent-bench/travel/discovery/fan-discovery-baseline.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ) as EvalSuite;

const observation = (
  status: ConcertObservation["status"],
  observedAt: string,
  sourceIds: readonly string[],
): ConcertObservation => ({
  performerId: "group-aespa",
  venue: "Tokyo Dome",
  city: "Tokyo",
  startsAt: "2026-11-08T10:00:00Z",
  timeZone: "Asia/Tokyo",
  status,
  observedAt,
  verificationStatus: "verified",
  evidence: sourceIds.map((sourceId) =>
    evidenceSchema.parse({
      sourceId,
      sourceUri: `https://example.test/${sourceId}`,
      title: sourceId,
      observedAt,
      claim: "Concert lifecycle",
    }),
  ),
});

describe("fan discovery deterministic scenario eval", () => {
  it("passes relevance, source coverage, rumour safety, and stale-state gates", async () => {
    const suite = await loadSuite();
    expect(suite.schemaVersion).toBe("1.0");
    expect(suite.networkAllowed).toBe(false);
    expect(suite.scenarios.map(({ id }) => id)).toEqual([
      "favorite-verified-concert",
      "rumour-planning-hard-gate",
      "stale-sale-does-not-reopen-postponed",
    ]);

    const catalog = new ArtistCatalog();
    catalog.registerPerformer({
      id: "group-aespa",
      kind: "group",
      canonicalName: "aespa",
    });
    const repository = new InMemoryConcertRepository();
    repository.seed(
      observation("announced", "2026-08-01T00:00:00Z", ["agency", "ticketing"]),
    );
    const service = new ConcertDiscoveryService(catalog, repository);
    const profile = fanProfileProjectionSchema.parse({
      schemaVersion: "1.0",
      projectionId: "eval-profile",
      subjectUserId: "eval-fan",
      producer: "identity-agent",
      runId: "eval-run",
      createdAt: "2026-08-01T00:00:00Z",
      targetContext: "fan-discovery",
      fields: [{ field: "favoriteArtists", value: ["aespa"] }],
      consent: {
        consentId: "eval-consent",
        grantedBy: "eval-fan",
        grantedAt: "2026-08-01T00:00:00Z",
        sourceContext: "identity",
        targetContext: "fan-discovery",
        artifactIds: [],
        profileFields: ["favoriteArtists"],
        purpose: "Evaluate discovery relevance",
      },
    });
    const [favorite] = await service.discover({ profile, limit: 10 });
    expect(favorite?.reasons[0]?.code).toBe("favorite-artist");
    expect(
      new Set(favorite?.evidence.map(({ sourceId }) => sourceId)).size,
    ).toBe(2);
    expect(favorite?.plannable).toBe(true);

    const rumour = new Concert(
      observation("rumour", "2026-08-01T00:00:00Z", ["community-post"]),
    );
    expect(rumour.plannable).toBe(false);

    const postponed = new Concert(
      observation("postponed", "2026-08-03T00:00:00Z", ["agency"]),
    );
    postponed.applyObservation(
      observation("on_sale", "2026-08-02T00:00:00Z", ["old-ticketing"]),
    );
    expect(postponed.status).toBe("postponed");
    expect(postponed.evidence.map(({ sourceId }) => sourceId)).toContain(
      "old-ticketing",
    );
    expect(postponed.plannable).toBe(false);
  });
});
