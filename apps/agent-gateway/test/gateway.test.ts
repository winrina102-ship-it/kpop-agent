import { beforeEach, describe, expect, it } from "vitest";

import type { GatewayEventV1 } from "@kpop-workspace/gateway-contracts";
import {
  FixedWindowRateLimiter,
  GatewayFault,
  GatewayService,
  rejectUnknownAgent,
  type StartRunCommand,
} from "../src/gateway.js";
import {
  FakeAgentHost,
  FakeEventStore,
  FakeWorkspaceAccess,
  ImmediateTimeout,
  RejectingTimeout,
} from "../src/testing/fakes.js";

const event = (cursor: number): GatewayEventV1 => ({
  schemaVersion: "1.0",
  cursor,
  runId: "run-travel",
  type: cursor === 1 ? "run.started" : "run.progress",
  occurredAt: "2026-08-10T00:00:00Z",
  payload: { cursor },
});

describe("GatewayService", () => {
  let now: number;
  let travel: FakeAgentHost;
  let creative: FakeAgentHost;
  let service: GatewayService;

  beforeEach(() => {
    now = 0;
    travel = new FakeAgentHost();
    travel.nextRunId = "run-travel";
    creative = new FakeAgentHost();
    creative.nextRunId = "run-creative";
    service = new GatewayService(
      { "travel-agent": travel, "creative-agent": creative },
      new FakeWorkspaceAccess({ "session-1": "user-1" }),
      new FakeEventStore([event(1), event(2), event(3)]),
      new FixedWindowRateLimiter({ nowMs: () => now }, 2, 1_000),
      new ImmediateTimeout(),
    );
  });

  const command = (
    overrides: Partial<StartRunCommand> = {},
  ): StartRunCommand => ({
    actorId: "user-1",
    sessionId: "session-1",
    agentType: "travel-agent",
    idempotencyKey: "key-1",
    action: { kind: "read-only", input: { prompt: "plan" } },
    traceId: "trace-1",
    ...overrides,
  });

  it("routes only to the explicitly selected Agent host", async () => {
    await expect(service.startRun(command())).resolves.toMatchObject({
      runId: "run-travel",
      replayed: false,
    });
    await expect(
      service.startRun(
        command({ agentType: "creative-agent", idempotencyKey: "key-2" }),
      ),
    ).resolves.toMatchObject({ runId: "run-creative" });
    expect(travel.starts).toHaveLength(1);
    expect(creative.starts).toHaveLength(1);
  });

  it("rejects unknown Agents without invoking any host", async () => {
    await expect(
      service.startRun(command({ agentType: "workspace-agent" })),
    ).rejects.toMatchObject({ contract: rejectUnknownAgent("trace-1") });
    expect(travel.starts).toHaveLength(0);
    expect(creative.starts).toHaveLength(0);
  });

  it("does not reveal whether another user's session exists", async () => {
    await expect(
      service.startRun(command({ actorId: "attacker" })),
    ).rejects.toMatchObject({
      status: 403,
      contract: { error: { code: "FORBIDDEN", retryable: false } },
    });
    expect(travel.starts).toHaveLength(0);
  });

  it("distinguishes a missing session without invoking a host", async () => {
    await expect(
      service.startRun(command({ sessionId: "missing" })),
    ).rejects.toMatchObject({
      status: 404,
      contract: { error: { code: "SESSION_NOT_FOUND" } },
    });
    expect(travel.starts).toHaveLength(0);
  });

  it("rejects an unconfirmed side effect before invoking a host", async () => {
    await expect(
      service.startRun(
        command({ action: { kind: "external-side-effect", input: {} } }),
      ),
    ).rejects.toMatchObject({
      status: 409,
      contract: { error: { code: "CONFIRMATION_REQUIRED" } },
    });
    expect(travel.starts).toHaveLength(0);
  });

  it("starts an explicitly confirmed side effect", async () => {
    await service.startRun(
      command({
        action: { kind: "external-side-effect", confirmed: true, input: {} },
      }),
    );
    expect(travel.starts).toHaveLength(1);
  });

  it("replays an idempotent start without a second host invocation", async () => {
    const first = await service.startRun(command());
    const replay = await service.startRun(command({ traceId: "trace-retry" }));
    expect(first).toMatchObject({ runId: "run-travel", replayed: false });
    expect(replay).toEqual({
      ...first,
      replayed: true,
      traceId: "trace-retry",
    });
    expect(travel.starts).toHaveLength(1);
  });

  it("applies a deterministic per-user fixed-window limit", async () => {
    await service.startRun(command());
    await service.startRun(command({ idempotencyKey: "key-2" }));
    await expect(
      service.startRun(command({ idempotencyKey: "key-3" })),
    ).rejects.toMatchObject({
      status: 429,
      contract: { error: { code: "RATE_LIMITED" } },
    });
    now = 1_000;
    await expect(
      service.startRun(command({ idempotencyKey: "key-4" })),
    ).resolves.toMatchObject({ replayed: false });
  });

  it("maps the timeout boundary to a stable retryable error", async () => {
    const timed = new GatewayService(
      { "travel-agent": travel, "creative-agent": creative },
      new FakeWorkspaceAccess({ "session-1": "user-1" }),
      new FakeEventStore([]),
      new FixedWindowRateLimiter({ nowMs: () => 0 }),
      new RejectingTimeout(),
      25,
    );
    await expect(timed.startRun(command())).rejects.toMatchObject({
      status: 504,
      contract: { error: { code: "HOST_TIMEOUT", retryable: true } },
    });
    expect(travel.starts).toHaveLength(0);
  });

  it("maps host failures without leaking their message and permits retry", async () => {
    travel.startError = new Error("secret provider token");
    await expect(service.startRun(command())).rejects.toMatchObject({
      status: 503,
      message: "Agent host unavailable",
    });
    travel.startError = undefined;
    await expect(service.startRun(command())).resolves.toMatchObject({
      runId: "run-travel",
    });
  });

  it("recovers ordered events strictly after a reconnect cursor", async () => {
    await service.startRun(command());
    await expect(
      service.readEvents("user-1", "run-travel", 1, "trace-2"),
    ).resolves.toEqual([event(2), event(3)]);
  });

  it("rejects invalid cursors and cross-user event reads", async () => {
    await service.startRun(command());
    await expect(
      service.readEvents("user-1", "run-travel", -1, "trace-2"),
    ).rejects.toMatchObject({
      contract: { error: { code: "INVALID_CURSOR" } },
    });
    await expect(
      service.readEvents("attacker", "run-travel", 0, "trace-2"),
    ).rejects.toMatchObject({ contract: { error: { code: "FORBIDDEN" } } });
  });

  it("fails safely when storage returns non-monotonic events", async () => {
    const unordered = new GatewayService(
      { "travel-agent": travel, "creative-agent": creative },
      new FakeWorkspaceAccess({ "session-1": "user-1" }),
      { readAfter: async () => [event(2), event(1)] },
      new FixedWindowRateLimiter({ nowMs: () => 0 }),
      new ImmediateTimeout(),
    );
    await unordered.startRun(command());
    await expect(
      unordered.readEvents("user-1", "run-travel", 0, "trace-2"),
    ).rejects.toMatchObject({
      contract: { error: { code: "EVENT_ORDER_INVALID" } },
    });
  });

  it("propagates cancellation exactly to the host that started the run", async () => {
    await service.startRun(command());
    await service.cancelRun("user-1", "run-travel", "trace-cancel");
    expect(travel.cancellations).toEqual([
      { runId: "run-travel", traceId: "trace-cancel" },
    ]);
    expect(creative.cancellations).toHaveLength(0);
  });

  it("rejects cross-user, missing, and failed cancellation safely", async () => {
    await expect(
      service.cancelRun("user-1", "missing", "trace-cancel"),
    ).rejects.toMatchObject({ contract: { error: { code: "RUN_NOT_FOUND" } } });
    await service.startRun(command());
    await expect(
      service.cancelRun("attacker", "run-travel", "trace-cancel"),
    ).rejects.toMatchObject({ contract: { error: { code: "FORBIDDEN" } } });
    travel.cancelRun = async () => {
      throw new Error("offline");
    };
    await expect(
      service.cancelRun("user-1", "run-travel", "trace-cancel"),
    ).rejects.toMatchObject({
      contract: { error: { code: "HOST_UNAVAILABLE" } },
    });
  });

  it("constructs a stable unknown-agent error contract", () => {
    const fault = new GatewayFault("UNKNOWN_AGENT", "trace-1");
    expect(fault.contract).toEqual({
      schemaVersion: "1.0",
      error: {
        code: "UNKNOWN_AGENT",
        message: "Unknown agent type",
        retryable: false,
        traceId: "trace-1",
      },
    });
  });
});
