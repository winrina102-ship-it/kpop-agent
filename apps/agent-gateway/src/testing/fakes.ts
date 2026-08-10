import type { GatewayEventV1 } from "@kpop-workspace/gateway-contracts";
import type {
  AgentHostPort,
  AgentHostStartCommand,
  EventStorePort,
  TimeoutPort,
  WorkspaceAccessPort,
} from "../ports.js";

export class FakeAgentHost implements AgentHostPort {
  readonly starts: AgentHostStartCommand[] = [];
  readonly cancellations: Array<{ runId: string; traceId: string }> = [];
  nextRunId = "run-1";
  startError: Error | undefined;

  async startRun(command: AgentHostStartCommand): Promise<{ runId: string }> {
    this.starts.push(command);
    if (this.startError !== undefined) throw this.startError;
    return { runId: this.nextRunId };
  }

  async cancelRun(runId: string, traceId: string): Promise<void> {
    this.cancellations.push({ runId, traceId });
  }
}

export class FakeWorkspaceAccess implements WorkspaceAccessPort {
  constructor(private readonly owners: Readonly<Record<string, string>>) {}

  async findSessionOwner(sessionId: string): Promise<string | undefined> {
    return this.owners[sessionId];
  }
}

export class FakeEventStore implements EventStorePort {
  constructor(private readonly events: readonly GatewayEventV1[]) {}

  async readAfter(
    runId: string,
    cursor: number,
  ): Promise<readonly GatewayEventV1[]> {
    return this.events.filter(
      (event) => event.runId === runId && event.cursor > cursor,
    );
  }
}

export class ImmediateTimeout implements TimeoutPort {
  async within<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    return operation(new AbortController().signal);
  }
}

export class RejectingTimeout implements TimeoutPort {
  async within<T>(): Promise<T> {
    throw new TimeoutError();
  }
}

export class TimeoutError extends Error {
  constructor() {
    super("operation timed out");
    this.name = "TimeoutError";
  }
}
