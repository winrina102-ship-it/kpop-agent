import type { ArtifactEnvelopeV1 } from "@kpop-workspace/domain-contracts";

import type { PromptPack } from "./prompt-pack.js";
import type { VideoJobSnapshot } from "./video-job.js";

export type CreativePermission = "video:submit" | "video:cancel";
export type ConfirmationAction = "submit-video" | "cancel-video";

export interface SideEffectConfirmation {
  actorId: string;
  action: ConfirmationAction;
  resourceId: string;
  payloadFingerprint: string;
  confirmedAt: string;
  expiresAt: string;
}

export interface SubmitProviderRequest {
  jobId: string;
  projectId: string;
  promptPack: PromptPack;
  idempotencyKey: string;
}

export interface VideoProviderPort {
  submit(request: SubmitProviderRequest): Promise<{ providerJobId: string }>;
  cancel(providerJobId: string): Promise<void>;
}

export type AuditOutcome = "allowed" | "denied" | "failed";

export interface AuditRecord {
  action: ConfirmationAction;
  actorId: string;
  resourceId: string;
  outcome: AuditOutcome;
  occurredAt: string;
  code?: string;
}

export interface AuditPort {
  record(record: AuditRecord): Promise<void>;
}

export interface ClockPort {
  now(): string;
}

export interface VideoJobRepositoryPort {
  get(jobId: string): Promise<VideoJobSnapshot | undefined>;
  save(job: VideoJobSnapshot): Promise<void>;
}

export type IdempotencyClaim =
  | { kind: "claimed" }
  | { kind: "existing"; jobId: string }
  | { kind: "conflict" };

export interface IdempotencyPort {
  claim(key: string, fingerprint: string): Promise<IdempotencyClaim>;
  complete(key: string, jobId: string): Promise<void>;
  release(key: string, fingerprint: string): Promise<void>;
}

export interface ArtifactReaderPort {
  getAuthorizedArtifact(
    artifactId: string,
  ): Promise<ArtifactEnvelopeV1 | undefined>;
}
