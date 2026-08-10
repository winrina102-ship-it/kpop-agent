export const gatewaySchemaVersion = "1.0" as const;

export const gatewayAgentTypes = ["travel-agent", "creative-agent"] as const;
export type GatewayAgentType = (typeof gatewayAgentTypes)[number];

export type GatewayErrorCode =
  | "INVALID_REQUEST"
  | "UNKNOWN_AGENT"
  | "SESSION_NOT_FOUND"
  | "FORBIDDEN"
  | "CONFIRMATION_REQUIRED"
  | "RUN_NOT_FOUND"
  | "RATE_LIMITED"
  | "HOST_TIMEOUT"
  | "HOST_UNAVAILABLE"
  | "INVALID_CURSOR"
  | "EVENT_ORDER_INVALID";

export interface GatewayErrorV1 {
  readonly schemaVersion: typeof gatewaySchemaVersion;
  readonly error: {
    readonly code: GatewayErrorCode;
    readonly message: string;
    readonly retryable: boolean;
    readonly traceId: string;
  };
}

export interface GatewayActionV1 {
  readonly kind: "read-only" | "external-side-effect";
  readonly confirmed?: boolean;
  readonly input: Readonly<Record<string, unknown>>;
}

export interface StartRunRequestV1 {
  readonly schemaVersion: typeof gatewaySchemaVersion;
  readonly sessionId: string;
  readonly agentType: GatewayAgentType;
  readonly idempotencyKey: string;
  readonly action: GatewayActionV1;
}

export interface StartRunResponseV1 {
  readonly schemaVersion: typeof gatewaySchemaVersion;
  readonly runId: string;
  readonly replayed: boolean;
  readonly traceId: string;
}

export type GatewayEventType =
  | "run.started"
  | "run.progress"
  | "run.completed"
  | "run.failed"
  | "run.cancelled";

export interface GatewayEventV1 {
  readonly schemaVersion: typeof gatewaySchemaVersion;
  readonly cursor: number;
  readonly runId: string;
  readonly type: GatewayEventType;
  readonly occurredAt: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export const isGatewayAgentType = (value: string): value is GatewayAgentType =>
  gatewayAgentTypes.some((candidate) => candidate === value);
