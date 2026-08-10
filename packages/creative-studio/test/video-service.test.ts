import { beforeEach, describe, expect, it } from "vitest";

import {
  cancelVideoJob,
  FakeAudit,
  FakeVideoProvider,
  fingerprintVideoCancellation,
  fingerprintVideoSubmission,
  FixedClock,
  InMemoryIdempotency,
  InMemoryVideoJobRepository,
  preparePromptPack,
  submitVideoJob,
  type SideEffectConfirmation,
  type SubmitVideoJobInput,
  type VideoServiceDependencies,
} from "../src/index.js";

const now = "2026-08-10T06:00:00Z";

const baseInput = (): SubmitVideoJobInput => {
  const promptPack = preparePromptPack(
    {
      provider: "fake-video",
      version: "v1",
      maxDurationMs: 5_000,
      aspectRatios: ["9:16"],
      supportsNegativePrompt: true,
      supportsAudio: false,
    },
    { durationMs: 5_000, aspectRatio: "9:16", requiresAudio: false },
    ["idol dance sequence"],
  );
  const input = {
    jobId: "job-1",
    projectId: "project-1",
    actorId: "user-1",
    permissions: ["video:submit"] as const,
    idempotencyKey: "user-1:submit-video:project-1:v1",
    promptPack,
  };
  return {
    ...input,
    confirmation: {
      actorId: input.actorId,
      action: "submit-video",
      resourceId: input.jobId,
      payloadFingerprint: fingerprintVideoSubmission(input),
      confirmedAt: "2026-08-10T05:59:00Z",
      expiresAt: "2026-08-10T06:01:00Z",
    },
  };
};

const cancellationConfirmation = (jobId: string): SideEffectConfirmation => ({
  actorId: "user-1",
  action: "cancel-video",
  resourceId: jobId,
  payloadFingerprint: fingerprintVideoCancellation(jobId),
  confirmedAt: "2026-08-10T05:59:00Z",
  expiresAt: "2026-08-10T06:01:00Z",
});

describe("video side-effect use cases", () => {
  let provider: FakeVideoProvider;
  let audit: FakeAudit;
  let jobs: InMemoryVideoJobRepository;
  let dependencies: VideoServiceDependencies;

  beforeEach(() => {
    provider = new FakeVideoProvider();
    audit = new FakeAudit();
    jobs = new InMemoryVideoJobRepository();
    dependencies = {
      provider,
      audit,
      jobs,
      idempotency: new InMemoryIdempotency(),
      clock: new FixedClock(now),
    };
  });

  it.each([
    ["missing permission", { permissions: [] }],
    [
      "expired confirmation",
      {
        confirmation: {
          ...baseInput().confirmation,
          expiresAt: "2026-08-10T05:59:59Z",
        },
      },
    ],
  ])(
    "rejects submission with %s before provider access",
    async (_label, patch) => {
      await expect(
        submitVideoJob({ ...baseInput(), ...patch }, dependencies),
      ).rejects.toMatchObject({
        code:
          _label === "missing permission"
            ? "PERMISSION_DENIED"
            : "CONFIRMATION_REQUIRED",
      });
      expect(provider.submitCalls).toHaveLength(0);
      expect(audit.records).toEqual([
        expect.objectContaining({ action: "submit-video", outcome: "denied" }),
      ]);
    },
  );

  it("submits the same confirmed payload at most once", async () => {
    const input = baseInput();
    const first = await submitVideoJob(input, dependencies);
    const duplicate = await submitVideoJob(input, dependencies);

    expect(first).toMatchObject({
      providerCalled: true,
      job: { state: "submitted" },
    });
    expect(duplicate).toMatchObject({
      providerCalled: false,
      job: { state: "submitted" },
    });
    expect(provider.submitCalls).toHaveLength(1);
    expect(audit.records).toEqual([
      expect.objectContaining({ outcome: "allowed" }),
      expect.objectContaining({ code: "IDEMPOTENT_REPLAY" }),
    ]);
  });

  it("rejects a different payload that reuses an idempotency key", async () => {
    const first = baseInput();
    await submitVideoJob(first, dependencies);
    const changed = {
      ...baseInput(),
      promptPack: { ...baseInput().promptPack, prompts: ["changed prompt"] },
    };
    const conflicting = {
      ...changed,
      confirmation: {
        ...changed.confirmation,
        payloadFingerprint: fingerprintVideoSubmission(changed),
      },
    };

    await expect(
      submitVideoJob(conflicting, dependencies),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(provider.submitCalls).toHaveLength(1);
  });

  it("releases an uncompleted idempotency claim after provider failure", async () => {
    provider.submitError = new Error("synthetic provider failure");
    await expect(submitVideoJob(baseInput(), dependencies)).rejects.toThrow(
      "synthetic provider failure",
    );
    provider.submitError = undefined;
    await expect(
      submitVideoJob(baseInput(), dependencies),
    ).resolves.toMatchObject({
      providerCalled: true,
    });
    expect(provider.submitCalls).toHaveLength(2);
    expect(audit.records[0]).toMatchObject({ outcome: "failed" });
  });

  it("requires cancel permission and confirmation before provider cancellation", async () => {
    const submitted = await submitVideoJob(baseInput(), dependencies);
    await expect(
      cancelVideoJob(
        {
          jobId: submitted.job.jobId,
          actorId: "user-1",
          permissions: [],
          confirmation: cancellationConfirmation(submitted.job.jobId),
        },
        dependencies,
      ),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(provider.cancelCalls).toHaveLength(0);
  });

  it("rejects cancellation with an expired scoped confirmation", async () => {
    const submitted = await submitVideoJob(baseInput(), dependencies);
    await expect(
      cancelVideoJob(
        {
          jobId: submitted.job.jobId,
          actorId: "user-1",
          permissions: ["video:cancel"],
          confirmation: {
            ...cancellationConfirmation(submitted.job.jobId),
            expiresAt: "2026-08-10T05:59:59Z",
          },
        },
        dependencies,
      ),
    ).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });
    expect(provider.cancelCalls).toHaveLength(0);
    expect(audit.records.at(-1)).toMatchObject({
      action: "cancel-video",
      outcome: "denied",
    });
  });

  it("cancels a provider job once and audits repeated cancellation", async () => {
    const submitted = await submitVideoJob(baseInput(), dependencies);
    const cancelInput = {
      jobId: submitted.job.jobId,
      actorId: "user-1",
      permissions: ["video:cancel"] as const,
      confirmation: cancellationConfirmation(submitted.job.jobId),
    };
    await cancelVideoJob(cancelInput, dependencies);
    const repeated = await cancelVideoJob(cancelInput, dependencies);

    expect(repeated.state).toBe("cancelled");
    expect(provider.cancelCalls).toEqual(["provider-job-1"]);
    expect(
      audit.records.filter(({ action }) => action === "cancel-video"),
    ).toHaveLength(2);
  });
});
