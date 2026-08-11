import {
  verifiedFactProjectionSchema,
  type EvidenceV1,
  type FactSubjectRef,
  type VerifiedFactProjectionV1,
  type VerificationStatus,
} from "@kpop-workspace/domain-contracts";

import {
  evidenceFingerprint,
  jsonFingerprint,
  type FactObservation,
  type JsonValue,
} from "./domain.js";
import {
  evaluateFreshness,
  type Clock,
  type Freshness,
  type TtlPolicy,
} from "./freshness.js";

export type VerificationReason =
  | "NO_FRESH_EVIDENCE"
  | "RUMOR_ONLY"
  | "NEWER_OFFICIAL_CANCELLATION_OR_POSTPONEMENT"
  | "SAME_TIER_CONFLICT"
  | "HIGHEST_TIER_CONSENSUS";

export interface EvaluatedObservation {
  observation: FactObservation;
  freshness: Freshness;
}

export interface VerificationDecision {
  status: VerificationStatus;
  reason: VerificationReason;
  value: JsonValue;
  evidence: EvidenceV1[];
  evaluated: EvaluatedObservation[];
}

const tierRank: Readonly<Record<FactObservation["source"]["tier"], number>> = {
  official: 4,
  primary: 3,
  secondary: 2,
  rumor: 1,
};

const uniqueEvidence = (observations: FactObservation[]): EvidenceV1[] => {
  const result: EvidenceV1[] = [];
  const seen = new Set<string>();
  for (const observation of observations) {
    for (const evidence of observation.evidenceHistory) {
      const key = evidenceFingerprint(evidence);
      if (!seen.has(key)) {
        seen.add(key);
        result.push({ ...evidence });
      }
    }
  }
  return result;
};

const newest = (observations: FactObservation[]): FactObservation =>
  observations.reduce((latest, candidate) =>
    Date.parse(candidate.observedAt) > Date.parse(latest.observedAt)
      ? candidate
      : latest,
  );

export const reconcileObservations = (
  observations: FactObservation[],
  clock: Clock,
  ttlPolicy: TtlPolicy,
): VerificationDecision => {
  if (observations.length === 0) {
    throw new RangeError("At least one observation is required");
  }
  const evaluated = observations.map((observation) => ({
    observation,
    freshness: evaluateFreshness(observation, clock, ttlPolicy),
  }));
  const fresh = evaluated
    .filter(({ freshness }) => freshness.fresh)
    .map(({ observation }) => observation);
  if (fresh.length === 0) {
    const latest = newest(observations);
    return {
      status: "unverified",
      reason: "NO_FRESH_EVIDENCE",
      value: latest.value,
      evidence: uniqueEvidence(observations),
      evaluated,
    };
  }

  const officialStops = fresh.filter(
    (observation) =>
      observation.source.tier === "official" &&
      (observation.value === "cancelled" || observation.value === "postponed"),
  );
  if (officialStops.length > 0) {
    const stop = newest(officialStops);
    const saleTimes = fresh
      .filter((observation) => observation.value === "on_sale")
      .map((observation) => Date.parse(observation.observedAt));
    if (
      saleTimes.length > 0 &&
      saleTimes.every((saleTime) => Date.parse(stop.observedAt) > saleTime)
    ) {
      return {
        status: "verified",
        reason: "NEWER_OFFICIAL_CANCELLATION_OR_POSTPONEMENT",
        value: stop.value,
        evidence: uniqueEvidence([stop]),
        evaluated,
      };
    }
  }

  const highestRank = Math.max(
    ...fresh.map(({ source }) => tierRank[source.tier]),
  );
  const strongest = fresh.filter(
    ({ source }) => tierRank[source.tier] === highestRank,
  );
  const values = new Map<string, JsonValue>();
  for (const observation of strongest) {
    values.set(jsonFingerprint(observation.value), observation.value);
  }
  if (values.size > 1) {
    return {
      status: "disputed",
      reason: "SAME_TIER_CONFLICT",
      value: [...values.values()],
      evidence: uniqueEvidence(strongest),
      evaluated,
    };
  }
  const selected = newest(strongest);
  if (selected.source.tier === "rumor") {
    return {
      status: "unverified",
      reason: "RUMOR_ONLY",
      value: selected.value,
      evidence: uniqueEvidence(strongest),
      evaluated,
    };
  }
  return {
    status: "verified",
    reason: "HIGHEST_TIER_CONSENSUS",
    value: selected.value,
    evidence: uniqueEvidence(strongest),
    evaluated,
  };
};

export interface ProjectionMetadata {
  projectionId: string;
  runId: string;
  createdAt: string;
  subject: FactSubjectRef;
  predicate: string;
}

export const createProjection = (
  decision: VerificationDecision,
  metadata: ProjectionMetadata,
): VerifiedFactProjectionV1 =>
  verifiedFactProjectionSchema.parse({
    schemaVersion: "1.0",
    projectionId: metadata.projectionId,
    producer: "information-acquisition-agent",
    runId: metadata.runId,
    createdAt: metadata.createdAt,
    subject: metadata.subject,
    predicate: metadata.predicate,
    value: decision.value,
    verificationStatus: decision.status,
    evidence: decision.evidence,
  });
