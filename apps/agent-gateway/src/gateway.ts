import {
  gatewaySchemaVersion,
  isGatewayAgentType,
  type GatewayActionV1,
  type GatewayAgentType,
  type GatewayErrorCode,
  type GatewayErrorV1,
  type GatewayEventV1,
  type StartRunResponseV1,
} from "@kpop-workspace/gateway-contracts";
import type {
  AgentHosts,
  ClockPort,
  EventStorePort,
  TimeoutPort,
  WorkspaceAccessPort,
} from "./ports.js";
import { HostTimeoutError } from "./errors.js";

const publicErrors: Record<
  GatewayErrorCode,
  {
    readonly message: string;
    readonly retryable: boolean;
    readonly status: number;
  }
> = {
  INVALID_REQUEST: {
    message: "Invalid request",
    retryable: false,
    status: 400,
  },
  UNKNOWN_AGENT: {
    message: "Unknown agent type",
    retryable: false,
    status: 400,
  },
  SESSION_NOT_FOUND: {
    message: "Session not found",
    retryable: false,
    status: 404,
  },
  FORBIDDEN: { message: "Access denied", retryable: false, status: 403 },
  CONFIRMATION_REQUIRED: {
    message: "User confirmation required",
    retryable: false,
    status: 409,
  },
  RUN_NOT_FOUND: { message: "Run not found", retryable: false, status: 404 },
  RATE_LIMITED: {
    message: "Rate limit exceeded",
    retryable: true,
    status: 429,
  },
  HOST_TIMEOUT: {
    message: "Agent host timed out",
    retryable: true,
    status: 504,
  },
  HOST_UNAVAILABLE: {
    message: "Agent host unavailable",
    retryable: true,
    status: 503,
  },
  INVALID_CURSOR: {
    message: "Invalid event cursor",
    retryable: false,
    status: 400,
  },
  EVENT_ORDER_INVALID: {
    message: "Event sequence unavailable",
    retryable: true,
    status: 503,
  },
};

export class GatewayFault extends Error {
  readonly status: number;
  readonly contract: GatewayErrorV1;

  constructor(code: GatewayErrorCode, traceId: string) {
    const definition = publicErrors[code];
    super(definition.message);
    this.name = "GatewayFault";
    this.status = definition.status;
    this.contract = {
      schemaVersion: gatewaySchemaVersion,
      error: {
        code,
        message: definition.message,
        retryable: definition.retryable,
        traceId,
      },
    };
  }
}

export const rejectUnknownAgent = (traceId: string): GatewayErrorV1 =>
  new GatewayFault("UNKNOWN_AGENT", traceId).contract;

export class FixedWindowRateLimiter {
  private readonly windows = new Map<
    string,
    { startedAt: number; count: number }
  >();

  constructor(
    private readonly clock: ClockPort,
    private readonly limit = 10,
    private readonly windowMs = 60_000,
  ) {}

  consume(actorId: string): boolean {
    const now = this.clock.nowMs();
    const current = this.windows.get(actorId);
    if (current === undefined || now - current.startedAt >= this.windowMs) {
      this.windows.set(actorId, { startedAt: now, count: 1 });
      return true;
    }
    if (current.count >= this.limit) return false;
    current.count += 1;
    return true;
  }
}

export interface StartRunCommand {
  readonly actorId: string;
  readonly sessionId: string;
  readonly agentType: string;
  readonly idempotencyKey: string;
  readonly action: GatewayActionV1;
  readonly traceId: string;
}

interface RunRoute {
  readonly actorId: string;
  readonly agentType: GatewayAgentType;
}

export class GatewayService {
  private readonly starts = new Map<string, Promise<StartRunResponseV1>>();
  private readonly routes = new Map<string, RunRoute>();

  constructor(
    private readonly hosts: AgentHosts,
    private readonly workspace: WorkspaceAccessPort,
    private readonly events: EventStorePort,
    private readonly limiter: FixedWindowRateLimiter,
    private readonly timeout: TimeoutPort,
    private readonly timeoutMs = 5_000,
  ) {}

  async startRun(command: StartRunCommand): Promise<StartRunResponseV1> {
    if (!isGatewayAgentType(command.agentType)) {
      throw new GatewayFault("UNKNOWN_AGENT", command.traceId);
    }
    await this.assertOwner(command.sessionId, command.actorId, command.traceId);
    if (
      command.action.kind === "external-side-effect" &&
      command.action.confirmed !== true
    ) {
      throw new GatewayFault("CONFIRMATION_REQUIRED", command.traceId);
    }
    const key = `${command.actorId}:start-run:${command.idempotencyKey}`;
    const existing = this.starts.get(key);
    if (existing !== undefined) {
      const response = await existing;
      return { ...response, replayed: true, traceId: command.traceId };
    }
    if (!this.limiter.consume(command.actorId)) {
      throw new GatewayFault("RATE_LIMITED", command.traceId);
    }
    const start = this.invokeHost(command, command.agentType);
    this.starts.set(key, start);
    try {
      return await start;
    } catch (error) {
      this.starts.delete(key);
      throw error;
    }
  }

  async cancelRun(
    actorId: string,
    runId: string,
    traceId: string,
  ): Promise<void> {
    const route = this.routes.get(runId);
    if (route === undefined) throw new GatewayFault("RUN_NOT_FOUND", traceId);
    if (route.actorId !== actorId) throw new GatewayFault("FORBIDDEN", traceId);
    try {
      await this.hosts[route.agentType].cancelRun(runId, traceId);
    } catch {
      throw new GatewayFault("HOST_UNAVAILABLE", traceId);
    }
  }

  async readEvents(
    actorId: string,
    runId: string,
    afterCursor: number,
    traceId: string,
  ): Promise<readonly GatewayEventV1[]> {
    if (!Number.isSafeInteger(afterCursor) || afterCursor < 0) {
      throw new GatewayFault("INVALID_CURSOR", traceId);
    }
    const route = this.routes.get(runId);
    if (route === undefined) throw new GatewayFault("RUN_NOT_FOUND", traceId);
    if (route.actorId !== actorId) throw new GatewayFault("FORBIDDEN", traceId);
    const found = await this.events.readAfter(runId, afterCursor);
    let previous = afterCursor;
    for (const event of found) {
      if (event.cursor <= previous) {
        throw new GatewayFault("EVENT_ORDER_INVALID", traceId);
      }
      previous = event.cursor;
    }
    return found;
  }

  private async assertOwner(
    sessionId: string,
    actorId: string,
    traceId: string,
  ): Promise<void> {
    const owner = await this.workspace.findSessionOwner(sessionId);
    if (owner === undefined)
      throw new GatewayFault("SESSION_NOT_FOUND", traceId);
    if (owner !== actorId) throw new GatewayFault("FORBIDDEN", traceId);
  }

  private async invokeHost(
    command: StartRunCommand,
    agentType: GatewayAgentType,
  ): Promise<StartRunResponseV1> {
    try {
      const result = await this.timeout.within(
        (signal) =>
          this.hosts[agentType].startRun({
            actorId: command.actorId,
            sessionId: command.sessionId,
            action: command.action,
            traceId: command.traceId,
            signal,
          }),
        this.timeoutMs,
      );
      this.routes.set(result.runId, { actorId: command.actorId, agentType });
      return {
        schemaVersion: gatewaySchemaVersion,
        runId: result.runId,
        replayed: false,
        traceId: command.traceId,
      };
    } catch (error) {
      if (error instanceof GatewayFault) throw error;
      if (error instanceof HostTimeoutError) {
        throw new GatewayFault("HOST_TIMEOUT", command.traceId);
      }
      throw new GatewayFault("HOST_UNAVAILABLE", command.traceId);
    }
  }
}
