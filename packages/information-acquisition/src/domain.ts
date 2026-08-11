import {
  evidenceSchema,
  factSubjectRefSchema,
  utcTimestampSchema,
  type EvidenceV1,
  type FactSubjectRef,
} from "@kpop-workspace/domain-contracts";

export type JsonValue =
  boolean | number | string | null | JsonValue[] | { [key: string]: JsonValue };

export type SourceTier = "official" | "primary" | "secondary" | "rumor";

export interface Source {
  sourceId: string;
  sourceUri: string;
  title: string;
  tier: SourceTier;
}

export interface FactSubjectInput {
  subjectType: FactSubjectRef["subjectType"];
  subjectId: string;
  label?: string;
}

export interface EvidenceInput {
  sourceId: string;
  sourceUri: string;
  title: string;
  observedAt: string;
  claim: string;
}

export interface FactObservationInput {
  observationId?: string | undefined;
  idempotencyKey?: string | undefined;
  subject?: FactSubjectInput | undefined;
  predicate?: string | undefined;
  value?: JsonValue | undefined;
  source?: Source | undefined;
  observedAt?: string | undefined;
  evidence?: EvidenceInput | undefined;
}

export interface FactObservation {
  observationId: string;
  idempotencyKey: string;
  subject: FactSubjectRef;
  predicate: string;
  value: JsonValue;
  source: Source;
  observedAt: string;
  evidenceHistory: EvidenceV1[];
}

export type DomainErrorCode =
  | "OBSERVATION_ID_REQUIRED"
  | "IDEMPOTENCY_KEY_REQUIRED"
  | "SUBJECT_INVALID"
  | "PREDICATE_REQUIRED"
  | "VALUE_REQUIRED"
  | "SOURCE_REQUIRED"
  | "SOURCE_INVALID"
  | "OBSERVED_AT_REQUIRED"
  | "OBSERVED_AT_INVALID"
  | "EVIDENCE_INVALID"
  | "FUTURE_OBSERVATION"
  | "IDEMPOTENCY_PAYLOAD_CONFLICT";

export class DomainRuleError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = "DomainRuleError";
    this.code = code;
  }
}

const requiredText = (
  value: string | undefined,
  code: DomainErrorCode,
  label: string,
): string => {
  if (value === undefined || value.trim().length === 0) {
    throw new DomainRuleError(code, `${label} is required`);
  }
  return value;
};

const parseSource = (source: Source | undefined): Source => {
  if (source === undefined) {
    throw new DomainRuleError("SOURCE_REQUIRED", "source is required");
  }
  try {
    const uri = new URL(source.sourceUri);
    if (uri.protocol !== "http:" && uri.protocol !== "https:")
      throw new Error();
    requiredText(source.sourceId, "SOURCE_INVALID", "sourceId");
    requiredText(source.title, "SOURCE_INVALID", "source title");
    if (!["official", "primary", "secondary", "rumor"].includes(source.tier)) {
      throw new Error();
    }
  } catch {
    throw new DomainRuleError("SOURCE_INVALID", "source is invalid");
  }
  return { ...source };
};

export const createFactObservation = (
  input: FactObservationInput,
): FactObservation => {
  const observationId = requiredText(
    input.observationId,
    "OBSERVATION_ID_REQUIRED",
    "observationId",
  );
  const idempotencyKey = requiredText(
    input.idempotencyKey,
    "IDEMPOTENCY_KEY_REQUIRED",
    "idempotencyKey",
  );
  const predicate = requiredText(
    input.predicate,
    "PREDICATE_REQUIRED",
    "predicate",
  );
  if (input.value === undefined) {
    throw new DomainRuleError("VALUE_REQUIRED", "value is required");
  }
  let subject: FactSubjectRef;
  try {
    subject = factSubjectRefSchema.parse(input.subject);
  } catch {
    throw new DomainRuleError("SUBJECT_INVALID", "subject is invalid");
  }
  if (input.observedAt === undefined) {
    throw new DomainRuleError("OBSERVED_AT_REQUIRED", "observedAt is required");
  }
  let observedAt: string;
  try {
    observedAt = utcTimestampSchema.parse(input.observedAt);
  } catch {
    throw new DomainRuleError(
      "OBSERVED_AT_INVALID",
      "observedAt must be an ISO 8601 UTC timestamp",
    );
  }
  let evidence: EvidenceV1;
  try {
    evidence = evidenceSchema.parse(input.evidence);
  } catch {
    throw new DomainRuleError("EVIDENCE_INVALID", "evidence is invalid");
  }
  return {
    observationId,
    idempotencyKey,
    subject,
    predicate,
    value: cloneJson(input.value),
    source: parseSource(input.source),
    observedAt,
    evidenceHistory: [evidence],
  };
};

export const cloneJson = <T extends JsonValue>(value: T): T =>
  JSON.parse(JSON.stringify(value)) as T;

const normalizeJson = (value: JsonValue): JsonValue => {
  if (Array.isArray(value)) return value.map(normalizeJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, normalizeJson(child)]),
    );
  }
  return value;
};

export const jsonFingerprint = (value: JsonValue): string =>
  JSON.stringify(normalizeJson(value));

export const observationPayloadFingerprint = (
  observation: FactObservation,
): string =>
  JSON.stringify({
    subject: normalizeJson(observation.subject as unknown as JsonValue),
    predicate: observation.predicate,
    value: normalizeJson(observation.value),
    source: normalizeJson(observation.source as unknown as JsonValue),
    observedAt: observation.observedAt,
  });

export const evidenceFingerprint = (evidence: EvidenceV1): string =>
  JSON.stringify([
    evidence.sourceId,
    evidence.sourceUri,
    evidence.observedAt,
    evidence.claim,
  ]);
