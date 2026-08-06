import {
  cloneJson,
  DomainRuleError,
  evidenceFingerprint,
  observationPayloadFingerprint,
  type FactObservation,
} from "./domain.js";

export interface SaveObservationResult {
  observation: FactObservation;
  created: boolean;
}

export interface ObservationRepository {
  saveIdempotently(
    observation: FactObservation,
  ): Promise<SaveObservationResult>;
  listByFact(
    subjectType: FactObservation["subject"]["subjectType"],
    subjectId: string,
    predicate: string,
  ): Promise<FactObservation[]>;
}

const cloneObservation = (observation: FactObservation): FactObservation => ({
  ...observation,
  subject: { ...observation.subject },
  source: { ...observation.source },
  value: cloneJson(observation.value),
  evidenceHistory: observation.evidenceHistory.map((evidence) => ({
    ...evidence,
  })),
});

export class InMemoryObservationRepository implements ObservationRepository {
  private readonly byKey = new Map<string, FactObservation>();

  saveIdempotently(
    observation: FactObservation,
  ): Promise<SaveObservationResult> {
    const existing = this.byKey.get(observation.idempotencyKey);
    if (existing === undefined) {
      const saved = cloneObservation(observation);
      this.byKey.set(saved.idempotencyKey, saved);
      return Promise.resolve({
        observation: cloneObservation(saved),
        created: true,
      });
    }
    if (
      observationPayloadFingerprint(existing) !==
      observationPayloadFingerprint(observation)
    ) {
      return Promise.reject(
        new DomainRuleError(
          "IDEMPOTENCY_PAYLOAD_CONFLICT",
          "idempotency key was already used with a different observation payload",
        ),
      );
    }
    const knownEvidence = new Set(
      existing.evidenceHistory.map(evidenceFingerprint),
    );
    for (const evidence of observation.evidenceHistory) {
      if (!knownEvidence.has(evidenceFingerprint(evidence))) {
        existing.evidenceHistory.push({ ...evidence });
      }
    }
    return Promise.resolve({
      observation: cloneObservation(existing),
      created: false,
    });
  }

  listByFact(
    subjectType: FactObservation["subject"]["subjectType"],
    subjectId: string,
    predicate: string,
  ): Promise<FactObservation[]> {
    return Promise.resolve(
      [...this.byKey.values()]
        .filter(
          (observation) =>
            observation.subject.subjectType === subjectType &&
            observation.subject.subjectId === subjectId &&
            observation.predicate === predicate,
        )
        .map(cloneObservation),
    );
  }
}
