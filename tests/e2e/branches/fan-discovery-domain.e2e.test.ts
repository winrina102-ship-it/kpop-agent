import { describe, expect, it } from "vitest";

import {
  fanProfileProjectionSchema,
  verifiedFactProjectionSchema,
} from "../../../packages/domain-contracts/src/index.js";
import {
  ArtistCatalog,
  ConcertDiscoveryService,
  InMemoryConcertRepository,
} from "../../../packages/fan-discovery/src/index.js";

describe("codex/fan-discovery-domain E2E", () => {
  it("ingests verified facts and returns a consent-personalized plannable concert", async () => {
    const now = "2026-08-10T06:00:00Z";
    const profile = fanProfileProjectionSchema.parse({
      schemaVersion: "1.0",
      projectionId: "profile-projection-1",
      subjectUserId: "user-1",
      producer: "identity-agent",
      runId: "identity-run-1",
      createdAt: now,
      targetContext: "fan-discovery",
      fields: [{ field: "favoriteArtists", value: ["æspa"] }],
      consent: {
        consentId: "consent-1",
        grantedBy: "user-1",
        grantedAt: now,
        sourceContext: "identity",
        targetContext: "fan-discovery",
        artifactIds: [],
        profileFields: ["favoriteArtists"],
        purpose: "Personalized concert discovery",
      },
    });
    const fact = verifiedFactProjectionSchema.parse({
      schemaVersion: "1.0",
      projectionId: "fact-1",
      producer: "information-acquisition-agent",
      runId: "acquisition-run-1",
      createdAt: now,
      subject: {
        subjectType: "concert",
        subjectId: "concert-1",
        label: "aespa Seoul",
      },
      predicate: "concert.lifecycle",
      value: {
        artistName: "aespa",
        venue: "KSPO Dome",
        city: "Seoul",
        startsAt: "2026-11-08T10:00:00Z",
        timeZone: "Asia/Seoul",
        status: "on_sale",
        observedAt: now,
      },
      verificationStatus: "verified",
      evidence: [
        {
          sourceId: "official",
          sourceUri: "https://example.test/official",
          title: "Official source",
          observedAt: now,
          claim: "Tickets are on sale",
        },
      ],
    });
    const catalog = new ArtistCatalog();
    catalog.registerPerformer({
      id: "group-aespa",
      kind: "group",
      canonicalName: "aespa",
      aliases: ["æspa"],
    });
    const repository = new InMemoryConcertRepository();
    const service = new ConcertDiscoveryService(catalog, repository);

    await service.refresh([fact]);
    const results = await service.discover({ profile, limit: 5 });

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      performerName: "aespa",
      status: "on_sale",
      verificationStatus: "verified",
      plannable: true,
    });
    expect(results[0]?.reasons[0]?.code).toBe("favorite-artist");
  });
});
