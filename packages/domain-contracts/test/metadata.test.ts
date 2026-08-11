import { describe, expect, it } from "vitest";

import { domainEventMetadataSchema, languageTagSchema } from "../src/index.js";

describe("domain event metadata", () => {
  it("accepts complete v1 metadata", () => {
    const metadata = {
      schemaVersion: "1.0",
      eventId: "24539941-1764-43e6-a508-a668dbd6c36f",
      eventName: "ConcertFactsVerified",
      producer: "information-acquisition-agent",
      runId: "66520a22-31da-40b5-99e0-b81494fc91b6",
      occurredAt: "2026-08-06T10:15:30Z",
      correlationId: "77e5231e-57c3-487c-9f26-b97352254e16",
    };
    expect(domainEventMetadataSchema.parse(metadata)).toEqual(metadata);
  });

  it("rejects event names that are not in past tense", () => {
    expect(() =>
      domainEventMetadataSchema.parse({
        schemaVersion: "1.0",
        eventId: "24539941-1764-43e6-a508-a668dbd6c36f",
        eventName: "VerifyConcertFacts",
        producer: "information-acquisition-agent",
        runId: "66520a22-31da-40b5-99e0-b81494fc91b6",
        occurredAt: "2026-08-06T10:15:30Z",
      }),
    ).toThrow();
  });

  it("validates BCP 47 language tags", () => {
    expect(languageTagSchema.parse("ko-KR")).toBe("ko-KR");
    expect(() => languageTagSchema.parse("not_a_language")).toThrow();
  });
});
