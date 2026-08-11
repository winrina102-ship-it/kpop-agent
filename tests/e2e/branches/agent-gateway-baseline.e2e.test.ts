import { describe, expect, it } from "vitest";

import {
  FixedWindowRateLimiter,
  GatewayService,
} from "../../../apps/agent-gateway/src/gateway.js";
import { GatewayHttpAdapter } from "../../../apps/agent-gateway/src/http.js";
import {
  FakeAgentHost,
  FakeEventStore,
  FakeWorkspaceAccess,
  ImmediateTimeout,
} from "../../../apps/agent-gateway/src/testing/fakes.js";

describe("codex/agent-gateway-baseline E2E", () => {
  it("accepts an authenticated HTTP run, routes it once, streams events, and cancels it", async () => {
    const travel = new FakeAgentHost();
    travel.nextRunId = "run-1";
    const service = new GatewayService(
      { "travel-agent": travel, "creative-agent": new FakeAgentHost() },
      new FakeWorkspaceAccess({ "session-1": "user-1" }),
      new FakeEventStore([
        {
          schemaVersion: "1.0",
          cursor: 1,
          runId: "run-1",
          type: "run.completed",
          occurredAt: "2026-08-10T06:00:01Z",
          payload: { message: "Trip ready" },
        },
      ]),
      new FixedWindowRateLimiter({ nowMs: () => 0 }),
      new ImmediateTimeout(),
    );
    const http = new GatewayHttpAdapter(service);
    const request = {
      method: "POST" as const,
      url: "/v1/runs",
      headers: { "x-user-id": "user-1", "x-trace-id": "trace-1" },
      payload: {
        schemaVersion: "1.0",
        sessionId: "session-1",
        agentType: "travel-agent",
        idempotencyKey: "key-1",
        action: { kind: "read-only", input: { prompt: "Plan Seoul" } },
      },
    };

    expect((await http.inject(request)).statusCode).toBe(202);
    expect((await http.inject(request)).json()).toMatchObject({
      runId: "run-1",
      replayed: true,
    });
    const events = await http.inject({
      method: "GET",
      url: "/v1/runs/run-1/events?cursor=0",
      headers: { "x-user-id": "user-1", "x-trace-id": "trace-2" },
    });
    expect(events.body).toContain('data: {"message":"Trip ready"}');
    expect(
      (
        await http.inject({
          method: "DELETE",
          url: "/v1/runs/run-1",
          headers: { "x-user-id": "user-1", "x-trace-id": "trace-3" },
        })
      ).statusCode,
    ).toBe(202);
    expect(travel.starts).toHaveLength(1);
    expect(travel.cancellations).toHaveLength(1);
  });
});
