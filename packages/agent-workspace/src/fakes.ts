import type { ArtifactEnvelopeV1 } from "@kpop-workspace/domain-contracts";

import { WorkspaceError } from "./domain.js";
import type {
  AgentRuntimePort,
  ArtifactStorePort,
  AuditPort,
  AuditRecord,
  MemoryPort,
  MemoryWriteInput,
  RuntimeStartInput,
  SubagentPort,
  SubagentStartInput,
} from "./ports.js";

export class FakeRuntimePort implements AgentRuntimePort {
  public readonly started: string[] = [];
  public readonly cancelled: string[] = [];
  public readonly inputs: RuntimeStartInput[] = [];

  public start(input: RuntimeStartInput): Promise<void> {
    this.started.push(input.runId);
    this.inputs.push(input);
    return Promise.resolve();
  }

  public requestCancellation(runId: string): Promise<void> {
    this.cancelled.push(runId);
    return Promise.resolve();
  }
}

export class FakeSubagentPort implements SubagentPort {
  public readonly started: SubagentStartInput[] = [];
  public readonly cancelled: string[] = [];
  public readonly failCancellationFor = new Set<string>();

  public start(input: SubagentStartInput): Promise<void> {
    this.started.push(input);
    return Promise.resolve();
  }

  public requestCancellation(childRunId: string): Promise<void> {
    if (this.failCancellationFor.has(childRunId)) {
      return Promise.reject(
        new WorkspaceError("SUBAGENT_CANCELLATION_FAILED", childRunId),
      );
    }
    this.cancelled.push(childRunId);
    return Promise.resolve();
  }
}

export class FakeArtifactStore implements ArtifactStorePort {
  private readonly artifacts: Map<string, ArtifactEnvelopeV1>;

  public constructor(initial: readonly ArtifactEnvelopeV1[] = []) {
    this.artifacts = new Map(
      initial.map((artifact) => [artifact.id, artifact]),
    );
  }

  public getMany(
    ids: readonly string[],
  ): Promise<readonly ArtifactEnvelopeV1[]> {
    try {
      return Promise.resolve(
        ids.map((id) => {
          const artifact = this.artifacts.get(id);
          if (artifact === undefined) {
            throw new WorkspaceError(
              "ARTIFACT_NOT_FOUND",
              `Artifact ${id} was not found`,
            );
          }
          return artifact;
        }),
      );
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }
}

export class FakeMemoryPort implements MemoryPort {
  public readonly writes: MemoryWriteInput[] = [];
  public allowWrites = false;

  public write(input: MemoryWriteInput): Promise<void> {
    if (!this.allowWrites) {
      return Promise.reject(
        new WorkspaceError(
          "MEMORY_WRITE_FORBIDDEN",
          "Fake memory writes require explicit authorization",
        ),
      );
    }
    this.writes.push(input);
    return Promise.resolve();
  }
}

export class FakeAuditPort implements AuditPort {
  public readonly records: AuditRecord[] = [];

  public record(record: AuditRecord): void {
    this.records.push(record);
  }
}
