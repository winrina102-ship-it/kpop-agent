import type { FactObservation } from "./domain.js";

export interface FactObservedV1 {
  schemaVersion: "1.0";
  eventId: string;
  eventName: "FactObserved";
  occurredAt: string;
  observationId: string;
  idempotencyKey: string;
  subject: FactObservation["subject"];
  predicate: string;
}

export interface FactEventSink {
  publish(event: FactObservedV1): Promise<void>;
}

export const createFactObserved = (
  observation: FactObservation,
): FactObservedV1 => ({
  schemaVersion: "1.0",
  eventId: `fact-observed:${observation.observationId}`,
  eventName: "FactObserved",
  occurredAt: observation.observedAt,
  observationId: observation.observationId,
  idempotencyKey: observation.idempotencyKey,
  subject: { ...observation.subject },
  predicate: observation.predicate,
});

export const discardFactEvents: FactEventSink = {
  publish: () => Promise.resolve(),
};
