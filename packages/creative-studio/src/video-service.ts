import { CreativeStudioError } from "./errors.js";
import type { PromptPack } from "./prompt-pack.js";
import type {
  AuditPort,
  ClockPort,
  CreativePermission,
  IdempotencyPort,
  SideEffectConfirmation,
  VideoJobRepositoryPort,
  VideoProviderPort,
} from "./ports.js";
import { VideoJob, type VideoJobSnapshot } from "./video-job.js";

export interface VideoServiceDependencies {
  provider: VideoProviderPort;
  audit: AuditPort;
  clock: ClockPort;
  jobs: VideoJobRepositoryPort;
  idempotency: IdempotencyPort;
}

export interface SubmitVideoJobInput {
  jobId: string;
  projectId: string;
  actorId: string;
  permissions: readonly CreativePermission[];
  confirmation: SideEffectConfirmation;
  idempotencyKey: string;
  promptPack: PromptPack;
}

export interface SubmitVideoJobResult {
  job: VideoJobSnapshot;
  providerCalled: boolean;
}

export interface CancelVideoJobInput {
  jobId: string;
  actorId: string;
  permissions: readonly CreativePermission[];
  confirmation: SideEffectConfirmation;
}

const canonicalPromptPack = (promptPack: PromptPack): object => ({
  provider: promptPack.provider,
  providerVersion: promptPack.providerVersion,
  parameters: {
    durationMs: promptPack.parameters.durationMs,
    aspectRatio: promptPack.parameters.aspectRatio,
    negativePrompt: promptPack.parameters.negativePrompt ?? null,
    requiresAudio: promptPack.parameters.requiresAudio,
  },
  prompts: [...promptPack.prompts],
  unsupportedCapabilities: [...promptPack.unsupportedCapabilities],
});

export const fingerprintVideoSubmission = (
  input: Pick<SubmitVideoJobInput, "jobId" | "projectId" | "promptPack">,
): string =>
  JSON.stringify({
    jobId: input.jobId,
    projectId: input.projectId,
    promptPack: canonicalPromptPack(input.promptPack),
  });

export const fingerprintVideoCancellation = (jobId: string): string =>
  JSON.stringify({ jobId, operation: "cancel-video" });

const requirePermission = (
  permissions: readonly CreativePermission[],
  permission: CreativePermission,
): void => {
  if (!permissions.includes(permission)) {
    throw new CreativeStudioError(
      "PERMISSION_DENIED",
      `Permission ${permission} is required`,
    );
  }
};

const requireConfirmation = (
  confirmation: SideEffectConfirmation,
  expected: {
    actorId: string;
    action: SideEffectConfirmation["action"];
    resourceId: string;
    payloadFingerprint: string;
  },
  now: string,
): void => {
  const confirmedAt = Date.parse(confirmation.confirmedAt);
  const expiresAt = Date.parse(confirmation.expiresAt);
  const currentTime = Date.parse(now);
  if (
    confirmation.actorId !== expected.actorId ||
    confirmation.action !== expected.action ||
    confirmation.resourceId !== expected.resourceId ||
    confirmation.payloadFingerprint !== expected.payloadFingerprint ||
    !Number.isFinite(confirmedAt) ||
    !Number.isFinite(expiresAt) ||
    !Number.isFinite(currentTime) ||
    confirmedAt > currentTime ||
    expiresAt < currentTime
  ) {
    throw new CreativeStudioError(
      "CONFIRMATION_REQUIRED",
      "An active confirmation scoped to this side effect is required",
    );
  }
};

const auditRejection = async (
  dependencies: VideoServiceDependencies,
  input: { actorId: string; jobId: string },
  action: SideEffectConfirmation["action"],
  error: unknown,
): Promise<never> => {
  await dependencies.audit.record({
    action,
    actorId: input.actorId,
    resourceId: input.jobId,
    outcome: error instanceof CreativeStudioError ? "denied" : "failed",
    occurredAt: dependencies.clock.now(),
    code:
      error instanceof Error
        ? error.name === "CreativeStudioError"
          ? (error as CreativeStudioError).code
          : "PROVIDER_FAILURE"
        : "UNKNOWN_FAILURE",
  });
  throw error;
};

export const submitVideoJob = async (
  input: SubmitVideoJobInput,
  dependencies: VideoServiceDependencies,
): Promise<SubmitVideoJobResult> => {
  const fingerprint = fingerprintVideoSubmission(input);
  try {
    requirePermission(input.permissions, "video:submit");
    requireConfirmation(
      input.confirmation,
      {
        actorId: input.actorId,
        action: "submit-video",
        resourceId: input.jobId,
        payloadFingerprint: fingerprint,
      },
      dependencies.clock.now(),
    );

    const claim = await dependencies.idempotency.claim(
      input.idempotencyKey,
      fingerprint,
    );
    if (claim.kind === "conflict") {
      throw new CreativeStudioError(
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key was already used with a different payload",
      );
    }
    if (claim.kind === "existing") {
      const existing = await dependencies.jobs.get(claim.jobId);
      if (existing === undefined) {
        throw new CreativeStudioError(
          "VIDEO_JOB_NOT_FOUND",
          "Idempotency record points to a missing video job",
        );
      }
      await dependencies.audit.record({
        action: "submit-video",
        actorId: input.actorId,
        resourceId: input.jobId,
        outcome: "allowed",
        occurredAt: dependencies.clock.now(),
        code: "IDEMPOTENT_REPLAY",
      });
      return { job: existing, providerCalled: false };
    }

    const job = VideoJob.request(input.jobId, input.projectId);
    await dependencies.jobs.save(job.snapshot);
    try {
      const result = await dependencies.provider.submit({
        jobId: input.jobId,
        projectId: input.projectId,
        promptPack: input.promptPack,
        idempotencyKey: input.idempotencyKey,
      });
      job.submit(result.providerJobId);
      await dependencies.jobs.save(job.snapshot);
      await dependencies.idempotency.complete(
        input.idempotencyKey,
        input.jobId,
      );
      await dependencies.audit.record({
        action: "submit-video",
        actorId: input.actorId,
        resourceId: input.jobId,
        outcome: "allowed",
        occurredAt: dependencies.clock.now(),
      });
      return { job: job.snapshot, providerCalled: true };
    } catch (error) {
      await dependencies.idempotency.release(input.idempotencyKey, fingerprint);
      throw error;
    }
  } catch (error) {
    return auditRejection(dependencies, input, "submit-video", error);
  }
};

export const cancelVideoJob = async (
  input: CancelVideoJobInput,
  dependencies: VideoServiceDependencies,
): Promise<VideoJobSnapshot> => {
  try {
    requirePermission(input.permissions, "video:cancel");
    requireConfirmation(
      input.confirmation,
      {
        actorId: input.actorId,
        action: "cancel-video",
        resourceId: input.jobId,
        payloadFingerprint: fingerprintVideoCancellation(input.jobId),
      },
      dependencies.clock.now(),
    );
    const snapshot = await dependencies.jobs.get(input.jobId);
    if (snapshot === undefined) {
      throw new CreativeStudioError(
        "VIDEO_JOB_NOT_FOUND",
        `Video job ${input.jobId} was not found`,
      );
    }
    const job = VideoJob.restore(snapshot);
    if (
      snapshot.state !== "cancelled" &&
      snapshot.providerJobId !== undefined
    ) {
      await dependencies.provider.cancel(snapshot.providerJobId);
    }
    job.cancel();
    await dependencies.jobs.save(job.snapshot);
    await dependencies.audit.record({
      action: "cancel-video",
      actorId: input.actorId,
      resourceId: input.jobId,
      outcome: "allowed",
      occurredAt: dependencies.clock.now(),
    });
    return job.snapshot;
  } catch (error) {
    return auditRejection(dependencies, input, "cancel-video", error);
  }
};
