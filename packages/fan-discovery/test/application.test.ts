import {
  fanProfileProjectionSchema,
  verifiedFactProjectionSchema,
  type FanProfileProjectionV1,
  type VerifiedFactProjectionV1,
} from "@kpop-workspace/domain-contracts";
import { describe, expect, it } from "vitest";

import {
  ArtistCatalog,
  ConcertDiscoveryService,
  DiscoveryInputError,
  InMemoryConcertRepository,
} from "../src/index.js";

const catalogFixture = (): ArtistCatalog => {
  const catalog = new ArtistCatalog();
  catalog.registerPerformer({
    id: "group-aespa",
    kind: "group",
    canonicalName: "aespa",
    aliases: ["æspa"],
  });
  catalog.registerPerformer({
    id: "group-ive",
    kind: "group",
    canonicalName: "IVE",
  });
  return catalog;
};

const profileFixture = (
  favoriteArtists: readonly string[] = ["æspa"],
): FanProfileProjectionV1 =>
  fanProfileProjectionSchema.parse({
    schemaVersion: "1.0",
    projectionId: "profile-projection-1",
    subjectUserId: "fan-1",
    producer: "identity-agent",
    runId: "identity-run-1",
    createdAt: "2026-08-01T00:00:00Z",
    targetContext: "fan-discovery",
    fields: [{ field: "favoriteArtists", value: favoriteArtists }],
    consent: {
      consentId: "consent-1",
      grantedBy: "fan-1",
      grantedAt: "2026-08-01T00:00:00Z",
      sourceContext: "identity",
      targetContext: "fan-discovery",
      artifactIds: [],
      profileFields: ["favoriteArtists"],
      purpose: "Personalized concert discovery",
    },
  });

interface FactOptions {
  readonly id: string;
  readonly artistName: string;
  readonly startsAt: string;
  readonly observedAt: string;
  readonly status?: string;
  readonly verificationStatus?: string;
  readonly sourceIds?: readonly string[];
}

const factFixture = (options: FactOptions): VerifiedFactProjectionV1 =>
  verifiedFactProjectionSchema.parse({
    schemaVersion: "1.0",
    projectionId: options.id,
    producer: "information-acquisition-agent",
    runId: "acquisition-run-1",
    createdAt: options.observedAt,
    subject: {
      subjectType: "concert",
      subjectId: `subject-${options.id}`,
      label: `${options.artistName} concert`,
    },
    predicate: "concert.lifecycle",
    value: {
      artistName: options.artistName,
      venue: "Tokyo Dome",
      city: "Tokyo",
      startsAt: options.startsAt,
      timeZone: "Asia/Tokyo",
      status: options.status ?? "announced",
      observedAt: options.observedAt,
    },
    verificationStatus: options.verificationStatus ?? "verified",
    evidence: (options.sourceIds ?? [`source-${options.id}`]).map(
      (sourceId) => ({
        sourceId,
        sourceUri: `https://example.test/${sourceId}`,
        title: `Source ${sourceId}`,
        observedAt: options.observedAt,
        claim: `${options.artistName} concert lifecycle`,
      }),
    ),
  });

describe("ConcertDiscoveryService", () => {
  it("merges observations under a stable concert ID and preserves source coverage", async () => {
    const repository = new InMemoryConcertRepository();
    const service = new ConcertDiscoveryService(catalogFixture(), repository);

    const refreshed = await service.refresh([
      factFixture({
        id: "announce",
        artistName: "aespa",
        startsAt: "2026-11-08T10:00:00Z",
        observedAt: "2026-08-01T00:00:00Z",
        sourceIds: ["agency"],
      }),
      factFixture({
        id: "sale",
        artistName: "ÆSPA",
        startsAt: "2026-11-08T10:00:00Z",
        observedAt: "2026-08-02T00:00:00Z",
        status: "on_sale",
        sourceIds: ["ticketing"],
      }),
    ]);

    expect(new Set(refreshed.map(({ concertId }) => concertId)).size).toBe(1);
    const [result] = await service.discover({
      profile: profileFixture(),
      limit: 10,
    });
    expect(result?.status).toBe("on_sale");
    expect(result?.evidence.map(({ sourceId }) => sourceId)).toEqual([
      "agency",
      "ticketing",
    ]);
  });

  it("ranks favourite artists first with a traceable explanation", async () => {
    const repository = new InMemoryConcertRepository();
    const service = new ConcertDiscoveryService(catalogFixture(), repository);
    await service.refresh([
      factFixture({
        id: "ive-sooner",
        artistName: "IVE",
        startsAt: "2026-10-01T10:00:00Z",
        observedAt: "2026-08-02T00:00:00Z",
      }),
      factFixture({
        id: "aespa-later",
        artistName: "aespa",
        startsAt: "2026-11-08T10:00:00Z",
        observedAt: "2026-08-02T00:00:00Z",
      }),
    ]);

    const results = await service.discover({
      profile: profileFixture(["æspa"]),
      limit: 10,
    });

    expect(results.map(({ performerName }) => performerName)).toEqual([
      "aespa",
      "IVE",
    ]);
    expect(results[0]?.reasons).toEqual([
      {
        code: "favorite-artist",
        profileField: "favoriteArtists",
        message: "Recommended because aespa is in favoriteArtists",
      },
    ]);
    expect(results[1]?.reasons).toEqual([]);
  });

  it("filters by inclusive freshness cutoff and applies the result limit", async () => {
    const repository = new InMemoryConcertRepository();
    const service = new ConcertDiscoveryService(catalogFixture(), repository);
    await service.refresh([
      factFixture({
        id: "stale",
        artistName: "aespa",
        startsAt: "2026-10-01T10:00:00Z",
        observedAt: "2026-07-31T23:59:59Z",
      }),
      factFixture({
        id: "fresh-one",
        artistName: "aespa",
        startsAt: "2026-11-01T10:00:00Z",
        observedAt: "2026-08-01T00:00:00Z",
      }),
      factFixture({
        id: "fresh-two",
        artistName: "IVE",
        startsAt: "2026-12-01T10:00:00Z",
        observedAt: "2026-08-02T00:00:00Z",
      }),
    ]);

    const results = await service.discover({
      profile: profileFixture(),
      limit: 1,
      freshnessCutoff: "2026-08-01T00:00:00Z",
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.performerName).toBe("aespa");
    expect(results[0]?.observedAt).toBe("2026-08-01T00:00:00Z");
  });

  it("never publishes rumours or unverified facts as plannable", async () => {
    const repository = new InMemoryConcertRepository();
    const service = new ConcertDiscoveryService(catalogFixture(), repository);
    await service.refresh([
      factFixture({
        id: "rumour",
        artistName: "aespa",
        startsAt: "2026-11-08T10:00:00Z",
        observedAt: "2026-08-01T00:00:00Z",
        status: "rumour",
      }),
      factFixture({
        id: "unverified",
        artistName: "IVE",
        startsAt: "2026-12-08T10:00:00Z",
        observedAt: "2026-08-01T00:00:00Z",
        verificationStatus: "unverified",
      }),
    ]);

    const results = await service.discover({
      profile: profileFixture(),
      limit: 10,
    });

    expect(results).toHaveLength(2);
    expect(results.every(({ plannable }) => !plannable)).toBe(true);
  });

  it("rejects unknown aliases and invalid query controls without partial writes", async () => {
    const repository = new InMemoryConcertRepository();
    const service = new ConcertDiscoveryService(catalogFixture(), repository);

    await expect(
      service.refresh([
        factFixture({
          id: "unknown",
          artistName: "Unknown group",
          startsAt: "2026-11-08T10:00:00Z",
          observedAt: "2026-08-01T00:00:00Z",
        }),
      ]),
    ).rejects.toThrow(DiscoveryInputError);
    expect(await repository.list()).toEqual([]);

    await expect(
      service.refresh([
        factFixture({
          id: "valid-first",
          artistName: "aespa",
          startsAt: "2026-11-08T10:00:00Z",
          observedAt: "2026-08-01T00:00:00Z",
        }),
        factFixture({
          id: "invalid-second",
          artistName: "Unknown group",
          startsAt: "2026-12-08T10:00:00Z",
          observedAt: "2026-08-01T00:00:00Z",
        }),
      ]),
    ).rejects.toThrow("unknown artist alias");
    expect(await repository.list()).toEqual([]);

    await expect(
      service.discover({ profile: profileFixture(), limit: 0 }),
    ).rejects.toThrow("limit must be a positive integer");
    await expect(
      service.discover({
        profile: profileFixture(),
        limit: 1,
        freshnessCutoff: "tomorrow",
      }),
    ).rejects.toThrow("freshnessCutoff must be a valid UTC ISO 8601 timestamp");
  });

  it("rejects a profile that is not actively projected to fan-discovery", async () => {
    const service = new ConcertDiscoveryService(
      catalogFixture(),
      new InMemoryConcertRepository(),
    );
    const profile = profileFixture();
    const revoked = {
      ...profile,
      consent: {
        ...profile.consent,
        revokedAt: "2026-08-02T00:00:00Z",
      },
    } as FanProfileProjectionV1;

    await expect(
      service.discover({ profile: revoked, limit: 10 }),
    ).rejects.toThrow("profile consent is not active for fan-discovery");
  });

  it("validates local fact payloads at the context boundary", async () => {
    const service = new ConcertDiscoveryService(
      catalogFixture(),
      new InMemoryConcertRepository(),
    );
    const valid = factFixture({
      id: "valid",
      artistName: "aespa",
      startsAt: "2026-11-08T10:00:00Z",
      observedAt: "2026-08-01T00:00:00Z",
    });
    const cases: readonly [VerifiedFactProjectionV1, string][] = [
      [
        { ...valid, producer: "fan-discovery-agent" },
        "fact must describe a concert lifecycle",
      ],
      [{ ...valid, value: [] }, "concert fact value must be an object"],
      [
        { ...valid, value: { ...(valid.value as object), artistName: " " } },
        "concert fact artistName must be a string",
      ],
      [
        { ...valid, value: { ...(valid.value as object), status: "maybe" } },
        "unsupported concert status",
      ],
      [
        { ...valid, value: { ...(valid.value as object), startsAt: "soon" } },
        "concert timestamps must be valid UTC ISO 8601",
      ],
      [
        {
          ...valid,
          value: { ...(valid.value as object), timeZone: "Mars/Olympus" },
        },
        "concert timeZone must be a valid IANA time zone",
      ],
    ];

    for (const [fact, message] of cases) {
      await expect(service.refresh([fact])).rejects.toThrow(message);
    }
  });

  it("handles absent, unknown, and malformed favourite artist fields safely", async () => {
    const repository = new InMemoryConcertRepository();
    const service = new ConcertDiscoveryService(catalogFixture(), repository);
    await service.refresh([
      factFixture({
        id: "aespa",
        artistName: "aespa",
        startsAt: "2026-11-08T10:00:00Z",
        observedAt: "2026-08-01T00:00:00Z",
      }),
    ]);

    const unknownFavorite = await service.discover({
      profile: profileFixture(["not-in-catalog"]),
      limit: 1,
    });
    expect(unknownFavorite[0]?.reasons).toEqual([]);

    const profile = profileFixture();
    const noFavorite = {
      ...profile,
      fields: [{ field: "displayName", value: "Fan" }],
    } as FanProfileProjectionV1;
    const noFavoriteResults = await service.discover({
      profile: noFavorite,
      limit: 1,
    });
    expect(noFavoriteResults[0]?.reasons).toEqual([]);

    const malformed = {
      ...profile,
      fields: [{ field: "favoriteArtists", value: "aespa" }],
    } as FanProfileProjectionV1;
    await expect(
      service.discover({ profile: malformed, limit: 1 }),
    ).rejects.toThrow("favoriteArtists must be an array of strings");
    await expect(service.discover({ profile, limit: 1.5 })).rejects.toThrow(
      "limit must be a positive integer",
    );
  });

  it("returns an empty feed when no concert facts are available", async () => {
    const service = new ConcertDiscoveryService(
      catalogFixture(),
      new InMemoryConcertRepository(),
    );

    await expect(
      service.discover({ profile: profileFixture(), limit: 10 }),
    ).resolves.toEqual([]);
  });
});
