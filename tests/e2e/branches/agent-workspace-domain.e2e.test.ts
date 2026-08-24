import { describe, expect, it } from "vitest";

import type {
  ArtifactEnvelopeV1,
  HandoffEnvelopeV1,
} from "../../../packages/domain-contracts/src/index.js";
import {
  AgentWorkspaceService,
  ExecutionBudget,
  FakeArtifactStore,
  FakeAuditPort,
  FakeMemoryPort,
  FakeRuntimePort,
  FakeSubagentPort,
} from "../../../packages/agent-workspace/src/index.js";

describe("codex/agent-workspace-domain E2E", () => {
  it("confirms a consented handoff once and passes only referenced artifacts to the target runtime", async () => {
    const now = "2026-08-10T06:00:00Z";
    const evidence = {
      sourceId: "source-1",
      sourceUri: "https://example.test/source",
      title: "Source",
      observedAt: now,
      claim: "Trip facts",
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
      purpose: "Create recap",
      consent: {
        consentId: "consent-1",
        grantedBy: "user-1",
        grantedAt: now,
        sourceContext: "travel",
        targetContext: "creative",
        artifactIds: [artifact.id],
        purpose: "Create recap",
      },
    };
    const runtime = new FakeRuntimePort();
    const memory = new FakeMemoryPort();
    const service = new AgentWorkspaceService({
      runtime,
      artifacts: new FakeArtifactStore([artifact]),
      audit: new FakeAuditPort(),
      subagents: new FakeSubagentPort(),
      memory,
    });
    service.startSession({
      id: "creative-session",
      userId: "user-1",
      agent: "creative-agent",
    });
    service.requestHandoff(handoff);
    const input = {
      handoffId: handoff.id,
      userId: "user-1",
      targetSessionId: "creative-session",
      targetRunId: "creative-run-1",
      budget: ExecutionBudget.create({
        maxRounds: 2,
        timeoutMs: 5_000,
        maxCostMinor: 100,
      }),
    };

    expect(await service.confirmHandoff(input)).toEqual({
      created: true,
      targetRunId: "creative-run-1",
    });
    expect(await service.confirmHandoff(input)).toEqual({
      created: false,
      targetRunId: "creative-run-1",
    });
    expect(runtime.started).toEqual(["creative-run-1"]);
    expect(runtime.inputs[0]?.artifacts.map(({ id }) => id)).toEqual([
      "trip-guide-1",
    ]);
    expect(memory.writes).toEqual([]);
  });
});
