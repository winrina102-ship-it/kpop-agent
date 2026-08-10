import { describe, expect, it } from "vitest";

import {
  AgentRun,
  AgentSession,
  ExecutionBudget,
  HandoffRequest,
  SubagentPolicy,
  WorkspaceError,
} from "../src/index.js";

const budget = (): ExecutionBudget =>
  ExecutionBudget.create({ maxRounds: 4, timeoutMs: 5_000, maxCostMinor: 250 });

describe("AgentSession", () => {
  it("keeps Travel and Creative sessions independently owned and closable", () => {
    const travel = AgentSession.start({
      id: "travel-session",
      userId: "user-1",
      agent: "travel-agent",
    });
    const creative = AgentSession.start({
      id: "creative-session",
      userId: "user-1",
      agent: "creative-agent",
    });

    travel.close("user-1");

    expect(travel.snapshot().status).toBe("closed");
    expect(creative.snapshot()).toMatchObject({
      status: "active",
      owner: { userId: "user-1", agent: "creative-agent" },
    });
    expect(() => creative.close("other-user")).toThrowError(
      expect.objectContaining({ code: "SESSION_OWNERSHIP_VIOLATION" }),
    );
  });

  it("rejects non top-level agents", () => {
    expect(() =>
      AgentSession.start({
        id: "bad-session",
        userId: "user-1",
        agent: "workspace-agent",
      }),
    ).toThrowError(
      expect.objectContaining({ code: "INVALID_TOP_LEVEL_AGENT" }),
    );
  });
});

describe("AgentRun", () => {
  it("enforces allowed state transitions and two-phase cancellation", () => {
    const run = AgentRun.queue({
      id: "run-1",
      sessionId: "travel-session",
      ownerAgent: "travel-agent",
      budget: budget(),
    });

    run.start();
    run.requestCancellation();
    expect(run.snapshot().state).toBe("cancellation-requested");
    run.confirmCancelled();
    expect(run.snapshot().state).toBe("cancelled");
    expect(() => run.complete("travel-agent")).toThrowError(
      expect.objectContaining({ code: "INVALID_RUN_TRANSITION" }),
    );
  });

  it("allows only the owning top-level agent to publish final state", () => {
    const run = AgentRun.queue({
      id: "run-1",
      sessionId: "travel-session",
      ownerAgent: "travel-agent",
      budget: budget(),
    });
    run.start();

    expect(() => run.complete("creative-agent")).toThrowError(
      expect.objectContaining({ code: "FINAL_WRITE_FORBIDDEN" }),
    );
    expect(() => run.complete("subagent")).toThrowError(
      expect.objectContaining({ code: "FINAL_WRITE_FORBIDDEN" }),
    );
    run.complete("travel-agent");
    expect(run.snapshot().state).toBe("completed");
  });

  it("supports explicit failure only from running", () => {
    const run = AgentRun.queue({
      id: "run-1",
      sessionId: "travel-session",
      ownerAgent: "travel-agent",
      budget: budget(),
    });
    expect(() => run.fail("travel-agent", "boom")).toThrowError(WorkspaceError);
    run.start();
    run.fail("travel-agent", "boom");
    expect(run.snapshot()).toMatchObject({ state: "failed", failure: "boom" });
  });

  it("can request cancellation while queued", () => {
    const run = AgentRun.queue({
      id: "run-1",
      sessionId: "travel-session",
      ownerAgent: "travel-agent",
      budget: budget(),
    });
    run.requestCancellation();
    run.confirmCancelled();
    expect(run.snapshot().state).toBe("cancelled");
  });
});

describe("SubagentPolicy", () => {
  it("requires positive budgets", () => {
    for (const invalid of [
      { maxRounds: 0, timeoutMs: 1, maxCostMinor: 1 },
      { maxRounds: 1, timeoutMs: 0, maxCostMinor: 1 },
      { maxRounds: 1, timeoutMs: 1, maxCostMinor: 0 },
    ]) {
      expect(() => ExecutionBudget.create(invalid)).toThrowError(
        expect.objectContaining({ code: "INVALID_EXECUTION_BUDGET" }),
      );
    }
  });

  it("enforces depth 1, concurrency 3, and five children per parent", () => {
    const policy = new SubagentPolicy();
    for (let index = 1; index <= 3; index += 1) {
      policy.register({
        parentRunId: "parent",
        childRunId: `child-${index}`,
        depth: 1,
      });
    }
    expect(() =>
      policy.register({
        parentRunId: "parent",
        childRunId: "child-4",
        depth: 1,
      }),
    ).toThrowError(
      expect.objectContaining({ code: "SUBAGENT_CONCURRENCY_EXCEEDED" }),
    );

    policy.finish("parent", "child-1");
    policy.finish("parent", "child-2");
    policy.register({ parentRunId: "parent", childRunId: "child-4", depth: 1 });
    policy.register({ parentRunId: "parent", childRunId: "child-5", depth: 1 });
    expect(() =>
      policy.register({
        parentRunId: "parent",
        childRunId: "child-6",
        depth: 1,
      }),
    ).toThrowError(
      expect.objectContaining({ code: "SUBAGENT_COUNT_EXCEEDED" }),
    );
    expect(() =>
      policy.register({ parentRunId: "other", childRunId: "deep", depth: 2 }),
    ).toThrowError(
      expect.objectContaining({ code: "SUBAGENT_DEPTH_EXCEEDED" }),
    );
  });

  it("denies memory writes and side effects by default and enforces tool allowlists", () => {
    const policy = new SubagentPolicy();
    const permissions = policy.defaultPermissions(["search_concerts"]);

    expect(permissions).toMatchObject({
      canWriteMemory: false,
      canExecuteExternalSideEffects: false,
    });
    expect(() => policy.authorizeMemoryWrite(permissions)).toThrowError(
      expect.objectContaining({ code: "MEMORY_WRITE_FORBIDDEN" }),
    );
    expect(() => policy.authorizeExternalSideEffect(permissions)).toThrowError(
      expect.objectContaining({ code: "EXTERNAL_SIDE_EFFECT_FORBIDDEN" }),
    );
    expect(() =>
      policy.authorizeTool(permissions, "submit_booking"),
    ).toThrowError(expect.objectContaining({ code: "TOOL_NOT_ALLOWED" }));
    expect(
      policy.authorizeTool(permissions, "search_concerts"),
    ).toBeUndefined();
    expect(
      policy.authorizeMemoryWrite({ ...permissions, canWriteMemory: true }),
    ).toBeUndefined();
    expect(
      policy.authorizeExternalSideEffect({
        ...permissions,
        canExecuteExternalSideEffects: true,
      }),
    ).toBeUndefined();
    expect(
      policy.defaultPermissions(["search_concerts", "search_concerts"])
        .toolAllowlist,
    ).toEqual(["search_concerts"]);
  });
});

describe("HandoffRequest", () => {
  it("requires confirmation and exposes only the selected artifacts", () => {
    const handoff = HandoffRequest.request({
      id: "handoff-1",
      sourceAgent: "travel-agent",
      targetAgent: "creative-agent",
      artifactIds: ["trip-guide-1"],
    });

    expect(handoff.snapshot()).toMatchObject({ status: "pending" });
    expect(handoff.snapshot()).not.toHaveProperty("targetRunId");
    handoff.confirm("target-run-1");
    expect(handoff.snapshot()).toMatchObject({
      status: "confirmed",
      targetRunId: "target-run-1",
      artifactIds: ["trip-guide-1"],
    });
    expect(handoff.confirm("target-run-1")).toBe(false);
  });

  it("rejects same-agent, empty, and invalid lifecycle operations", () => {
    expect(() =>
      HandoffRequest.request({
        id: "same",
        sourceAgent: "travel-agent",
        targetAgent: "travel-agent",
        artifactIds: ["artifact"],
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_HANDOFF" }));
    expect(() =>
      HandoffRequest.request({
        id: "empty",
        sourceAgent: "travel-agent",
        targetAgent: "creative-agent",
        artifactIds: [],
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_HANDOFF" }));

    const rejected = HandoffRequest.request({
      id: "rejected",
      sourceAgent: "travel-agent",
      targetAgent: "creative-agent",
      artifactIds: ["artifact"],
    });
    rejected.reject();
    expect(rejected.snapshot().status).toBe("rejected");
    expect(() => rejected.confirm("run")).toThrowError(
      expect.objectContaining({ code: "INVALID_HANDOFF_STATE" }),
    );
    expect(() => rejected.reject()).toThrowError(
      expect.objectContaining({ code: "INVALID_HANDOFF_STATE" }),
    );
  });
});
