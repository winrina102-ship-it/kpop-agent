import {
  createFactObservation,
  type FactObservationInput,
  type FactSubjectInput,
} from "./domain.js";
import {
  createFactObserved,
  discardFactEvents,
  type FactEventSink,
} from "./events.js";
import type { Clock, TtlPolicy } from "./freshness.js";
import type {
  ObservationRepository,
  SaveObservationResult,
} from "./repository.js";
import {
  createProjection,
  reconcileObservations,
  type VerificationDecision,
} from "./verification.js";
import {
  factSubjectRefSchema,
  type VerifiedFactProjectionV1,
} from "@kpop-workspace/domain-contracts";

export class RecordObservation {
  constructor(
    private readonly repository: ObservationRepository,
    private readonly eventSink: FactEventSink = discardFactEvents,
  ) {}

  async execute(input: FactObservationInput): Promise<SaveObservationResult> {
    const result = await this.repository.saveIdempotently(
      createFactObservation(input),
    );
    if (result.created) {
      await this.eventSink.publish(createFactObserved(result.observation));
    }
    return result;
  }
}

export interface VerifyFactInput {
  subject: FactSubjectInput;
  predicate: string;
  projectionId: string;
  runId: string;
}

export interface VerifyFactResult extends VerificationDecision {
  projection: VerifiedFactProjectionV1;
}

export class VerifyFact {
  constructor(
    private readonly repository: ObservationRepository,
    private readonly clock: Clock,
    private readonly ttlPolicy: TtlPolicy,
  ) {}

  async execute(input: VerifyFactInput): Promise<VerifyFactResult> {
    const subject = factSubjectRefSchema.parse(input.subject);
    const observations = await this.repository.listByFact(
      subject.subjectType,
      subject.subjectId,
      input.predicate,
    );
    const decision = reconcileObservations(
      observations,
      this.clock,
      this.ttlPolicy,
    );
    return {
      ...decision,
      projection: createProjection(decision, {
        projectionId: input.projectionId,
        runId: input.runId,
        createdAt: this.clock.now(),
        subject,
        predicate: input.predicate,
      }),
    };
  }
}
