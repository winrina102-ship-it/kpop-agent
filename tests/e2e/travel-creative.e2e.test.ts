import { describe, expect, it } from "vitest";

import {
  FakeAuditPort as IdentityAudit,
  FakeClock as IdentityClock,
  FakeConsentRepository,
  FakeIdempotencyStore,
  FakeIdGenerator,
  FakeProfileRepository,
  IdentityFanProfileService,
} from "../../packages/identity-fan-profile/src/index.js";
import {
  FixedClock as AcquisitionClock,
  InMemoryObservationRepository,
  PredicateTtlPolicy,
  RecordObservation,
  VerifyFact,
} from "../../packages/information-acquisition/src/index.js";
import {
  ArtistCatalog,
  ConcertDiscoveryService,
  InMemoryConcertRepository,
} from "../../packages/fan-discovery/src/index.js";
import {
  FixedFxRateFake,
  FixedOptionSearchFake,
  HalfUpRoundingFake,
  TripPlanningService,
  type ConcertPlanningProjection,
  type OptionCategory,
  type TripOptionCandidate,
} from "../../packages/trip-planning/src/index.js";
import {
  AgentWorkspaceService,
  ExecutionBudget,
  FakeArtifactStore,
  FakeAuditPort as WorkspaceAudit,
  FakeMemoryPort,
  FakeRuntimePort,
  FakeSubagentPort,
} from "../../packages/agent-workspace/src/index.js";
import {
  approveLocalization,
  createStoryboard,
  FakeAudit as CreativeAudit,
  FakeVideoProvider,
  fingerprintVideoSubmission,
  FixedClock as CreativeClock,
  InMemoryIdempotency,
  InMemoryVideoJobRepository,
  preparePromptPack,
  submitVideoJob,
} from "../../packages/creative-studio/src/index.js";
import type {
  ArtifactEnvelopeV1,
  HandoffEnvelopeV1,
} from "../../packages/domain-contracts/src/index.js";

const now = "2026-08-10T06:00:00Z";

const option = (
  category: OptionCategory,
  id: string,
  minorAmount: number,
): TripOptionCandidate => ({
  id,
  title: id,
  category,
  price: { currency: "JPY", minorAmount },
  collectedAt: now,
  validUntil: "2026-12-31T00:00:00Z",
  conditions: ["fixture-only"],
  informationUrl: `https://example.test/${id}`,
});

describe("Travel to Creative end-to-end", () => {
  it("turns consented preferences and verified facts into a complete trip plan", async () => {
    const identity = new IdentityFanProfileService({
      profiles: new FakeProfileRepository(),
      consents: new FakeConsentRepository(),
      audit: new IdentityAudit(),
      idempotency: new FakeIdempotencyStore(),
      clock: new IdentityClock(now),
      ids: new FakeIdGenerator(["profile-1", "consent-1", "projection-1"]),
    });
    const profile = identity.createProfile({
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      idempotencyKey: "create-profile-1",
      fields: { favoriteArtists: ["aespa"] },
    });
    const consent = identity.grantConsent({
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      profileId: profile.profileId,
      idempotencyKey: "grant-discovery-1",
      targetContext: "fan-discovery",
      purpose: "Personalized concert discovery",
      fields: ["favoriteArtists"],
    });
    const projection = identity.projectProfile({
      actorUserId: "user-1",
      profileId: profile.profileId,
      consentId: consent.consentId,
      targetContext: "fan-discovery",
      purpose: "Personalized concert discovery",
      requestedFields: ["favoriteArtists"],
      runId: "identity-run-1",
    });

    const observations = new InMemoryObservationRepository();
    await new RecordObservation(observations).execute({
      observationId: "observation-1",
      idempotencyKey: "aespa-tokyo-on-sale",
      subject: {
        subjectType: "concert",
        subjectId: "aespa-tokyo-2026",
        label: "aespa Tokyo concert",
      },
      predicate: "concert.lifecycle",
      value: {
        artistName: "aespa",
        venue: "Tokyo Dome",
        city: "Tokyo",
        startsAt: "2026-11-08T10:00:00Z",
        timeZone: "Asia/Tokyo",
        status: "on_sale",
        observedAt: now,
      },
      source: {
        sourceId: "official-promoter",
        sourceUri: "https://example.test/official",
        title: "Official promoter",
        tier: "official",
      },
      observedAt: now,
      evidence: {
        sourceId: "official-promoter",
        sourceUri: "https://example.test/official",
        title: "Official announcement",
        observedAt: now,
        claim: "aespa Tokyo show is on sale",
      },
    });
    const verified = await new VerifyFact(
      observations,
      new AcquisitionClock(now),
      new PredicateTtlPolicy({ "concert.lifecycle": 86_400_000 }),
    ).execute({
      subject: {
        subjectType: "concert",
        subjectId: "aespa-tokyo-2026",
        label: "aespa Tokyo concert",
      },
      predicate: "concert.lifecycle",
      projectionId: "verified-concert-1",
      runId: "acquisition-run-1",
    });

    const catalog = new ArtistCatalog();
    catalog.registerPerformer({
      id: "group-aespa",
      kind: "group",
      canonicalName: "aespa",
    });
    const discovery = new ConcertDiscoveryService(
      catalog,
      new InMemoryConcertRepository(),
    );
    await discovery.refresh([verified.projection]);
    const [concert] = await discovery.discover({
      profile: projection,
      limit: 5,
    });
    expect(concert).toMatchObject({
      performerName: "aespa",
      status: "on_sale",
      verificationStatus: "verified",
      plannable: true,
    });
    expect(concert?.reasons[0]?.code).toBe("favorite-artist");

    const planningConcert: ConcertPlanningProjection = {
      concertId: concert!.concertId,
      venue: concert!.venue,
      city: concert!.city,
      startsAt: concert!.startsAt,
      timeZone: concert!.timeZone,
      status: concert!.status,
      verificationStatus: concert!.verificationStatus,
      plannable: concert!.plannable,
    };
    const trip = await new TripPlanningService({
      stay: new FixedOptionSearchFake([
        option("stay", "stay-a", 10_000),
        option("stay", "stay-b", 12_000),
      ]),
      transit: new FixedOptionSearchFake([
        option("transit", "transit-a", 5_000),
        option("transit", "transit-b", 6_000),
      ]),
      food: new FixedOptionSearchFake([
        option("food", "food-a", 2_000),
        option("food", "food-b", 3_000),
      ]),
      fx: new FixedFxRateFake([]),
      rounding: new HalfUpRoundingFake(),
    }).generate({
      concert: planningConcert,
      origin: "Shanghai",
      budget: { currency: "JPY", minorAmount: 100_000 },
      requestedAt: now,
    });

    expect(trip.status).toBe("complete");
    expect(trip.options.stay).toHaveLength(2);
    expect(trip.options.transit).toHaveLength(2);
    expect(trip.options.food).toHaveLength(2);
  });

  it("hands off only consented artifacts and submits a video at most once", async () => {
    const evidence = {
      sourceId: "official-source",
      sourceUri: "https://example.test/source",
      title: "Official source",
      observedAt: now,
      claim: "Trip guide facts",
    };
    const artifact: ArtifactEnvelopeV1 = {
      schemaVersion: "1.0",
      id: "trip-guide-1",
      artifactType: "trip-guide",
      producer: "travel-agent",
      runId: "travel-run-1",
      createdAt: now,
      language: "en",
      evidence: [evidence],
      payload: {
        origin: "Shanghai",
        destination: "Seoul",
        startsOn: "2026-09-01",
        endsOn: "2026-09-03",
        timezone: "Asia/Seoul",
        budget: { currency: "CNY", minorAmount: 500_000 },
        summary: "Concert trip",
      },
    };
    const handoff: HandoffEnvelopeV1 = {
      schemaVersion: "1.0",
      id: "handoff-1",
      producer: "travel-agent",
      runId: "travel-run-1",
      createdAt: now,
      evidence: [evidence],
      sourceContext: "travel",
      targetContext: "creative",
      artifactIds: [artifact.id],
      purpose: "Create a trip recap",
      consent: {
        consentId: "handoff-consent-1",
        grantedBy: "user-1",
        grantedAt: now,
        sourceContext: "travel",
        targetContext: "creative",
        artifactIds: [artifact.id],
        purpose: "Create a trip recap",
      },
    };
    const runtime = new FakeRuntimePort();
    const memory = new FakeMemoryPort();
    const workspace = new AgentWorkspaceService({
      runtime,
      artifacts: new FakeArtifactStore([artifact]),
      audit: new WorkspaceAudit(),
      subagents: new FakeSubagentPort(),
      memory,
    });
    workspace.startSession({
      id: "creative-session",
      userId: "user-1",
      agent: "creative-agent",
    });
    workspace.requestHandoff(handoff);
    await expect(
      workspace.confirmHandoff({
        handoffId: handoff.id,
        userId: "user-2",
        targetSessionId: "creative-session",
        targetRunId: "forbidden-run",
        budget: ExecutionBudget.create({
          maxRounds: 2,
          timeoutMs: 5_000,
          maxCostMinor: 100,
        }),
      }),
    ).rejects.toMatchObject({ code: "HANDOFF_CONFIRMATION_FORBIDDEN" });
    await workspace.confirmHandoff({
      handoffId: handoff.id,
      userId: "user-1",
      targetSessionId: "creative-session",
      targetRunId: "creative-run-1",
      budget: ExecutionBudget.create({
        maxRounds: 2,
        timeoutMs: 5_000,
        maxCostMinor: 100,
      }),
    });
    expect(runtime.inputs[0]?.artifacts.map(({ id }) => id)).toEqual([
      "trip-guide-1",
    ]);
    expect(memory.writes).toEqual([]);

    const storyboard = createStoryboard({
      storyboardId: "storyboard-1",
      brief: {
        projectId: "creative-project-1",
        requestedDurationMs: 5_000,
        aspectRatio: "9:16",
        allowedAssetIds: [artifact.id],
      },
      declaredTotalDurationMs: 5_000,
      shots: [
        {
          sequence: 1,
          durationMs: 5_000,
          visual: "Concert trip recap",
          assetIds: [artifact.id],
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
      audit: new CreativeAudit(),
      jobs: new InMemoryVideoJobRepository(),
      idempotency: new InMemoryIdempotency(),
      clock: new CreativeClock(now),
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
        actorId: "user-1",
        action: "submit-video" as const,
        resourceId: submission.jobId,
        payloadFingerprint: fingerprintVideoSubmission(submission),
        confirmedAt: "2026-08-10T05:59:00Z",
        expiresAt: "2026-08-10T06:01:00Z",
      },
    };
    const first = await submitVideoJob(input, dependencies);
    const replay = await submitVideoJob(input, dependencies);

    expect(first.providerCalled).toBe(true);
    expect(replay.providerCalled).toBe(false);
    expect(provider.submitCalls).toHaveLength(1);
  });
});
