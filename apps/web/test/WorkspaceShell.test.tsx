import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  GatewayEventV1,
  StartRunRequestV1,
  StartRunResponseV1,
} from "@kpop-workspace/gateway-contracts";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceShell } from "../src/WorkspaceShell.js";
import type { GatewayClient } from "../src/workspace.js";

class FakeGatewayError extends Error {
  constructor(
    readonly status: number,
    readonly schemaVersion: string = "1.0",
  ) {
    super(`Gateway error ${String(status)}`);
  }
}

class FakeGateway implements GatewayClient {
  readonly starts: StartRunRequestV1[] = [];
  readonly reads: { runId: string; cursor: number }[] = [];
  readonly cancels: string[] = [];
  events: readonly GatewayEventV1[] = [];
  startError: Error | undefined;

  startRun(request: StartRunRequestV1): Promise<StartRunResponseV1> {
    this.starts.push(request);
    if (this.startError !== undefined) throw this.startError;
    return Promise.resolve({
      schemaVersion: "1.0",
      runId: `run-${request.agentType}`,
      replayed: false,
      traceId: "trace-1",
    });
  }

  readEvents(
    runId: string,
    cursor: number,
  ): Promise<readonly GatewayEventV1[]> {
    this.reads.push({ runId, cursor });
    return Promise.resolve(this.events);
  }

  cancelRun(runId: string): Promise<void> {
    this.cancels.push(runId);
    return Promise.resolve();
  }
}

const event = (
  cursor: number,
  type: GatewayEventV1["type"],
  payload: Record<string, unknown> = {},
): GatewayEventV1 => ({
  schemaVersion: "1.0",
  cursor,
  runId: "run-travel-agent",
  type,
  occurredAt: "2026-08-10T00:00:00Z",
  payload,
});

describe("WorkspaceShell", () => {
  it("keeps Travel and Creative messages and artifacts isolated across switches", async () => {
    const user = userEvent.setup();
    const gateway = new FakeGateway();
    gateway.events = [
      event(1, "run.started"),
      event(2, "run.completed", {
        message: "首尔行程完成",
        artifact: { id: "trip-1", name: "行程.pdf", url: "/artifacts/trip-1" },
      }),
    ];
    render(
      <WorkspaceShell
        gateway={gateway}
        createIdempotencyKey={(agent) => `key-${agent}`}
      />,
    );

    await user.type(screen.getByLabelText("消息"), "规划首尔旅行");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("首尔行程完成")).toBeVisible();
    expect(screen.getByRole("link", { name: "下载 行程.pdf" })).toHaveAttribute(
      "href",
      "/artifacts/trip-1",
    );

    await user.click(screen.getByRole("tab", { name: "Creative" }));
    expect(screen.queryByText("规划首尔旅行")).not.toBeInTheDocument();
    expect(screen.queryByText("行程.pdf")).not.toBeInTheDocument();
    expect(screen.getByText("还没有消息")).toBeVisible();

    gateway.events = [
      event(1, "run.started"),
      event(2, "run.completed", {
        message: "分镜完成",
        artifact: {
          id: "story-1",
          name: "分镜.txt",
          url: "/artifacts/story-1",
        },
      }),
    ];
    await user.type(screen.getByLabelText("消息"), "制作分镜");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("分镜完成")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "Travel" }));
    expect(screen.getByText("规划首尔旅行")).toBeVisible();
    expect(screen.getByText("首尔行程完成")).toBeVisible();
    expect(screen.queryByText("分镜完成")).not.toBeInTheDocument();
  });

  it("resumes ordered events from the cursor without replaying the command", async () => {
    const user = userEvent.setup();
    const gateway = new FakeGateway();
    gateway.events = [
      event(1, "run.started"),
      event(2, "run.progress", { message: "正在查询" }),
    ];
    render(<WorkspaceShell gateway={gateway} />);
    await user.type(screen.getByLabelText("消息"), "查询演出");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("正在查询")).toBeVisible();

    gateway.events = [event(3, "run.completed", { message: "查询完成" })];
    await user.click(screen.getByRole("button", { name: "恢复连接" }));
    expect(await screen.findByText("查询完成")).toBeVisible();
    expect(gateway.reads).toEqual([
      { runId: "run-travel-agent", cursor: 0 },
      { runId: "run-travel-agent", cursor: 2 },
    ]);
    expect(gateway.starts).toHaveLength(1);
  });

  it("ignores an already applied cursor while accepting the following event", async () => {
    const user = userEvent.setup();
    const gateway = new FakeGateway();
    gateway.events = [
      event(1, "run.started"),
      event(2, "run.progress", { message: "准备中" }),
    ];
    render(<WorkspaceShell gateway={gateway} />);
    await user.type(screen.getByLabelText("消息"), "重复游标测试");
    await user.click(screen.getByRole("button", { name: "发送" }));

    gateway.events = [
      event(2, "run.progress", { message: "不应重复" }),
      event(3, "run.completed", { message: "已安全恢复" }),
    ];
    await user.click(screen.getByRole("button", { name: "恢复连接" }));
    expect(await screen.findByText("已安全恢复")).toBeVisible();
    expect(screen.queryByText("不应重复")).not.toBeInTheDocument();
  });

  it("does not submit an external action until confirmation and prevents duplicates", async () => {
    const user = userEvent.setup();
    const gateway = new FakeGateway();
    let resolveStart: ((value: StartRunResponseV1) => void) | undefined;
    gateway.startRun = vi.fn(async (request: StartRunRequestV1) => {
      gateway.starts.push(request);
      return await new Promise<StartRunResponseV1>((resolve) => {
        resolveStart = resolve;
      });
    });
    render(
      <WorkspaceShell
        gateway={gateway}
        createIdempotencyKey={() => "side-effect-key"}
      />,
    );

    await user.click(screen.getByRole("button", { name: "请求外部操作" }));
    const dialog = screen.getByRole("dialog", { name: "确认外部操作" });
    expect(gateway.starts).toHaveLength(0);
    const confirm = within(dialog).getByRole("button", { name: "确认并执行" });
    await user.dblClick(confirm);
    expect(gateway.starts).toHaveLength(1);
    expect(gateway.starts[0]?.action).toMatchObject({
      kind: "external-side-effect",
      confirmed: true,
    });
    expect(confirm).toBeDisabled();
    resolveStart?.({
      schemaVersion: "1.0",
      runId: "run-travel-agent",
      replayed: false,
      traceId: "trace-1",
    });
  });

  it("cancels the active run and retries an explicitly failed command", async () => {
    const user = userEvent.setup();
    const gateway = new FakeGateway();
    gateway.events = [event(1, "run.started")];
    render(<WorkspaceShell gateway={gateway} />);
    await user.type(screen.getByLabelText("消息"), "规划行程");
    await user.click(screen.getByRole("button", { name: "发送" }));
    await user.click(await screen.findByRole("button", { name: "取消运行" }));
    expect(gateway.cancels).toEqual(["run-travel-agent"]);

    gateway.startError = new FakeGatewayError(429);
    await user.type(screen.getByLabelText("消息"), "再规划一次");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("请求过于频繁，请稍后重试。")).toBeVisible();
    gateway.startError = undefined;
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(gateway.starts).toHaveLength(3);
  });

  it.each([
    [401, "登录已失效，请重新登录。"],
    [403, "你没有访问此会话的权限。"],
    [409, "操作冲突，请确认后重试。"],
    [429, "请求过于频繁，请稍后重试。"],
  ])("renders actionable %s errors", async (status, copy) => {
    const user = userEvent.setup();
    const gateway = new FakeGateway();
    gateway.startError = new FakeGatewayError(status);
    render(<WorkspaceShell gateway={gateway} />);
    await user.type(screen.getByLabelText("消息"), "测试错误");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(copy);
  });

  it("shows version and event-order failures without applying corrupt events", async () => {
    const user = userEvent.setup();
    const gateway = new FakeGateway();
    gateway.events = [
      event(2, "run.progress", { message: "第二步" }),
      event(1, "run.completed", { message: "坏事件" }),
    ];
    const first = render(<WorkspaceShell gateway={gateway} />);
    await user.type(screen.getByLabelText("消息"), "顺序测试");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("事件顺序无效");
    expect(screen.queryByText("坏事件")).not.toBeInTheDocument();
    first.unmount();

    const incompatible = new FakeGateway();
    incompatible.startError = new FakeGatewayError(400, "2.0");
    render(<WorkspaceShell gateway={incompatible} />);
    await user.type(screen.getByLabelText("消息"), "版本测试");
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(
      await screen.findByText("Gateway 版本不兼容，请刷新应用。"),
    ).toBeVisible();
  });
});
