import { readFileSync } from "node:fs";

import { verifiedFactProjectionSchema } from "@kpop-workspace/domain-contracts";
import { describe, expect, it } from "vitest";

import {
  DomainRuleError,
  FixedClock,
  InMemoryObservationRepository,
  PredicateTtlPolicy,
  RecordObservation,
  VerifyFact,
  createFactObservation,
  evaluateFreshness,
  type FactObservationInput,
} from "../src/index.js";

const baseObservation = (): FactObservationInput => ({
  observationId: "observation_1",
  idempotencyKey: "concert_42:venue:official",
  subject: {
    subjectType: "concert",
    subjectId: "concert_42",
    label: "Seoul show",
  },
  predicate: "venue",
  value: "KSPO Dome",
  source: {
    sourceId: "official_promoter",
    sourceUri: "https://example.com/official",
    title: "Official promoter",
    tier: "official",
  },
  observedAt: "2026-08-06T10:00:00Z",
  evidence: {
    sourceId: "official_promoter",
    sourceUri: "https://example.com/official",
    title: "Official notice",
    observedAt: "2026-08-06T10:00:00Z",
    claim: "Venue is KSPO Dome",
  },
});

describe("fact observation", () => {
  it("requires a source and UTC observedAt", () => {
    expect(() =>
      createFactObservation({ ...baseObservation(), source: undefined }),
    ).toThrowError(DomainRuleError);
    expect(() =>
      createFactObservation({ ...baseObservation(), observedAt: undefined }),
    ).toThrowError(DomainRuleError);
    expect(() =>
      createFactObservation({
        ...baseObservation(),
        observedAt: "2026-08-06T18:00:00+08:00",
      }),
    ).toThrowError(/OBSERVED_AT_INVALID/);
    expect(() =>
      createFactObservation({
        ...baseObservation(),
        source: { ...baseObservation().source!, sourceUri: "file:///tmp/fact" },
      }),
    ).toThrowError(/SOURCE_INVALID/);
  });

  it("uses injected TTL and clock to classify freshness", () => {
    const observation = createFactObservation(baseObservation());
    const policy = new PredicateTtlPolicy({ venue: 60 * 60 * 1000 });

    expect(
      evaluateFreshness(
        observation,
        new FixedClock("2026-08-06T10:59:59Z"),
        policy,
      ).fresh,
    ).toBe(true);
    expect(
      evaluateFreshness(
        observation,
        new FixedClock("2026-08-06T11:00:01Z"),
        policy,
      ).fresh,
    ).toBe(false);
    expect(() =>
      evaluateFreshness(
        observation,
        new FixedClock("2026-08-06T09:59:59Z"),
        policy,
      ),
    ).toThrowError(/FUTURE_OBSERVATION/);
    expect(() =>
      new PredicateTtlPolicy({ venue: -1 }).ttlMsFor("venue"),
    ).toThrowError(RangeError);
  });
});

describe("record observation", () => {
  it("is idempotent and appends unique evidence history", async () => {
    const repository = new InMemoryObservationRepository();
    const useCase = new RecordObservation(repository);
    const first = await useCase.execute(baseObservation());
    const retry = await useCase.execute({
      ...baseObservation(),
      evidence: {
        ...baseObservation().evidence!,
        title: "Mirrored official notice",
        sourceUri: "https://mirror.example.com/official",
      },
    });
    const repeatedRetry = await useCase.execute({
      ...baseObservation(),
      evidence: {
        ...baseObservation().evidence!,
        title: "Mirrored official notice",
        sourceUri: "https://mirror.example.com/official",
      },
    });

    expect(first.created).toBe(true);
    expect(retry.created).toBe(false);
    expect(retry.observation.evidenceHistory).toHaveLength(2);
    expect(repeatedRetry.observation.evidenceHistory).toHaveLength(2);
    expect(
      await repository.listByFact("concert", "concert_42", "venue"),
    ).toHaveLength(1);
  });

  it("rejects the same idempotency key with a different payload", async () => {
    const repository = new InMemoryObservationRepository();
    const useCase = new RecordObservation(repository);
    await useCase.execute(baseObservation());

    await expect(
      useCase.execute({ ...baseObservation(), value: "Jamsil Arena" }),
    ).rejects.toThrowError(/IDEMPOTENCY_PAYLOAD_CONFLICT/);
  });

  it("publishes FactObserved only after repository success", async () => {
    const published: unknown[] = [];
    const eventSink = {
      publish: (event: unknown) => {
        published.push(event);
        return Promise.resolve();
      },
    };
    const successful = new RecordObservation(
      new InMemoryObservationRepository(),
      eventSink,
    );
    await successful.execute(baseObservation());
    await successful.execute(baseObservation());

    const repositoryFailure = new Error("repository unavailable");
    const failing = new RecordObservation(
      {
        saveIdempotently: () => Promise.reject(repositoryFailure),
        listByFact: () => Promise.resolve([]),
      },
      eventSink,
    );
    await expect(
      failing.execute({
        ...baseObservation(),
        observationId: "observation_failed",
        idempotencyKey: "concert_42:venue:failed",
      }),
    ).rejects.toBe(repositoryFailure);

    expect(published).toEqual([
      {
        schemaVersion: "1.0",
        eventId: "fact-observed:observation_1",
        eventName: "FactObserved",
        occurredAt: "2026-08-06T10:00:00Z",
        observationId: "observation_1",
        idempotencyKey: "concert_42:venue:official",
        subject: {
          subjectType: "concert",
          subjectId: "concert_42",
          label: "Seoul show",
        },
        predicate: "venue",
      },
    ]);
  });
});

describe("deterministic fact verification", () => {
  const verify = async (
    inputs: FactObservationInput[],
    now = "2026-08-06T12:00:00Z",
  ) => {
    const repository = new InMemoryObservationRepository();
    const recorder = new RecordObservation(repository);
    for (const input of inputs) await recorder.execute(input);
    return new VerifyFact(
      repository,
      new FixedClock(now),
      new PredicateTtlPolicy({
        venue: 72 * 60 * 60 * 1000,
        ticketStatus: 24 * 60 * 60 * 1000,
      }),
    ).execute({
      subject: inputs[0]!.subject!,
      predicate: inputs[0]!.predicate!,
      projectionId: "projection_ticket_status",
      runId: "run_fixture",
    });
  };

  it("never verifies rumor-only evidence", async () => {
    const result = await verify([
      {
        ...baseObservation(),
        source: { ...baseObservation().source!, tier: "rumor" },
      },
    ]);

    expect(result.status).toBe("unverified");
    expect(result.reason).toBe("RUMOR_ONLY");
  });

  it("verifies a consistent fresh fact from the strongest non-rumor tier", async () => {
    const result = await verify([baseObservation()]);
    expect(result.status).toBe("verified");
    expect(result.reason).toBe("HIGHEST_TIER_CONSENSUS");
    expect(result.value).toBe("KSPO Dome");
  });

  it("marks conflicting values at the strongest equal tier disputed", async () => {
    const second = baseObservation();
    const result = await verify([
      baseObservation(),
      {
        ...second,
        observationId: "observation_2",
        idempotencyKey: "concert_42:venue:official-2",
        value: "Jamsil Arena",
        source: {
          ...second.source!,
          sourceId: "official_artist",
          sourceUri: "https://artist.example.com/notice",
          title: "Official artist",
        },
        evidence: {
          ...second.evidence!,
          sourceId: "official_artist",
          sourceUri: "https://artist.example.com/notice",
          claim: "Venue is Jamsil Arena",
        },
      },
    ]);

    expect(result.status).toBe("disputed");
    expect(result.reason).toBe("SAME_TIER_CONFLICT");
    expect(result.evidence).toHaveLength(2);
  });

  it("returns unverified when every observation is expired", async () => {
    const result = await verify([baseObservation()], "2026-08-10T12:00:00Z");
    expect(result.status).toBe("unverified");
    expect(result.reason).toBe("NO_FRESH_EVIDENCE");
  });

  it("matches the frozen official cancellation projection fixture", async () => {
    const input = JSON.parse(
      readFileSync(
        new URL("./fixtures/official-cancellation.input.json", import.meta.url),
        "utf8",
      ),
    ) as { now: string; observations: FactObservationInput[] };
    const expected = JSON.parse(
      readFileSync(
        new URL(
          "./fixtures/official-cancellation.expected.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as unknown;
    const result = await verify(input.observations, input.now);

    expect({
      status: result.status,
      reason: result.reason,
      projection: result.projection,
    }).toEqual(expected);
    expect(verifiedFactProjectionSchema.parse(result.projection)).toEqual(
      result.projection,
    );
  });
});
