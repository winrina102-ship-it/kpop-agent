import { useRef, useState } from "react";
import {
  gatewaySchemaVersion,
  type GatewayActionV1,
  type GatewayAgentType,
  type GatewayEventV1,
} from "@kpop-workspace/gateway-contracts";
import type { ArtifactSummary, WorkspaceShellProps } from "./workspace.js";
import "./workspace.css";

interface Message {
  readonly id: string;
  readonly author: "user" | "agent";
  readonly text: string;
}

type RunStatus =
  "idle" | "loading" | "running" | "completed" | "cancelled" | "failed";

interface SessionState {
  readonly sessionId: string;
  readonly input: string;
  readonly messages: readonly Message[];
  readonly artifacts: readonly ArtifactSummary[];
  readonly runId?: string;
  readonly cursor: number;
  readonly status: RunStatus;
  readonly error?: string;
  readonly retryable: boolean;
  readonly lastAction?: GatewayActionV1;
}

type Sessions = Record<GatewayAgentType, SessionState>;

const initialSession = (agent: GatewayAgentType): SessionState => ({
  sessionId: `${agent}-session`,
  input: "",
  messages: [],
  artifacts: [],
  cursor: 0,
  status: "idle",
  retryable: false,
});

const initialSessions = (): Sessions => ({
  "travel-agent": initialSession("travel-agent"),
  "creative-agent": initialSession("creative-agent"),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const describeError = (
  error: unknown,
): { text: string; retryable: boolean } => {
  if (!isRecord(error))
    return { text: "连接已中断，请恢复连接。", retryable: true };
  if (
    error.schemaVersion !== undefined &&
    error.schemaVersion !== gatewaySchemaVersion
  ) {
    return { text: "Gateway 版本不兼容，请刷新应用。", retryable: false };
  }
  switch (error.status) {
    case 401:
      return { text: "登录已失效，请重新登录。", retryable: false };
    case 403:
      return { text: "你没有访问此会话的权限。", retryable: false };
    case 409:
      return { text: "操作冲突，请确认后重试。", retryable: true };
    case 429:
      return { text: "请求过于频繁，请稍后重试。", retryable: true };
    default:
      return { text: "连接已中断，请恢复连接。", retryable: true };
  }
};

const readArtifact = (
  payload: Readonly<Record<string, unknown>>,
): ArtifactSummary | undefined => {
  const value = payload.artifact;
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.url !== "string"
  )
    return undefined;
  return { id: value.id, name: value.name, url: value.url };
};

const validateEvents = (
  cursor: number,
  events: readonly GatewayEventV1[],
): readonly GatewayEventV1[] => {
  const unseen = events.filter((item) => item.cursor > cursor);
  for (const item of unseen) {
    if (item.cursor <= cursor) throw new Error("order");
    cursor = item.cursor;
  }
  return unseen;
};

const applyEvents = (
  session: SessionState,
  events: readonly GatewayEventV1[],
): SessionState => {
  let next = session;
  for (const item of events) {
    const message =
      typeof item.payload.message === "string"
        ? item.payload.message
        : undefined;
    const artifact = readArtifact(item.payload);
    next = {
      ...next,
      cursor: item.cursor,
      status:
        item.type === "run.completed"
          ? "completed"
          : item.type === "run.failed"
            ? "failed"
            : item.type === "run.cancelled"
              ? "cancelled"
              : "running",
      messages:
        message === undefined
          ? next.messages
          : [
              ...next.messages,
              {
                id: `${item.runId}:${String(item.cursor)}`,
                author: "agent",
                text: message,
              },
            ],
      artifacts:
        artifact === undefined ||
        next.artifacts.some(({ id }) => id === artifact.id)
          ? next.artifacts
          : [...next.artifacts, artifact],
    };
  }
  return next;
};

export function WorkspaceShell({
  gateway,
  createIdempotencyKey,
}: WorkspaceShellProps) {
  const [active, setActive] = useState<GatewayAgentType>("travel-agent");
  const [sessions, setSessions] = useState<Sessions>(initialSessions);
  const [confirming, setConfirming] = useState(false);
  const [confirmPending, setConfirmPending] = useState(false);
  const sequence = useRef(0);
  const session = sessions[active];

  const update = (
    agent: GatewayAgentType,
    transform: (value: SessionState) => SessionState,
  ) => {
    setSessions((current) => ({
      ...current,
      [agent]: transform(current[agent]),
    }));
  };

  const keyFor = (agent: GatewayAgentType) =>
    createIdempotencyKey?.(agent) ?? `${agent}-${String(++sequence.current)}`;

  const receiveEvents = async (
    agent: GatewayAgentType,
    runId: string,
    cursor: number,
  ) => {
    try {
      const events = await gateway.readEvents(runId, cursor);
      const unseen = validateEvents(cursor, events);
      update(agent, (current) => applyEvents(current, unseen));
    } catch (error) {
      const detail =
        error instanceof Error && error.message === "order"
          ? { text: "事件顺序无效，未应用损坏的数据。", retryable: true }
          : describeError(error);
      update(agent, (current) => ({
        ...current,
        status: "failed",
        error: detail.text,
        retryable: detail.retryable,
      }));
    }
  };

  const start = async (
    agent: GatewayAgentType,
    action: GatewayActionV1,
    appendInput: boolean,
  ) => {
    const current = sessions[agent];
    const input = current.input;
    update(agent, (value) => ({
      ...value,
      input: appendInput ? "" : value.input,
      messages:
        appendInput && input.trim().length > 0
          ? [
              ...value.messages,
              {
                id: `user:${String(++sequence.current)}`,
                author: "user",
                text: input.trim(),
              },
            ]
          : value.messages,
      status: "loading",
      error: undefined,
      retryable: false,
      lastAction: action,
    }));
    try {
      const response = await gateway.startRun({
        schemaVersion: gatewaySchemaVersion,
        sessionId: current.sessionId,
        agentType: agent,
        idempotencyKey: keyFor(agent),
        action,
      });
      update(agent, (value) => ({
        ...value,
        runId: response.runId,
        cursor: 0,
        status: "running",
      }));
      await receiveEvents(agent, response.runId, 0);
    } catch (error) {
      const detail = describeError(error);
      update(agent, (value) => ({
        ...value,
        status: "failed",
        error: detail.text,
        retryable: detail.retryable,
      }));
    }
  };

  const send = async () => {
    if (session.input.trim().length === 0) return;
    await start(
      active,
      { kind: "read-only", input: { message: session.input.trim() } },
      true,
    );
  };

  const confirm = async () => {
    if (confirmPending) return;
    setConfirmPending(true);
    await start(
      active,
      {
        kind: "external-side-effect",
        confirmed: true,
        input: { operation: "share-artifact" },
      },
      false,
    );
    setConfirmPending(false);
    setConfirming(false);
  };

  const cancel = async () => {
    if (session.runId === undefined) return;
    try {
      await gateway.cancelRun(session.runId);
      update(active, (value) => ({ ...value, status: "cancelled" }));
    } catch (error) {
      const detail = describeError(error);
      update(active, (value) => ({
        ...value,
        status: "failed",
        error: detail.text,
        retryable: detail.retryable,
      }));
    }
  };

  const activeRunId = session.runId;
  const retryAction = session.lastAction;

  return (
    <main className="workspace-shell">
      <header>
        <h1>K-pop Workspace</h1>
        <p>当前 Agent：{active === "travel-agent" ? "Travel" : "Creative"}</p>
      </header>
      <div role="tablist" aria-label="选择 Agent">
        {(["travel-agent", "creative-agent"] as const).map((agent) => {
          const label = agent === "travel-agent" ? "Travel" : "Creative";
          return (
            <button
              key={agent}
              role="tab"
              aria-selected={active === agent}
              onClick={() => {
                setActive(agent);
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
      <section
        aria-label={`${active === "travel-agent" ? "Travel" : "Creative"} 会话`}
      >
        <p className="session-id">Session：{session.sessionId}</p>
        <div aria-live="polite" aria-label="运行状态">
          {session.status === "loading"
            ? "正在提交…"
            : `状态：${session.status}`}
        </div>
        {session.error !== undefined && <p role="alert">{session.error}</p>}
        {session.messages.length === 0 ? (
          <p>还没有消息</p>
        ) : (
          <ol>
            {session.messages.map((message) => (
              <li key={message.id}>
                <strong>{message.author === "user" ? "你" : "Agent"}：</strong>
                {message.text}
              </li>
            ))}
          </ol>
        )}
        {session.artifacts.length > 0 && (
          <section aria-label="Artifacts">
            <h2>Artifacts</h2>
            <ul>
              {session.artifacts.map((artifact) => (
                <li key={artifact.id}>
                  <a href={artifact.url}>下载 {artifact.name}</a>
                </li>
              ))}
            </ul>
          </section>
        )}
        <label htmlFor="workspace-message">消息</label>
        <textarea
          id="workspace-message"
          value={session.input}
          disabled={session.status === "loading"}
          onChange={(event) => {
            update(active, (value) => ({
              ...value,
              input: event.target.value,
            }));
          }}
        />
        <div className="actions">
          <button
            type="button"
            disabled={
              session.status === "loading" || session.input.trim().length === 0
            }
            onClick={() => void send()}
          >
            发送
          </button>
          <button
            type="button"
            disabled={session.status === "loading"}
            onClick={() => {
              setConfirming(true);
            }}
          >
            请求外部操作
          </button>
          {activeRunId !== undefined && session.status === "running" && (
            <button type="button" onClick={() => void cancel()}>
              取消运行
            </button>
          )}
          {activeRunId !== undefined && (
            <button
              type="button"
              onClick={() =>
                void receiveEvents(active, activeRunId, session.cursor)
              }
            >
              恢复连接
            </button>
          )}
          {session.retryable && retryAction !== undefined && (
            <button
              type="button"
              onClick={() => void start(active, retryAction, false)}
            >
              重试
            </button>
          )}
        </div>
      </section>
      {confirming && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          className="dialog"
        >
          <h2 id="confirm-title">确认外部操作</h2>
          <p>此操作可能向外部系统共享 Artifact，只有确认后才会执行。</p>
          <button
            type="button"
            disabled={confirmPending}
            onClick={() => void confirm()}
          >
            确认并执行
          </button>
          <button
            type="button"
            disabled={confirmPending}
            onClick={() => {
              setConfirming(false);
            }}
          >
            返回
          </button>
        </div>
      )}
    </main>
  );
}
