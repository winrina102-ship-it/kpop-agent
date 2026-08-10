import { beforeEach, describe, expect, it } from "vitest";

import { FixedWindowRateLimiter, GatewayService } from "../src/gateway.js";
import { GatewayHttpAdapter } from "../src/http.js";
import {
  FakeAgentHost,
  FakeEventStore,
  FakeWorkspaceAccess,
  ImmediateTimeout,
} from "../src/testing/fakes.js";

describe("Gateway HTTP/SSE contract", () => {
  let travel: FakeAgentHost;
  let http: GatewayHttpAdapter;

  beforeEach(() => {
    travel = new FakeAgentHost();
    travel.nextRunId = "run-1";
    const gateway = new GatewayService(
      { "travel-agent": travel, "creative-agent": new FakeAgentHost() },
      new FakeWorkspaceAccess({ "session-1": "user-1" }),
      new FakeEventStore([
        {
          schemaVersion: "1.0",
          cursor: 1,
          runId: "run-1",
          type: "run.started",
          occurredAt: "2026-08-10T00:00:00Z",
          payload: { state: "running" },
        },
        {
          schemaVersion: "1.0",
          cursor: 2,
          runId: "run-1",
          type: "run.progress",
          occurredAt: "2026-08-10T00:00:01Z",
          payload: { percent: 25 },
        },
      ]),
      new FixedWindowRateLimiter({ nowMs: () => 0 }),
      new ImmediateTimeout(),
    );
    http = new GatewayHttpAdapter(gateway);
  });

  const start = () =>
    http.inject({
      method: "POST",
      url: "/v1/runs",
      headers: { "x-user-id": "user-1", "x-trace-id": "trace-http" },
      payload: {
        schemaVersion: "1.0",
        sessionId: "session-1",
        agentType: "travel-agent",
        idempotencyKey: "key-1",
        action: { kind: "read-only", input: {} },
      },
    });

  it("starts a run through inject with the public response contract", async () => {
    const result = await start();
    expect(result.statusCode).toBe(202);
    expect(result.json()).toEqual({
      schemaVersion: "1.0",
      runId: "run-1",
      replayed: false,
      traceId: "trace-http",
    });
  });

  it("returns stable errors for invalid input and missing identity", async () => {
    const invalid = await http.inject({
      method: "POST",
      url: "/v1/runs",
      headers: { "x-user-id": "user-1", "x-trace-id": "trace-invalid" },
      payload: {},
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({
      schemaVersion: "1.0",
      error: { code: "INVALID_REQUEST", traceId: "trace-invalid" },
    });
    const unauthenticated = await http.inject({
      method: "POST",
      url: "/v1/runs",
    });
    expect(unauthenticated.statusCode).toBe(403);
  });

  it("serializes ordered SSE and resumes strictly after the cursor", async () => {
    await start();
    const result = await http.inject({
      method: "GET",
      url: "/v1/runs/run-1/events?cursor=1",
      headers: { "x-user-id": "user-1", "x-trace-id": "trace-stream" },
    });
    expect(result.statusCode).toBe(200);
    expect(result.headers["content-type"]).toBe("text/event-stream");
    expect(result.body).toBe(
      'id: 2\nevent: run.progress\ndata: {"percent":25}\n\n',
    );
  });

  it("rejects malformed SSE cursors with a stable error", async () => {
    await start();
    const result = await http.inject({
      method: "GET",
      url: "/v1/runs/run-1/events?cursor=oops",
      headers: { "x-user-id": "user-1", "x-trace-id": "trace-stream" },
    });
    expect(result.statusCode).toBe(400);
    expect(result.json()).toMatchObject({ error: { code: "INVALID_CURSOR" } });
  });

  it("propagates cancellation through the versioned route", async () => {
    await start();
    const result = await http.inject({
      method: "DELETE",
      url: "/v1/runs/run-1",
      headers: { "x-user-id": "user-1", "x-trace-id": "trace-cancel" },
    });
    expect(result.statusCode).toBe(202);
    expect(travel.cancellations).toEqual([
      { runId: "run-1", traceId: "trace-cancel" },
    ]);
  });
});
