import type {
  GatewayActionV1,
  GatewayAgentType,
  GatewayEventV1,
} from "@kpop-workspace/gateway-contracts";

export interface AgentHostStartCommand {
  readonly actorId: string;
  readonly sessionId: string;
  readonly action: GatewayActionV1;
  readonly traceId: string;
  readonly signal: AbortSignal;
}

export interface AgentHostPort {
  startRun(command: AgentHostStartCommand): Promise<{ readonly runId: string }>;
  cancelRun(runId: string, traceId: string): Promise<void>;
}

export interface WorkspaceAccessPort {
  findSessionOwner(sessionId: string): Promise<string | undefined>;
}

export interface EventStorePort {
  readAfter(runId: string, cursor: number): Promise<readonly GatewayEventV1[]>;
}

export interface ClockPort {
  nowMs(): number;
}

export interface TimeoutPort {
  within<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    timeoutMs: number,
  ): Promise<T>;
}

export type AgentHosts = Readonly<Record<GatewayAgentType, AgentHostPort>>;
