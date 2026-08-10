import type {
  GatewayActionV1,
  GatewayErrorV1,
} from "@kpop-workspace/gateway-contracts";
import { GatewayFault, GatewayService } from "./gateway.js";

export interface InjectRequest {
  readonly method: "POST" | "GET" | "DELETE";
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly payload?: unknown;
}

export interface InjectResponse {
  readonly statusCode: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  json(): unknown;
}

interface StartPayload {
  readonly schemaVersion: "1.0";
  readonly sessionId: string;
  readonly agentType: string;
  readonly idempotencyKey: string;
  readonly action: GatewayActionV1;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseStart = (value: unknown, traceId: string): StartPayload => {
  if (!isRecord(value) || !isRecord(value.action)) {
    throw new GatewayFault("INVALID_REQUEST", traceId);
  }
  const action = value.action;
  if (
    value.schemaVersion !== "1.0" ||
    typeof value.sessionId !== "string" ||
    value.sessionId.length === 0 ||
    typeof value.agentType !== "string" ||
    typeof value.idempotencyKey !== "string" ||
    value.idempotencyKey.length === 0 ||
    (action.kind !== "read-only" && action.kind !== "external-side-effect") ||
    !isRecord(action.input) ||
    (action.confirmed !== undefined && typeof action.confirmed !== "boolean")
  ) {
    throw new GatewayFault("INVALID_REQUEST", traceId);
  }
  return {
    schemaVersion: "1.0",
    sessionId: value.sessionId,
    agentType: value.agentType,
    idempotencyKey: value.idempotencyKey,
    action: {
      kind: action.kind,
      input: action.input,
      ...(action.confirmed === undefined
        ? {}
        : { confirmed: action.confirmed }),
    },
  };
};

const response = (
  statusCode: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {
    "content-type": "application/json",
  },
): InjectResponse => {
  const serialized = typeof body === "string" ? body : JSON.stringify(body);
  return {
    statusCode,
    headers,
    body: serialized,
    json: () => JSON.parse(serialized),
  };
};

const toSse = (
  events: readonly {
    readonly cursor: number;
    readonly type: string;
    readonly payload: Readonly<Record<string, unknown>>;
  }[],
): string =>
  events
    .map(
      (event) =>
        `id: ${event.cursor}\nevent: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`,
    )
    .join("");

export class GatewayHttpAdapter {
  constructor(private readonly gateway: GatewayService) {}

  async inject(request: InjectRequest): Promise<InjectResponse> {
    const actorId = request.headers?.["x-user-id"] ?? "";
    const traceId = request.headers?.["x-trace-id"] ?? "trace-missing";
    try {
      if (actorId.length === 0) throw new GatewayFault("FORBIDDEN", traceId);
      if (request.method === "POST" && request.url === "/v1/runs") {
        const payload = parseStart(request.payload, traceId);
        const result = await this.gateway.startRun({
          actorId,
          traceId,
          ...payload,
        });
        return response(202, result);
      }
      const match =
        /^\/v1\/runs\/([^/?]+)(?:\/events(?:\?cursor=([^&]+))?)?$/u.exec(
          request.url,
        );
      if (match?.[1] === undefined)
        throw new GatewayFault("INVALID_REQUEST", traceId);
      const runId = decodeURIComponent(match[1]);
      if (
        request.method === "DELETE" &&
        match[2] === undefined &&
        !request.url.includes("/events")
      ) {
        await this.gateway.cancelRun(actorId, runId, traceId);
        return response(202, {
          schemaVersion: "1.0",
          runId,
          cancelled: true,
          traceId,
        });
      }
      if (request.method === "GET" && request.url.includes("/events")) {
        const cursor = match[2] === undefined ? 0 : Number(match[2]);
        const events = await this.gateway.readEvents(
          actorId,
          runId,
          cursor,
          traceId,
        );
        return response(200, toSse(events), {
          "content-type": "text/event-stream",
        });
      }
      throw new GatewayFault("INVALID_REQUEST", traceId);
    } catch (error) {
      const fault =
        error instanceof GatewayFault
          ? error
          : new GatewayFault("HOST_UNAVAILABLE", traceId);
      return response(fault.status, fault.contract satisfies GatewayErrorV1);
    }
  }
}
