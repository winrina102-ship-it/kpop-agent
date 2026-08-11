import { describe, expect, it } from "vitest";

import {
  artifactEnvelopeSchema,
  handoffEnvelopeSchema,
} from "../../../packages/domain-contracts/src/index.js";

describe("codex/contracts-domain-baseline E2E", () => {
  it("round-trips a producer artifact and consented handoff into a strict consumer", () => {
    const now = "2026-08-10T06:00:00Z";
    const evidence = {
      sourceId: "official-source",
      sourceUri: "https://example.test/source",
      title: "Official source",
      observedAt: now,
      claim: "Trip facts",
    };
    const artifact = artifactEnvelopeSchema.parse({
      schemaVersion: "1.0",
      id: "trip-guide-1",
      artifactType: "trip-guide",
      producer: "travel-agent",
      runId: "travel-run-1",
      createdAt: now,
      language: "en",
      evidence: [evidence],
      payload: {
        origin: "Shanghai",
        destination: "Seoul",
        startsOn: "2026-09-01",
        endsOn: "2026-09-03",
        timezone: "Asia/Seoul",
        budget: { currency: "CNY", minorAmount: 500_000 },
        summary: "Concert trip",
      },
    });
    const handoff = {
      schemaVersion: "1.0",
      id: "handoff-1",
      producer: "travel-agent",
      runId: "travel-run-1",
      createdAt: now,
      evidence: [evidence],
      sourceContext: "travel",
      targetContext: "creative",
      artifactIds: [artifact.id],
      purpose: "Create recap",
      consent: {
        consentId: "consent-1",
        grantedBy: "user-1",
        grantedAt: now,
        sourceContext: "travel",
        targetContext: "creative",
        artifactIds: [artifact.id],
        purpose: "Create recap",
      },
    };

    const wire = JSON.parse(JSON.stringify({ artifact, handoff })) as {
      artifact: unknown;
      handoff: unknown;
    };
    expect(artifactEnvelopeSchema.parse(wire.artifact)).toEqual(artifact);
    expect(handoffEnvelopeSchema.parse(wire.handoff)).toEqual(handoff);
    expect(() =>
      handoffEnvelopeSchema.parse({ ...handoff, artifactIds: ["other"] }),
    ).toThrow();
  });
});
