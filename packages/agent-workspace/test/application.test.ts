import type {
  ArtifactEnvelopeV1,
  HandoffEnvelopeV1,
} from "@kpop-workspace/domain-contracts";
import { describe, expect, it } from "vitest";

import {
  AgentWorkspaceService,
  ExecutionBudget,
  FakeArtifactStore,
  FakeAuditPort,
  FakeMemoryPort,
  FakeRuntimePort,
  FakeSubagentPort,
  WorkspaceError,
} from "../src/index.js";

const now = "2026-08-06T10:00:00Z";
const evidence = {
  sourceId: "source-1",
  sourceUri: "https://example.com/source",
  title: "Source",
  observedAt: now,
  claim: "Trip facts",
};
const artifact: ArtifactEnvelopeV1 = {
  schemaVersion: "1.0",
  id: "trip-guide-1",
  artifactType: "trip-guide",
  producer: "travel-agent",
  runId: "source-run",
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
const handoffEnvelope = (): HandoffEnvelopeV1 => ({
  schemaVersion: "1.0",
  id: "handoff-1",
  producer: "travel-agent",
  runId: "source-run",
  createdAt: now,
  evidence: [evidence],
  sourceContext: "travel",
  targetContext: "creative",
  artifactIds: ["trip-guide-1"],
  purpose: "Create a trip recap",
  consent: {
    consentId: "consent-1",
    grantedBy: "user-1",
    grantedAt: now,
    sourceContext: "travel",
    targetContext: "creative",
    artifactIds: ["trip-guide-1"],
    purpose: "Create a trip recap",
  },
});
const createService = () => {
  const runtime = new FakeRuntimePort();
  const artifacts = new FakeArtifactStore([artifact]);
  const audit = new FakeAuditPort();
  const subagents = new FakeSubagentPort();
  const memory = new FakeMemoryPort();
  return {
    runtime,
    artifacts,
    audit,
    subagents,
    memory,
    service: new AgentWorkspaceService({
      runtime,
      artifacts,
      audit,
      subagents,
      memory,
    }),
  };
};
const budget = ExecutionBudget.create({
  maxRounds: 4,
  timeoutMs: 5_000,
  maxCostMinor: 250,
});

describe("AgentWorkspaceService", () => {
  it("starts independent top-level sessions and runs", async () => {
    const { service, runtime } = createService();
    service.startSession({
      id: "travel-session",
      userId: "user-1",
      agent: "travel-agent",
    });
    service.startSession({
      id: "creative-session",
      userId: "user-1",
      agent: "creative-agent",
    });

    await service.startRun({
      id: "travel-run",
      sessionId: "travel-session",
      userId: "user-1",
      budget,
    });

    expect(runtime.started).toEqual(["travel-run"]);
    expect(service.getSession("user-1", "creative-agent").status).toBe(
      "active",
    );
    expect(() => service.getSession("user-2", "travel-agent")).toThrowError(
      expect.objectContaining({ code: "SESSION_NOT_FOUND" }),
    );
  });

  it("closes sessions independently and rejects closed-session runs", async () => {
    const { service } = createService();
    service.startSession({
      id: "travel-session",
      userId: "user-1",
      agent: "travel-agent",
    });
    service.startSession({
      id: "creative-session",
      userId: "user-1",
      agent: "creative-agent",
    });
    service.closeSession("travel-session", "user-1");

    expect(service.getSession("user-1", "creative-agent").status).toBe(
      "active",
    );
    await expect(
      service.startRun({
        id: "closed-run",
        sessionId: "travel-session",
        userId: "user-1",
        budget,
      }),
    ).rejects.toMatchObject({ code: "SESSION_CLOSED" });
    expect(() => service.closeSession("missing", "user-1")).toThrowError(
      expect.objectContaining({ code: "SESSION_NOT_FOUND" }),
    );
  });

  it("publishes success or failure only through the top-level owner", async () => {
    const { service } = createService();
    service.startSession({
      id: "travel-session",
      userId: "user-1",
      agent: "travel-agent",
    });
    for (const id of ["success-run", "failed-run"]) {
      await service.startRun({
        id,
        sessionId: "travel-session",
        userId: "user-1",
        budget,
      });
    }

    expect(service.publishFinal("success-run", "travel-agent").state).toBe(
      "completed",
    );
    expect(
      service.publishFinal("failed-run", "travel-agent", "provider failed"),
    ).toMatchObject({ state: "failed", failure: "provider failed" });
    expect(() => service.getRun("missing")).toThrowError(
      expect.objectContaining({ code: "RUN_NOT_FOUND" }),
    );
  });

  it("does not start a target run before handoff confirmation", async () => {
    const { service, runtime } = createService();
    service.startSession({
      id: "creative-session",
      userId: "user-1",
      agent: "creative-agent",
    });

    service.requestHandoff(handoffEnvelope());
    expect(runtime.started).toEqual([]);

    const first = await service.confirmHandoff({
      handoffId: "handoff-1",
      userId: "user-1",
      targetSessionId: "creative-session",
      targetRunId: "creative-run",
      budget,
    });
    const repeated = await service.confirmHandoff({
      handoffId: "handoff-1",
      userId: "user-1",
      targetSessionId: "creative-session",
      targetRunId: "ignored-run",
      budget,
    });

    expect(first).toEqual({ created: true, targetRunId: "creative-run" });
    expect(repeated).toEqual({ created: false, targetRunId: "creative-run" });
    expect(runtime.started).toEqual(["creative-run"]);
    expect(runtime.inputs[0]?.artifacts.map(({ id }) => id)).toEqual([
      "trip-guide-1",
    ]);
    expect(runtime.inputs[0]).not.toHaveProperty("sourceSession");
  });

  it("rejects an unvalidated or revoked handoff contract", async () => {
    const { service } = createService();
    const revoked = handoffEnvelope();
    revoked.consent.revokedAt = now;

    expect(() => service.requestHandoff(revoked)).toThrowError(
      expect.objectContaining({ code: "INVALID_HANDOFF" }),
    );
  });

  it("rejects invalid handoff endpoints and mismatched target sessions", async () => {
    const { service } = createService();
    const invalidTarget = handoffEnvelope();
    invalidTarget.targetContext = "identity";
    invalidTarget.consent.targetContext = "identity";
    expect(() => service.requestHandoff(invalidTarget)).toThrowError(
      expect.objectContaining({ code: "INVALID_HANDOFF" }),
    );

    const invalidSource = handoffEnvelope();
    invalidSource.id = "handoff-source";
    invalidSource.producer = "workspace-agent";
    expect(() => service.requestHandoff(invalidSource)).toThrowError(
      expect.objectContaining({ code: "INVALID_HANDOFF" }),
    );

    await expect(
      service.confirmHandoff({
        handoffId: "missing",
        userId: "user-1",
        targetSessionId: "missing",
        targetRunId: "run",
        budget,
      }),
    ).rejects.toMatchObject({ code: "HANDOFF_NOT_FOUND" });

    service.requestHandoff(handoffEnvelope());
    service.requestHandoff(handoffEnvelope());
    service.startSession({
      id: "travel-session",
      userId: "user-1",
      agent: "travel-agent",
    });
    await expect(
      service.confirmHandoff({
        handoffId: "handoff-1",
        userId: "user-1",
        targetSessionId: "travel-session",
        targetRunId: "run",
        budget,
      }),
    ).rejects.toMatchObject({ code: "HANDOFF_TARGET_MISMATCH" });
  });

  it("rejects reuse of a handoff id with a different command payload", () => {
    const { service } = createService();
    service.requestHandoff(handoffEnvelope());
    const conflicting = handoffEnvelope();
    conflicting.artifactIds = ["different-artifact"];
    conflicting.consent.artifactIds = ["different-artifact"];

    expect(() => service.requestHandoff(conflicting)).toThrowError(
      expect.objectContaining({ code: "IDEMPOTENCY_CONFLICT" }),
    );
  });

  it("allows only the user who granted consent to confirm a handoff", async () => {
    const { service, runtime } = createService();
    service.requestHandoff(handoffEnvelope());
    service.startSession({
      id: "creative-session",
      userId: "user-2",
      agent: "creative-agent",
    });

    await expect(
      service.confirmHandoff({
        handoffId: "handoff-1",
        userId: "user-2",
        targetSessionId: "creative-session",
        targetRunId: "unauthorized-run",
        budget,
      }),
    ).rejects.toMatchObject({ code: "HANDOFF_CONFIRMATION_FORBIDDEN" });
    expect(runtime.started).toEqual([]);
  });

  it("rejects missing, incomplete, and duplicate target artifacts or runs", async () => {
    const duplicate = createService();
    duplicate.service.startSession({
      id: "creative-session",
      userId: "user-1",
      agent: "creative-agent",
    });
    duplicate.service.requestHandoff(handoffEnvelope());
    await duplicate.service.startRun({
      id: "duplicate-run",
      sessionId: "creative-session",
      userId: "user-1",
      budget,
    });
    await expect(
      duplicate.service.confirmHandoff({
        handoffId: "handoff-1",
        userId: "user-1",
        targetSessionId: "creative-session",
        targetRunId: "duplicate-run",
        budget,
      }),
    ).rejects.toMatchObject({ code: "DUPLICATE_RUN" });

    for (const artifacts of [
      new FakeArtifactStore(),
      { getMany: () => Promise.resolve([]) },
    ]) {
      const runtime = new FakeRuntimePort();
      const service = new AgentWorkspaceService({
        runtime,
        artifacts,
        audit: new FakeAuditPort(),
        subagents: new FakeSubagentPort(),
        memory: new FakeMemoryPort(),
      });
      service.startSession({
        id: "creative-session",
        userId: "user-1",
        agent: "creative-agent",
      });
      service.requestHandoff(handoffEnvelope());
      await expect(
        service.confirmHandoff({
          handoffId: "handoff-1",
          userId: "user-1",
          targetSessionId: "creative-session",
          targetRunId: "target-run",
          budget,
        }),
      ).rejects.toMatchObject({
        code:
          artifacts instanceof FakeArtifactStore
            ? "ARTIFACT_NOT_FOUND"
            : "HANDOFF_SCOPE_VIOLATION",
      });
      expect(runtime.started).toEqual([]);
    }
  });

  it("propagates cancellation and reports partial child failure before final cancellation", async () => {
    const { service, subagents, audit } = createService();
    service.startSession({
      id: "travel-session",
      userId: "user-1",
      agent: "travel-agent",
    });
    await service.startRun({
      id: "parent-run",
      sessionId: "travel-session",
      userId: "user-1",
      budget,
    });
    await service.startSubagent({
      parentRunId: "parent-run",
      childRunId: "child-ok",
      depth: 1,
      budget,
      toolAllowlist: ["search_concerts"],
    });
    await service.startSubagent({
      parentRunId: "parent-run",
      childRunId: "child-fails",
      depth: 1,
      budget,
      toolAllowlist: [],
    });
    subagents.failCancellationFor.add("child-fails");

    const result = await service.cancelRun("parent-run");

    expect(result).toEqual({
      cancelled: ["child-ok"],
      failed: ["child-fails"],
    });
    expect(service.getRun("parent-run").state).toBe("cancellation-requested");
    expect(audit.records.at(-1)).toMatchObject({
      action: "run.cancellation-partial-failure",
      runId: "parent-run",
    });

    subagents.failCancellationFor.clear();
    await service.cancelRun("parent-run");
    expect(service.getRun("parent-run").state).toBe("cancelled");
  });

  it("keeps fake memory writes denied unless explicitly authorized", async () => {
    const { memory } = createService();
    await expect(
      memory.write({ runId: "child", value: "private" }),
    ).rejects.toEqual(
      expect.objectContaining({ code: "MEMORY_WRITE_FORBIDDEN" }),
    );
    expect(memory.writes).toEqual([]);
    memory.allowWrites = true;
    await memory.write({ runId: "top-level", value: "allowed" });
    expect(memory.writes).toEqual([{ runId: "top-level", value: "allowed" }]);
  });

  it("rejects duplicate session and run identifiers", async () => {
    const { service } = createService();
    service.startSession({
      id: "travel-session",
      userId: "user-1",
      agent: "travel-agent",
    });
    expect(() =>
      service.startSession({
        id: "travel-session",
        userId: "user-1",
        agent: "travel-agent",
      }),
    ).toThrowError(expect.objectContaining({ code: "DUPLICATE_SESSION" }));
    await service.startRun({
      id: "run-1",
      sessionId: "travel-session",
      userId: "user-1",
      budget,
    });
    await expect(
      service.startRun({
        id: "run-1",
        sessionId: "travel-session",
        userId: "user-1",
        budget,
      }),
    ).rejects.toBeInstanceOf(WorkspaceError);
    expect(() =>
      service.startSession({
        id: "other-session",
        userId: "user-1",
        agent: "travel-agent",
      }),
    ).toThrowError(expect.objectContaining({ code: "DUPLICATE_SESSION" }));
  });

  it("rejects subagents for a non-running parent", async () => {
    const { service } = createService();
    service.startSession({
      id: "travel-session",
      userId: "user-1",
      agent: "travel-agent",
    });
    await service.startRun({
      id: "parent",
      sessionId: "travel-session",
      userId: "user-1",
      budget,
    });
    service.publishFinal("parent", "travel-agent");
    await expect(
      service.startSubagent({
        parentRunId: "parent",
        childRunId: "child",
        depth: 1,
        budget,
        toolAllowlist: [],
      }),
    ).rejects.toMatchObject({ code: "PARENT_RUN_NOT_ACTIVE" });
  });
});
