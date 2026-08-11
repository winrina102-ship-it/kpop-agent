import type { EvidenceV1 } from "@kpop-workspace/domain-contracts";
import { evidenceSchema } from "@kpop-workspace/domain-contracts";
import { describe, expect, it } from "vitest";

import {
  ArtistCatalog,
  Concert,
  deriveConcertId,
  normalizeIdentity,
  type ConcertObservation,
  type ConcertStatus,
} from "../src/index.js";

const evidence = (
  sourceId: string,
  observedAt: string,
  claim = "The concert lifecycle was observed",
): EvidenceV1 =>
  evidenceSchema.parse({
    sourceId,
    sourceUri: `https://example.test/${sourceId}`,
    title: `Source ${sourceId}`,
    observedAt,
    claim,
  });

const observation = (
  status: ConcertStatus,
  observedAt: string,
  overrides: Partial<ConcertObservation> = {},
): ConcertObservation => ({
  performerId: "group-aespa",
  venue: "Tokyo Dome",
  city: "Tokyo",
  startsAt: "2026-11-08T10:00:00Z",
  timeZone: "Asia/Tokyo",
  status,
  observedAt,
  verificationStatus: "verified",
  evidence: [evidence(`source-${status}`, observedAt)],
  ...overrides,
});

describe("ArtistCatalog", () => {
  it("normalizes explicit aliases and resolves member membership", () => {
    const catalog = new ArtistCatalog();
    catalog.registerPerformer({
      id: "group-aespa",
      kind: "group",
      canonicalName: "aespa",
      aliases: ["æspa", "エスパ"],
    });
    catalog.registerMember({
      id: "member-karina",
      canonicalName: "KARINA",
      groupId: "group-aespa",
      aliases: ["카리나"],
    });

    expect(normalizeIdentity("  ＡＥＳＰＡ   ")).toBe("aespa");
    expect(catalog.resolvePerformer("  ÆSPA ")?.id).toBe("group-aespa");
    expect(catalog.memberGroup(" 카리나 ")?.id).toBe("group-aespa");
  });

  it("rejects duplicate identities, alias collisions, and invalid membership", () => {
    const catalog = new ArtistCatalog();
    catalog.registerPerformer({
      id: "group-aespa",
      kind: "group",
      canonicalName: "aespa",
    });

    expect(() =>
      catalog.registerPerformer({
        id: "group-aespa",
        kind: "group",
        canonicalName: "aespa again",
      }),
    ).toThrow("already registered");
    expect(() =>
      catalog.registerPerformer({
        id: "group-other",
        kind: "group",
        canonicalName: "AESPA",
      }),
    ).toThrow("alias aespa is already registered");
    expect(() =>
      catalog.registerPerformer({
        id: "group-empty",
        kind: "group",
        canonicalName: "   ",
      }),
    ).toThrow("aliases cannot be empty");
    expect(() =>
      catalog.registerMember({
        id: "member-orphan",
        canonicalName: "Orphan",
        groupId: "missing-group",
      }),
    ).toThrow("is not registered");

    catalog.registerMember({
      id: "member-karina",
      canonicalName: "Karina",
      groupId: "group-aespa",
    });
    expect(() =>
      catalog.registerMember({
        id: "member-karina",
        canonicalName: "Karina Two",
        groupId: "group-aespa",
      }),
    ).toThrow("already registered");
    expect(catalog.resolveFavoritePerformer("Karina")?.id).toBe("group-aespa");
    expect(catalog.resolveFavoritePerformer("unknown")).toBeUndefined();
    expect(catalog.resolvePerformer("unknown")).toBeUndefined();
    expect(catalog.memberGroup("unknown")).toBeUndefined();
  });
});

describe("Concert identity and lifecycle", () => {
  it("derives a stable ID from canonical event identity", () => {
    const first = observation("announced", "2026-08-01T00:00:00Z");
    const second = observation("on_sale", "2026-08-02T00:00:00Z", {
      venue: "  TOKYO   DOME ",
      evidence: [evidence("another-source", "2026-08-02T00:00:00Z")],
    });

    expect(deriveConcertId(first)).toBe(deriveConcertId(second));
  });

  it("does not let an old on-sale observation override postponement", () => {
    const concert = new Concert(observation("on_sale", "2026-08-01T00:00:00Z"));
    concert.applyObservation(observation("postponed", "2026-08-03T00:00:00Z"));

    const result = concert.applyObservation(
      observation("on_sale", "2026-08-02T00:00:00Z", {
        evidence: [evidence("stale-sale", "2026-08-02T00:00:00Z")],
      }),
    );

    expect(result.outcome).toBe("ignored");
    expect(concert.status).toBe("postponed");
    expect(concert.evidence.map((item) => item.sourceId)).toContain(
      "stale-sale",
    );
  });

  it("keeps cancellation terminal while retaining rejected evidence", () => {
    const concert = new Concert(
      observation("cancelled", "2026-08-03T00:00:00Z"),
    );

    const result = concert.applyObservation(
      observation("on_sale", "2026-08-04T00:00:00Z", {
        evidence: [evidence("bad-reopen", "2026-08-04T00:00:00Z")],
      }),
    );

    expect(result).toEqual({
      outcome: "rejected",
      reason: "cancelled concerts cannot transition",
    });
    expect(concert.status).toBe("cancelled");
    expect(concert.evidence.map((item) => item.sourceId)).toContain(
      "bad-reopen",
    );
  });

  it("uses safety-first precedence for equal-time conflicts", () => {
    const concert = new Concert(observation("on_sale", "2026-08-03T00:00:00Z"));

    concert.applyObservation(observation("postponed", "2026-08-03T00:00:00Z"));

    expect(concert.status).toBe("postponed");

    const ignored = concert.applyObservation(
      observation("on_sale", "2026-08-03T00:00:00Z"),
    );
    expect(ignored).toEqual({
      outcome: "ignored",
      reason: "safer equal-time state retained",
    });
  });

  it("rejects an invalid forward transition without changing lifecycle state", () => {
    const concert = new Concert(observation("on_sale", "2026-08-01T00:00:00Z"));

    const result = concert.applyObservation(
      observation("announced", "2026-08-02T00:00:00Z", {
        evidence: [evidence("regression", "2026-08-02T00:00:00Z")],
      }),
    );

    expect(result).toEqual({
      outcome: "rejected",
      reason: "invalid transition from on_sale to announced",
    });
    expect(concert.status).toBe("on_sale");
    expect(concert.evidence.map(({ sourceId }) => sourceId)).toContain(
      "regression",
    );
  });

  it("de-duplicates evidence and keeps the newest duplicate", () => {
    const older = evidence("agency", "2026-08-01T00:00:00Z", "Official notice");
    const newer = evidence("agency", "2026-08-02T00:00:00Z", "Official notice");
    const media = evidence("media", "2026-08-02T01:00:00Z", "Media report");
    const concert = new Concert(
      observation("announced", "2026-08-01T00:00:00Z", {
        evidence: [older],
      }),
    );

    concert.applyObservation(
      observation("on_sale", "2026-08-02T00:00:00Z", {
        evidence: [newer, media],
      }),
    );

    expect(concert.evidence).toHaveLength(2);
    expect(concert.evidence).toContainEqual(newer);
    expect(concert.evidence.map((item) => item.sourceId)).toEqual([
      "agency",
      "media",
    ]);

    concert.applyObservation(
      observation("on_sale", "2026-08-03T00:00:00Z", {
        evidence: [older],
      }),
    );
    expect(concert.evidence).toContainEqual(newer);
  });

  it("rejects observations for a different stable concert", () => {
    const concert = new Concert(
      observation("announced", "2026-08-01T00:00:00Z"),
    );

    expect(
      concert.applyObservation(
        observation("on_sale", "2026-08-02T00:00:00Z", {
          venue: "Kyocera Dome",
        }),
      ),
    ).toEqual({
      outcome: "rejected",
      reason: "observation belongs to a different concert",
    });
  });

  it.each([
    ["rumour", "verified", false],
    ["announced", "unverified", false],
    ["presale", "partially-verified", false],
    ["on_sale", "disputed", false],
    ["postponed", "verified", false],
    ["cancelled", "verified", false],
    ["sold_out", "verified", true],
  ] as const)(
    "publishes %s / %s with plannable=%s",
    (status, verificationStatus, expected) => {
      const concert = new Concert(
        observation(status, "2026-08-01T00:00:00Z", {
          verificationStatus,
        }),
      );

      expect(concert.plannable).toBe(expected);
    },
  );
});
