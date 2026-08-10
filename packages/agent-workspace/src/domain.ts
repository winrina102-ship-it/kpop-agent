import type { AgentType } from "@kpop-workspace/domain-contracts";

export type TopLevelAgent = "travel-agent" | "creative-agent";
export type RunActor = TopLevelAgent | "subagent";
export type RunState =
  | "queued"
  | "running"
  | "cancellation-requested"
  | "cancelled"
  | "completed"
  | "failed";

export class WorkspaceError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "WorkspaceError";
  }
}

export interface ExecutionBudgetValues {
  readonly maxRounds: number;
  readonly timeoutMs: number;
  readonly maxCostMinor: number;
}

export class ExecutionBudget {
  private constructor(private readonly values: ExecutionBudgetValues) {}

  public static create(values: ExecutionBudgetValues): ExecutionBudget {
    if (
      !Number.isInteger(values.maxRounds) ||
      values.maxRounds <= 0 ||
      !Number.isInteger(values.timeoutMs) ||
      values.timeoutMs <= 0 ||
      !Number.isInteger(values.maxCostMinor) ||
      values.maxCostMinor <= 0
    ) {
      throw new WorkspaceError(
        "INVALID_EXECUTION_BUDGET",
        "Execution budget limits must be positive integers",
      );
    }
    return new ExecutionBudget({ ...values });
  }

  public snapshot(): ExecutionBudgetValues {
    return { ...this.values };
  }
}

export interface AgentSessionSnapshot {
  readonly id: string;
  readonly owner: { readonly userId: string; readonly agent: TopLevelAgent };
  readonly status: "active" | "closed";
}

export class AgentSession {
  private status: "active" | "closed" = "active";

  private constructor(
    private readonly id: string,
    private readonly userId: string,
    private readonly agent: TopLevelAgent,
  ) {}

  public static start(input: {
    id: string;
    userId: string;
    agent: AgentType;
  }): AgentSession {
    if (input.agent !== "travel-agent" && input.agent !== "creative-agent") {
      throw new WorkspaceError(
        "INVALID_TOP_LEVEL_AGENT",
        "Only Travel or Creative can own a top-level session",
      );
    }
    return new AgentSession(input.id, input.userId, input.agent);
  }

  public close(userId: string): void {
    this.assertOwner(userId);
    this.status = "closed";
  }

  public assertOwner(userId: string): void {
    if (this.userId !== userId) {
      throw new WorkspaceError(
        "SESSION_OWNERSHIP_VIOLATION",
        "Session does not belong to this user",
      );
    }
  }

  public snapshot(): AgentSessionSnapshot {
    return {
      id: this.id,
      owner: { userId: this.userId, agent: this.agent },
      status: this.status,
    };
  }
}

export interface AgentRunSnapshot {
  readonly id: string;
  readonly sessionId: string;
  readonly ownerAgent: TopLevelAgent;
  readonly budget: ExecutionBudgetValues;
  readonly state: RunState;
  readonly failure?: string;
}

export class AgentRun {
  private state: RunState = "queued";
  private failureReason: string | undefined;

  private constructor(
    private readonly id: string,
    private readonly sessionId: string,
    private readonly ownerAgent: TopLevelAgent,
    private readonly budget: ExecutionBudget,
  ) {}

  public static queue(input: {
    id: string;
    sessionId: string;
    ownerAgent: TopLevelAgent;
    budget: ExecutionBudget;
  }): AgentRun {
    return new AgentRun(
      input.id,
      input.sessionId,
      input.ownerAgent,
      input.budget,
    );
  }

  public start(): void {
    this.transitionFrom(["queued"], "running");
  }

  public requestCancellation(): void {
    if (this.state === "cancellation-requested") return;
    this.transitionFrom(["queued", "running"], "cancellation-requested");
  }

  public confirmCancelled(): void {
    this.transitionFrom(["cancellation-requested"], "cancelled");
  }

  public complete(actor: RunActor): void {
    this.assertFinalWriter(actor);
    this.transitionFrom(["running"], "completed");
  }

  public fail(actor: RunActor, reason: string): void {
    this.assertFinalWriter(actor);
    this.transitionFrom(["running"], "failed");
    this.failureReason = reason;
  }

  public snapshot(): AgentRunSnapshot {
    return {
      id: this.id,
      sessionId: this.sessionId,
      ownerAgent: this.ownerAgent,
      budget: this.budget.snapshot(),
      state: this.state,
      ...(this.failureReason === undefined
        ? {}
        : { failure: this.failureReason }),
    };
  }

  private assertFinalWriter(actor: RunActor): void {
    if (actor !== this.ownerAgent) {
      throw new WorkspaceError(
        "FINAL_WRITE_FORBIDDEN",
        "Only the owning top-level agent can publish final state",
      );
    }
  }

  private transitionFrom(allowed: readonly RunState[], target: RunState): void {
    if (!allowed.includes(this.state)) {
      throw new WorkspaceError(
        "INVALID_RUN_TRANSITION",
        `Cannot transition run from ${this.state} to ${target}`,
      );
    }
    this.state = target;
  }
}

export interface SubagentPermissions {
  readonly canWriteMemory: boolean;
  readonly canExecuteExternalSideEffects: boolean;
  readonly toolAllowlist: readonly string[];
}

interface ParentChildren {
  readonly all: Set<string>;
  readonly active: Set<string>;
}

export class SubagentPolicy {
  private readonly children = new Map<string, ParentChildren>();

  public register(input: {
    parentRunId: string;
    childRunId: string;
    depth: number;
  }): void {
    if (input.depth > 1 || input.depth < 1) {
      throw new WorkspaceError(
        "SUBAGENT_DEPTH_EXCEEDED",
        "Subagent nesting depth must be exactly 1",
      );
    }
    const children = this.children.get(input.parentRunId) ?? {
      all: new Set<string>(),
      active: new Set<string>(),
    };
    if (children.all.has(input.childRunId)) {
      throw new WorkspaceError(
        "DUPLICATE_SUBAGENT",
        "Subagent identifier already exists",
      );
    }
    if (children.all.size >= 5) {
      throw new WorkspaceError(
        "SUBAGENT_COUNT_EXCEEDED",
        "A parent run can create at most five subagents",
      );
    }
    if (children.active.size >= 3) {
      throw new WorkspaceError(
        "SUBAGENT_CONCURRENCY_EXCEEDED",
        "A parent run can have at most three concurrent subagents",
      );
    }
    children.all.add(input.childRunId);
    children.active.add(input.childRunId);
    this.children.set(input.parentRunId, children);
  }

  public finish(parentRunId: string, childRunId: string): void {
    this.children.get(parentRunId)?.active.delete(childRunId);
  }

  public activeChildIds(parentRunId: string): readonly string[] {
    return [...(this.children.get(parentRunId)?.active ?? [])];
  }

  public defaultPermissions(
    toolAllowlist: readonly string[],
  ): SubagentPermissions {
    return {
      canWriteMemory: false,
      canExecuteExternalSideEffects: false,
      toolAllowlist: [...new Set(toolAllowlist)],
    };
  }

  public authorizeMemoryWrite(permissions: SubagentPermissions): void {
    if (!permissions.canWriteMemory) {
      throw new WorkspaceError(
        "MEMORY_WRITE_FORBIDDEN",
        "Subagent memory writes are denied",
      );
    }
  }

  public authorizeExternalSideEffect(permissions: SubagentPermissions): void {
    if (!permissions.canExecuteExternalSideEffects) {
      throw new WorkspaceError(
        "EXTERNAL_SIDE_EFFECT_FORBIDDEN",
        "Subagent external side effects are denied",
      );
    }
  }

  public authorizeTool(
    permissions: SubagentPermissions,
    toolName: string,
  ): void {
    if (!permissions.toolAllowlist.includes(toolName)) {
      throw new WorkspaceError(
        "TOOL_NOT_ALLOWED",
        `Tool ${toolName} is not allowed`,
      );
    }
  }
}

export interface HandoffSnapshot {
  readonly id: string;
  readonly sourceAgent: TopLevelAgent;
  readonly targetAgent: TopLevelAgent;
  readonly artifactIds: readonly string[];
  readonly status: "pending" | "confirmed" | "rejected";
  readonly targetRunId?: string;
}

export class HandoffRequest {
  private status: "pending" | "confirmed" | "rejected" = "pending";
  private targetRunId: string | undefined;

  private constructor(
    private readonly id: string,
    private readonly sourceAgent: TopLevelAgent,
    private readonly targetAgent: TopLevelAgent,
    private readonly artifactIds: readonly string[],
  ) {}

  public static request(input: {
    id: string;
    sourceAgent: TopLevelAgent;
    targetAgent: TopLevelAgent;
    artifactIds: readonly string[];
  }): HandoffRequest {
    if (input.sourceAgent === input.targetAgent) {
      throw new WorkspaceError(
        "INVALID_HANDOFF",
        "Handoff must cross agent boundaries",
      );
    }
    if (input.artifactIds.length === 0) {
      throw new WorkspaceError(
        "INVALID_HANDOFF",
        "Handoff requires selected artifacts",
      );
    }
    return new HandoffRequest(input.id, input.sourceAgent, input.targetAgent, [
      ...input.artifactIds,
    ]);
  }

  public confirm(targetRunId: string): boolean {
    if (this.status === "confirmed") return false;
    if (this.status !== "pending") {
      throw new WorkspaceError(
        "INVALID_HANDOFF_STATE",
        "Rejected handoff cannot be confirmed",
      );
    }
    this.status = "confirmed";
    this.targetRunId = targetRunId;
    return true;
  }

  public reject(): void {
    if (this.status !== "pending") {
      throw new WorkspaceError(
        "INVALID_HANDOFF_STATE",
        "Only pending handoff can be rejected",
      );
    }
    this.status = "rejected";
  }

  public snapshot(): HandoffSnapshot {
    return {
      id: this.id,
      sourceAgent: this.sourceAgent,
      targetAgent: this.targetAgent,
      artifactIds: [...this.artifactIds],
      status: this.status,
      ...(this.targetRunId === undefined
        ? {}
        : { targetRunId: this.targetRunId }),
    };
  }
}
