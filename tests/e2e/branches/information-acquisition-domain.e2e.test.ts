import { describe, expect, it } from "vitest";

import { verifiedFactProjectionSchema } from "../../../packages/domain-contracts/src/index.js";
import {
  FixedClock,
  InMemoryObservationRepository,
  PredicateTtlPolicy,
  RecordObservation,
  VerifyFact,
} from "../../../packages/information-acquisition/src/index.js";

describe("codex/information-acquisition-domain E2E", () => {
  it("records sourced evidence, publishes after persistence, and emits a verified projection", async () => {
    const repository = new InMemoryObservationRepository();
    const published: unknown[] = [];
    const record = new RecordObservation(repository, {
      publish(event) {
        published.push(event);
        return Promise.resolve();
      },
    });
    const input = {
      observationId: "observation-1",
      idempotencyKey: "concert-1:lifecycle:official",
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
        observedAt: "2026-08-10T06:00:00Z",
      },
      source: {
        sourceId: "promoter",
        sourceUri: "https://example.test/promoter",
        title: "Official promoter",
        tier: "official" as const,
      },
      observedAt: "2026-08-10T06:00:00Z",
      evidence: {
        sourceId: "promoter",
        sourceUri: "https://example.test/promoter",
        title: "Official announcement",
        observedAt: "2026-08-10T06:00:00Z",
        claim: "Concert tickets are on sale",
      },
    };
    await record.execute(input);
    await record.execute(input);
    const verified = await new VerifyFact(
      repository,
      new FixedClock("2026-08-10T06:00:01Z"),
      new PredicateTtlPolicy({ "concert.lifecycle": 86_400_000 }),
    ).execute({
      subject: input.subject,
      predicate: input.predicate,
      projectionId: "projection-1",
      runId: "acquisition-run-1",
    });

    expect(verified.status).toBe("verified");
    expect(verifiedFactProjectionSchema.parse(verified.projection)).toEqual(
      verified.projection,
    );
    expect(published).toHaveLength(1);
    expect(
      await repository.listByFact("concert", "concert-1", input.predicate),
    ).toHaveLength(1);
  });
});
