import type { ArtifactEnvelopeV1 } from "@kpop-workspace/domain-contracts";

import type { ExecutionBudgetValues, SubagentPermissions } from "./domain.js";

export interface RuntimeStartInput {
  readonly runId: string;
  readonly sessionId: string;
  readonly budget: ExecutionBudgetValues;
  readonly artifacts: readonly ArtifactEnvelopeV1[];
}

export interface AgentRuntimePort {
  start(input: RuntimeStartInput): Promise<void>;
  requestCancellation(runId: string): Promise<void>;
}

export interface SubagentStartInput {
  readonly parentRunId: string;
  readonly childRunId: string;
  readonly budget: ExecutionBudgetValues;
  readonly permissions: SubagentPermissions;
}

export interface SubagentPort {
  start(input: SubagentStartInput): Promise<void>;
  requestCancellation(childRunId: string): Promise<void>;
}

export interface ArtifactStorePort {
  getMany(ids: readonly string[]): Promise<readonly ArtifactEnvelopeV1[]>;
}

export interface MemoryWriteInput {
  readonly runId: string;
  readonly value: unknown;
}

export interface MemoryPort {
  write(input: MemoryWriteInput): Promise<void>;
}

export interface AuditRecord {
  readonly action: string;
  readonly sessionId?: string;
  readonly runId?: string;
  readonly handoffId?: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export interface AuditPort {
  record(record: AuditRecord): void;
}
