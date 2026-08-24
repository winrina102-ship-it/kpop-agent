import { describe, expect, it } from "vitest";

import {
  approveLocalization,
  createStoryboard,
  FakeAudit,
  FakeVideoProvider,
  fingerprintVideoSubmission,
  FixedClock,
  InMemoryIdempotency,
  InMemoryVideoJobRepository,
  preparePromptPack,
  submitVideoJob,
} from "../../../packages/creative-studio/src/index.js";

describe("codex/creative-studio-domain E2E", () => {
  it("turns an approved storyboard into one confirmed idempotent provider submission", async () => {
    const storyboard = createStoryboard({
      storyboardId: "storyboard-1",
      brief: {
        projectId: "project-1",
        requestedDurationMs: 5_000,
        aspectRatio: "9:16",
        allowedAssetIds: ["trip-guide-1"],
      },
      declaredTotalDurationMs: 5_000,
      shots: [
        {
          sequence: 1,
          durationMs: 5_000,
          visual: "Concert trip recap",
          assetIds: ["trip-guide-1"],
        },
      ],
    });
    const localization = approveLocalization({
      sourceCopy: "aespa in Seoul",
      localizedCopy: {
        zh: "aespa 在首尔",
        ko: "aespa 서울 공연",
        en: "aespa in Seoul",
      },
      termLocks: [
        {
          key: "artist",
          spellings: { zh: "aespa", ko: "aespa", en: "aespa" },
        },
      ],
    });
    const promptPack = preparePromptPack(
      {
        provider: "fake-video",
        version: "v1",
        maxDurationMs: 5_000,
        aspectRatios: ["9:16"],
        supportsNegativePrompt: true,
        supportsAudio: false,
      },
      {
        durationMs: storyboard.totalDurationMs,
        aspectRatio: "9:16",
        requiresAudio: false,
      },
      [localization.localizedCopy.en],
    );
    const provider = new FakeVideoProvider();
    const dependencies = {
      provider,
      audit: new FakeAudit(),
      jobs: new InMemoryVideoJobRepository(),
      idempotency: new InMemoryIdempotency(),
      clock: new FixedClock("2026-08-10T06:00:00Z"),
    };
    const submission = {
      jobId: "video-job-1",
      projectId: storyboard.projectId,
      actorId: "user-1",
      permissions: ["video:submit"] as const,
      idempotencyKey: "submit-video-1",
      promptPack,
    };
    const input = {
      ...submission,
      confirmation: {
        actorId: submission.actorId,
        action: "submit-video" as const,
        resourceId: submission.jobId,
        payloadFingerprint: fingerprintVideoSubmission(submission),
        confirmedAt: "2026-08-10T05:59:00Z",
        expiresAt: "2026-08-10T06:01:00Z",
      },
    };

    const first = await submitVideoJob(input, dependencies);
    const replay = await submitVideoJob(input, dependencies);

    expect(first).toMatchObject({
      providerCalled: true,
      job: { state: "submitted" },
    });
    expect(replay.providerCalled).toBe(false);
    expect(provider.submitCalls).toHaveLength(1);
  });
});
