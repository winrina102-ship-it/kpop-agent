import {
  handoffEnvelopeSchema,
  type HandoffEnvelopeV1,
} from "@kpop-workspace/domain-contracts";

import {
  AgentRun,
  AgentSession,
  type AgentRunSnapshot,
  type AgentSessionSnapshot,
  type ExecutionBudget,
  HandoffRequest,
  type RunActor,
  SubagentPolicy,
  type TopLevelAgent,
  WorkspaceError,
} from "./domain.js";
import type {
  AgentRuntimePort,
  ArtifactStorePort,
  AuditPort,
  MemoryPort,
  SubagentPort,
} from "./ports.js";

interface ServicePorts {
  readonly runtime: AgentRuntimePort;
  readonly artifacts: ArtifactStorePort;
  readonly audit: AuditPort;
  readonly subagents: SubagentPort;
  readonly memory: MemoryPort;
}

interface StoredHandoff {
  readonly request: HandoffRequest;
  readonly envelope: HandoffEnvelopeV1;
}

const contextAgent = (
  context: HandoffEnvelopeV1["targetContext"],
): TopLevelAgent => {
  if (context === "travel") return "travel-agent";
  if (context === "creative") return "creative-agent";
  throw new WorkspaceError(
    "INVALID_HANDOFF",
    "Target must be Travel or Creative",
  );
};

export class AgentWorkspaceService {
  private readonly sessions = new Map<string, AgentSession>();
  private readonly sessionByOwner = new Map<string, string>();
  private readonly runs = new Map<string, AgentRun>();
  private readonly handoffs = new Map<string, StoredHandoff>();
  private readonly subagentPolicy = new SubagentPolicy();

  public constructor(private readonly ports: ServicePorts) {}

  public startSession(input: {
    id: string;
    userId: string;
    agent: TopLevelAgent;
  }): AgentSessionSnapshot {
    if (this.sessions.has(input.id)) {
      throw new WorkspaceError(
        "DUPLICATE_SESSION",
        "Session identifier already exists",
      );
    }
    const ownerKey = this.ownerKey(input.userId, input.agent);
    if (this.sessionByOwner.has(ownerKey)) {
      throw new WorkspaceError(
        "DUPLICATE_SESSION",
        "An active session already exists for this user and agent",
      );
    }
    const session = AgentSession.start(input);
    this.sessions.set(input.id, session);
    this.sessionByOwner.set(ownerKey, input.id);
    this.ports.audit.record({
      action: "session.started",
      sessionId: input.id,
    });
    return session.snapshot();
  }

  public getSession(
    userId: string,
    agent: TopLevelAgent,
  ): AgentSessionSnapshot {
    const id = this.sessionByOwner.get(this.ownerKey(userId, agent));
    const session = id === undefined ? undefined : this.sessions.get(id);
    if (session === undefined || session.snapshot().status !== "active") {
      throw new WorkspaceError(
        "SESSION_NOT_FOUND",
        "Active session was not found",
      );
    }
    return session.snapshot();
  }

  public closeSession(sessionId: string, userId: string): void {
    const session = this.requireSession(sessionId);
    const snapshot = session.snapshot();
    session.close(userId);
    this.sessionByOwner.delete(
      this.ownerKey(snapshot.owner.userId, snapshot.owner.agent),
    );
    this.ports.audit.record({ action: "session.closed", sessionId });
  }

  public async startRun(input: {
    id: string;
    sessionId: string;
    userId: string;
    budget: ExecutionBudget;
  }): Promise<AgentRunSnapshot> {
    if (this.runs.has(input.id)) {
      throw new WorkspaceError(
        "DUPLICATE_RUN",
        "Run identifier already exists",
      );
    }
    const session = this.requireActiveSession(input.sessionId);
    session.assertOwner(input.userId);
    const sessionSnapshot = session.snapshot();
    const run = AgentRun.queue({
      id: input.id,
      sessionId: input.sessionId,
      ownerAgent: sessionSnapshot.owner.agent,
      budget: input.budget,
    });
    await this.ports.runtime.start({
      runId: input.id,
      sessionId: input.sessionId,
      budget: input.budget.snapshot(),
      artifacts: [],
    });
    run.start();
    this.runs.set(input.id, run);
    this.ports.audit.record({ action: "run.started", runId: input.id });
    return run.snapshot();
  }

  public publishFinal(
    runId: string,
    actor: RunActor,
    failure?: string,
  ): AgentRunSnapshot {
    const run = this.requireRun(runId);
    if (failure === undefined) run.complete(actor);
    else run.fail(actor, failure);
    this.ports.audit.record({
      action: failure === undefined ? "run.completed" : "run.failed",
      runId,
    });
    return run.snapshot();
  }

  public getRun(runId: string): AgentRunSnapshot {
    return this.requireRun(runId).snapshot();
  }

  public async startSubagent(input: {
    parentRunId: string;
    childRunId: string;
    depth: number;
    budget: ExecutionBudget;
    toolAllowlist: readonly string[];
  }): Promise<void> {
    const parent = this.requireRun(input.parentRunId);
    if (parent.snapshot().state !== "running") {
      throw new WorkspaceError(
        "PARENT_RUN_NOT_ACTIVE",
        "Parent run must be running",
      );
    }
    this.subagentPolicy.register(input);
    await this.ports.subagents.start({
      parentRunId: input.parentRunId,
      childRunId: input.childRunId,
      budget: input.budget.snapshot(),
      permissions: this.subagentPolicy.defaultPermissions(input.toolAllowlist),
    });
    this.ports.audit.record({
      action: "subagent.started",
      runId: input.parentRunId,
      details: { childRunId: input.childRunId },
    });
  }

  public async cancelRun(runId: string): Promise<{
    readonly cancelled: readonly string[];
    readonly failed: readonly string[];
  }> {
    const run = this.requireRun(runId);
    run.requestCancellation();
    const cancelled: string[] = [];
    const failed: string[] = [];
    for (const childId of this.subagentPolicy.activeChildIds(runId)) {
      try {
        await this.ports.subagents.requestCancellation(childId);
        this.subagentPolicy.finish(runId, childId);
        cancelled.push(childId);
      } catch {
        failed.push(childId);
      }
    }
    if (failed.length > 0) {
      this.ports.audit.record({
        action: "run.cancellation-partial-failure",
        runId,
        details: { cancelled, failed },
      });
      return { cancelled, failed };
    }
    await this.ports.runtime.requestCancellation(runId);
    run.confirmCancelled();
    this.ports.audit.record({ action: "run.cancelled", runId });
    return { cancelled, failed };
  }

  public requestHandoff(envelope: HandoffEnvelopeV1): void {
    const parsed = handoffEnvelopeSchema.safeParse(envelope);
    if (!parsed.success) {
      throw new WorkspaceError("INVALID_HANDOFF", parsed.error.message);
    }
    const existingHandoff = this.handoffs.get(parsed.data.id);
    if (existingHandoff !== undefined) {
      if (
        JSON.stringify(existingHandoff.envelope) !== JSON.stringify(parsed.data)
      ) {
        throw new WorkspaceError(
          "IDEMPOTENCY_CONFLICT",
          "Handoff identifier was reused with a different payload",
        );
      }
      return;
    }
    const targetAgent = contextAgent(parsed.data.targetContext);
    const sourceAgent = parsed.data.producer;
    if (sourceAgent !== "travel-agent" && sourceAgent !== "creative-agent") {
      throw new WorkspaceError(
        "INVALID_HANDOFF",
        "Source must be Travel or Creative",
      );
    }
    this.handoffs.set(parsed.data.id, {
      envelope: parsed.data,
      request: HandoffRequest.request({
        id: parsed.data.id,
        sourceAgent,
        targetAgent,
        artifactIds: parsed.data.artifactIds,
      }),
    });
    this.ports.audit.record({
      action: "handoff.requested",
      handoffId: parsed.data.id,
    });
  }

  public async confirmHandoff(input: {
    handoffId: string;
    userId: string;
    targetSessionId: string;
    targetRunId: string;
    budget: ExecutionBudget;
  }): Promise<{ readonly created: boolean; readonly targetRunId: string }> {
    const stored = this.handoffs.get(input.handoffId);
    if (stored === undefined) {
      throw new WorkspaceError("HANDOFF_NOT_FOUND", "Handoff was not found");
    }
    const existing = stored.request.snapshot();
    if (existing.status === "confirmed" && existing.targetRunId !== undefined) {
      return { created: false, targetRunId: existing.targetRunId };
    }
    if (stored.envelope.consent.grantedBy !== input.userId) {
      throw new WorkspaceError(
        "HANDOFF_CONFIRMATION_FORBIDDEN",
        "Only the user who granted consent can confirm this handoff",
      );
    }
    const session = this.requireActiveSession(input.targetSessionId);
    session.assertOwner(input.userId);
    if (session.snapshot().owner.agent !== existing.targetAgent) {
      throw new WorkspaceError(
        "HANDOFF_TARGET_MISMATCH",
        "Target session agent does not match",
      );
    }
    if (this.runs.has(input.targetRunId)) {
      throw new WorkspaceError(
        "DUPLICATE_RUN",
        "Run identifier already exists",
      );
    }
    const artifacts = await this.ports.artifacts.getMany(existing.artifactIds);
    if (artifacts.length !== existing.artifactIds.length) {
      throw new WorkspaceError(
        "HANDOFF_SCOPE_VIOLATION",
        "Artifact set is incomplete",
      );
    }
    const run = AgentRun.queue({
      id: input.targetRunId,
      sessionId: input.targetSessionId,
      ownerAgent: existing.targetAgent,
      budget: input.budget,
    });
    await this.ports.runtime.start({
      runId: input.targetRunId,
      sessionId: input.targetSessionId,
      budget: input.budget.snapshot(),
      artifacts,
    });
    run.start();
    this.runs.set(input.targetRunId, run);
    stored.request.confirm(input.targetRunId);
    this.ports.audit.record({
      action: "handoff.confirmed",
      handoffId: input.handoffId,
      runId: input.targetRunId,
    });
    return { created: true, targetRunId: input.targetRunId };
  }

  private requireSession(sessionId: string): AgentSession {
    const session = this.sessions.get(sessionId);
    if (session === undefined) {
      throw new WorkspaceError("SESSION_NOT_FOUND", "Session was not found");
    }
    return session;
  }

  private requireActiveSession(sessionId: string): AgentSession {
    const session = this.requireSession(sessionId);
    if (session.snapshot().status !== "active") {
      throw new WorkspaceError("SESSION_CLOSED", "Session is closed");
    }
    return session;
  }

  private requireRun(runId: string): AgentRun {
    const run = this.runs.get(runId);
    if (run === undefined) {
      throw new WorkspaceError("RUN_NOT_FOUND", "Run was not found");
    }
    return run;
  }

  private ownerKey(userId: string, agent: TopLevelAgent): string {
    return `${userId}:${agent}`;
  }
}
