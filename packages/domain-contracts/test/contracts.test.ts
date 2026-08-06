import { describe, expect, it } from "vitest";

import {
  artifactEnvelopeSchema,
  agentTypeSchema,
  contractErrorSchema,
  fanProfileProjectionSchema,
  factSubjectRefSchema,
  handoffEnvelopeSchema,
  moneySchema,
  utcTimestampSchema,
  verificationStatusSchema,
  verifiedFactProjectionSchema,
} from "../src/index.js";

import concertFacts from "./fixtures/concert-facts.v1.json";
import promptPack from "./fixtures/prompt-pack.v1.json";
import storyboard from "./fixtures/storyboard.v1.json";
import tripGuide from "./fixtures/trip-guide.v1.json";
import verificationReport from "./fixtures/verification-report.v1.json";

const artifacts = [
  concertFacts,
  tripGuide,
  storyboard,
  promptPack,
  verificationReport,
];

describe("v1 artifact envelopes", () => {
  it.each(artifacts)(
    "parses valid $artifactType fixtures independently",
    (fixture) => {
      expect(artifactEnvelopeSchema.parse(fixture)).toEqual(fixture);
    },
  );

  it.each(artifacts)(
    "survives a JSON roundtrip for $artifactType",
    (fixture) => {
      const roundTripped: unknown = JSON.parse(JSON.stringify(fixture));
      expect(artifactEnvelopeSchema.parse(roundTripped)).toEqual(fixture);
    },
  );

  it("rejects an unknown schema version", () => {
    expect(() =>
      artifactEnvelopeSchema.parse({ ...concertFacts, schemaVersion: "2.0" }),
    ).toThrow();
  });

  it("rejects missing evidence", () => {
    expect(() =>
      artifactEnvelopeSchema.parse({ ...concertFacts, evidence: [] }),
    ).toThrow();
  });

  it("rejects an invalid IANA time zone", () => {
    const payload = { ...concertFacts.payload, timezone: "Mars/Olympus_Mons" };
    expect(() =>
      artifactEnvelopeSchema.parse({ ...concertFacts, payload }),
    ).toThrow();
  });
});

describe("shared value objects", () => {
  it("treats identifiers as opaque and uses one AgentType vocabulary", () => {
    expect(
      artifactEnvelopeSchema.parse({
        ...concertFacts,
        id: "artifact_external_42",
      }).id,
    ).toBe("artifact_external_42");
    expect(agentTypeSchema.parse("travel-agent")).toBe("travel-agent");
    expect(() => agentTypeSchema.parse("arbitrary-agent")).toThrow();
  });

  it("accepts UTC timestamps and rejects non-UTC offsets", () => {
    expect(utcTimestampSchema.parse("2026-08-06T10:15:30Z")).toBe(
      "2026-08-06T10:15:30Z",
    );
    expect(() =>
      utcTimestampSchema.parse("2026-08-06T18:15:30+08:00"),
    ).toThrow();
  });

  it("requires ISO 4217 currencies and integer minor units", () => {
    expect(moneySchema.parse({ currency: "KRW", minorAmount: 125000 })).toEqual(
      {
        currency: "KRW",
        minorAmount: 125000,
      },
    );
    expect(() =>
      moneySchema.parse({ currency: "NOT", minorAmount: 10 }),
    ).toThrow();
    expect(() =>
      moneySchema.parse({ currency: "USD", minorAmount: 10.5 }),
    ).toThrow();
  });
});

describe("wave 1 public projections", () => {
  const consent = {
    consentId: "consent_profile_1",
    grantedBy: "user_123",
    grantedAt: "2026-08-06T10:19:00Z",
    sourceContext: "identity",
    targetContext: "travel",
    artifactIds: [],
    profileFields: ["preferredLanguage", "favoriteArtists"],
    purpose: "personalize-trip",
  };

  it("accepts a fan profile projection limited to consented fields", () => {
    const projection = {
      schemaVersion: "1.0",
      projectionId: "profile_projection_1",
      subjectUserId: "user_123",
      producer: "identity-agent",
      runId: "run_profile_1",
      createdAt: "2026-08-06T10:20:00Z",
      targetContext: "travel",
      fields: [
        { field: "preferredLanguage", value: "zh-CN" },
        { field: "favoriteArtists", value: ["Example Group"] },
      ],
      consent,
    };
    expect(fanProfileProjectionSchema.parse(projection)).toEqual(projection);
  });

  it("rejects a profile field outside the consent scope", () => {
    expect(() =>
      fanProfileProjectionSchema.parse({
        schemaVersion: "1.0",
        projectionId: "profile_projection_2",
        subjectUserId: "user_123",
        producer: "identity-agent",
        runId: "run_profile_1",
        createdAt: "2026-08-06T10:20:00Z",
        targetContext: "travel",
        fields: [{ field: "homeCity", value: "Shanghai" }],
        consent,
      }),
    ).toThrow();
  });

  it("rejects revoked or mismatched profile consent", () => {
    const baseProjection = {
      schemaVersion: "1.0",
      projectionId: "profile_projection_3",
      subjectUserId: "user_123",
      producer: "identity-agent",
      runId: "run_profile_1",
      createdAt: "2026-08-06T10:20:00Z",
      targetContext: "travel",
      fields: [{ field: "preferredLanguage", value: "zh-CN" }],
    };
    expect(() =>
      fanProfileProjectionSchema.parse({
        ...baseProjection,
        consent: { ...consent, revokedAt: "2026-08-06T10:20:01Z" },
      }),
    ).toThrow();
    expect(() =>
      fanProfileProjectionSchema.parse({
        ...baseProjection,
        consent: { ...consent, targetContext: "creative" },
      }),
    ).toThrow();
  });

  it("accepts a verified fact projection with a typed subject", () => {
    const projection = {
      schemaVersion: "1.0",
      projectionId: "fact_projection_1",
      producer: "information-acquisition-agent",
      runId: "run_fact_1",
      createdAt: "2026-08-06T10:20:00Z",
      subject: {
        subjectType: "concert",
        subjectId: "concert_42",
        label: "Seoul show",
      },
      predicate: "startsAt",
      value: "2026-10-10T10:00:00Z",
      verificationStatus: "verified",
      evidence: concertFacts.evidence,
    };
    expect(verifiedFactProjectionSchema.parse(projection)).toEqual(projection);
    expect(factSubjectRefSchema.parse(projection.subject)).toEqual(
      projection.subject,
    );
    expect(verificationStatusSchema.parse("verified")).toBe("verified");
  });
});

describe("consented handoffs", () => {
  const validHandoff = {
    schemaVersion: "1.0",
    id: "c1cf6384-3cbe-4561-aeba-7a28800c4474",
    producer: "travel-agent",
    runId: "66520a22-31da-40b5-99e0-b81494fc91b6",
    createdAt: "2026-08-06T10:20:00Z",
    evidence: concertFacts.evidence,
    sourceContext: "travel",
    targetContext: "creative",
    artifactIds: [concertFacts.id],
    purpose: "create-concert-storyboard",
    consent: {
      consentId: "f9c4a91b-b702-4be4-8a01-07848a907fb4",
      grantedBy: "e3707ba7-e543-45aa-a5cd-89e7846ad881",
      grantedAt: "2026-08-06T10:19:00Z",
      sourceContext: "travel",
      targetContext: "creative",
      artifactIds: [concertFacts.id],
      purpose: "create-concert-storyboard",
    },
  };

  it("accepts a handoff with exact active consent", () => {
    expect(handoffEnvelopeSchema.parse(validHandoff)).toEqual(validHandoff);
  });

  it("rejects missing or revoked consent", () => {
    const withoutConsent = Object.fromEntries(
      Object.entries(validHandoff).filter(([key]) => key !== "consent"),
    );
    expect(() => handoffEnvelopeSchema.parse(withoutConsent)).toThrow();
    expect(() =>
      handoffEnvelopeSchema.parse({
        ...validHandoff,
        consent: { ...validHandoff.consent, revokedAt: "2026-08-06T10:19:30Z" },
      }),
    ).toThrow();
  });

  it.each([
    ["sourceContext", "fan-discovery"],
    ["targetContext", "connector"],
    ["purpose", "publish-to-social"],
  ] as const)("rejects consent with mismatched %s", (field, value) => {
    expect(() =>
      handoffEnvelopeSchema.parse({
        ...validHandoff,
        consent: { ...validHandoff.consent, [field]: value },
      }),
    ).toThrow();
  });

  it("rejects consent that does not cover every artifact", () => {
    expect(() =>
      handoffEnvelopeSchema.parse({
        ...validHandoff,
        artifactIds: [...validHandoff.artifactIds, tripGuide.id],
      }),
    ).toThrow();
  });
});

describe("contract errors", () => {
  it("preserves stable classification through serialization", () => {
    const error = {
      schemaVersion: "1.0",
      code: "CONSENT_REVOKED",
      category: "authorization",
      message: "Consent is no longer active",
      retryable: false,
      details: { consentId: "f9c4a91b-b702-4be4-8a01-07848a907fb4" },
    };

    const serialized = JSON.stringify(contractErrorSchema.parse(error));
    expect(contractErrorSchema.parse(JSON.parse(serialized))).toEqual(error);
  });
});
