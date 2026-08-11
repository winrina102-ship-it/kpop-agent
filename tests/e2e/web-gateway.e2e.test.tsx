import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { WorkspaceShell } from "../../apps/web/src/WorkspaceShell.js";
import type { GatewayClient } from "../../apps/web/src/workspace.js";
import {
  FixedWindowRateLimiter,
  GatewayService,
} from "../../apps/agent-gateway/src/gateway.js";
import {
  FakeAgentHost,
  FakeEventStore,
  FakeWorkspaceAccess,
  ImmediateTimeout,
} from "../../apps/agent-gateway/src/testing/fakes.js";
import type {
  StartRunRequestV1,
  StartRunResponseV1,
} from "../../packages/gateway-contracts/src/index.js";

describe("Web to Gateway end-to-end", () => {
  it("routes explicit agents while preserving two isolated UI sessions", async () => {
    const travelHost = new FakeAgentHost();
    travelHost.nextRunId = "travel-run-1";
    const creativeHost = new FakeAgentHost();
    creativeHost.nextRunId = "creative-run-1";
    const service = new GatewayService(
      {
        "travel-agent": travelHost,
        "creative-agent": creativeHost,
      },
      new FakeWorkspaceAccess({
        "travel-agent-session": "user-1",
        "creative-agent-session": "user-1",
      }),
      new FakeEventStore([
        {
          schemaVersion: "1.0",
          cursor: 1,
          runId: "travel-run-1",
          type: "run.completed",
          occurredAt: "2026-08-10T06:00:01Z",
          payload: {
            message: "首尔攻略完成",
            artifact: {
              id: "trip-1",
              name: "首尔攻略.pdf",
              url: "/artifacts/trip-1",
            },
          },
        },
        {
          schemaVersion: "1.0",
          cursor: 1,
          runId: "creative-run-1",
          type: "run.completed",
          occurredAt: "2026-08-10T06:00:02Z",
          payload: { message: "分镜完成" },
        },
      ]),
      new FixedWindowRateLimiter({ nowMs: () => 1_786_339_200_000 }),
      new ImmediateTimeout(),
    );
    let trace = 0;
    const gateway: GatewayClient = {
      startRun(request: StartRunRequestV1): Promise<StartRunResponseV1> {
        return service.startRun({
          actorId: "user-1",
          sessionId: request.sessionId,
          agentType: request.agentType,
          idempotencyKey: request.idempotencyKey,
          action: request.action,
          traceId: `trace-${String(++trace)}`,
        });
      },
      readEvents: (runId, cursor) =>
        service.readEvents("user-1", runId, cursor, `trace-${String(++trace)}`),
      cancelRun: (runId) =>
        service.cancelRun("user-1", runId, `trace-${String(++trace)}`),
    };
    let key = 0;
    render(
      <WorkspaceShell
        gateway={gateway}
        createIdempotencyKey={(agent) => `${agent}-command-${String(++key)}`}
      />,
    );
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("消息"), "规划首尔演唱会旅行");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("首尔攻略完成")).toBeVisible();
    expect(travelHost.starts).toHaveLength(1);
    expect(creativeHost.starts).toHaveLength(0);

    await user.click(screen.getByRole("tab", { name: "Creative" }));
    expect(screen.getByText("还没有消息")).toBeVisible();
    await user.type(screen.getByLabelText("消息"), "制作旅行分镜");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("分镜完成")).toBeVisible();
    expect(creativeHost.starts).toHaveLength(1);

    await user.click(screen.getByRole("tab", { name: "Travel" }));
    expect(screen.getByText("规划首尔演唱会旅行")).toBeVisible();
    expect(screen.getByText("首尔攻略完成")).toBeVisible();
    expect(screen.queryByText("分镜完成")).not.toBeInTheDocument();
  });
});
