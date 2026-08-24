import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { WorkspaceShell } from "../../../apps/web/src/WorkspaceShell.js";
import type { GatewayClient } from "../../../apps/web/src/workspace.js";
import {
  FixedWindowRateLimiter,
  GatewayService,
} from "../../../apps/agent-gateway/src/gateway.js";
import {
  FakeAgentHost,
  FakeEventStore,
  FakeWorkspaceAccess,
  ImmediateTimeout,
} from "../../../apps/agent-gateway/src/testing/fakes.js";

describe("codex/web-workspace-shell E2E", () => {
  it("drives Travel and Creative through the real Gateway while keeping UI sessions isolated", async () => {
    const travel = new FakeAgentHost();
    travel.nextRunId = "travel-run";
    const creative = new FakeAgentHost();
    creative.nextRunId = "creative-run";
    const service = new GatewayService(
      { "travel-agent": travel, "creative-agent": creative },
      new FakeWorkspaceAccess({
        "travel-agent-session": "user-1",
        "creative-agent-session": "user-1",
      }),
      new FakeEventStore([
        {
          schemaVersion: "1.0",
          cursor: 1,
          runId: "travel-run",
          type: "run.completed",
          occurredAt: "2026-08-10T06:00:01Z",
          payload: { message: "Travel ready" },
        },
        {
          schemaVersion: "1.0",
          cursor: 1,
          runId: "creative-run",
          type: "run.completed",
          occurredAt: "2026-08-10T06:00:02Z",
          payload: { message: "Creative ready" },
        },
      ]),
      new FixedWindowRateLimiter({ nowMs: () => 0 }),
      new ImmediateTimeout(),
    );
    let trace = 0;
    const gateway: GatewayClient = {
      startRun: (request) =>
        service.startRun({
          actorId: "user-1",
          sessionId: request.sessionId,
          agentType: request.agentType,
          idempotencyKey: request.idempotencyKey,
          action: request.action,
          traceId: `trace-${String(++trace)}`,
        }),
      readEvents: (runId, cursor) =>
        service.readEvents("user-1", runId, cursor, `trace-${String(++trace)}`),
      cancelRun: (runId) =>
        service.cancelRun("user-1", runId, `trace-${String(++trace)}`),
    };
    let key = 0;
    render(
      <WorkspaceShell
        gateway={gateway}
        createIdempotencyKey={(agent) => `${agent}-${String(++key)}`}
      />,
    );
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("消息"), "Plan trip");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("Travel ready")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Creative" }));
    expect(screen.queryByText("Travel ready")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("消息"), "Create recap");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("Creative ready")).toBeVisible();
    expect(travel.starts).toHaveLength(1);
    expect(creative.starts).toHaveLength(1);
  });
});
