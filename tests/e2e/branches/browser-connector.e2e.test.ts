import { describe, expect, it } from "vitest";

import { SecureBrowserConnector } from "../../../packages/connectors/browser/src/index.js";
import {
  FakeBrowserAuditSink,
  FakeBrowserDriver,
  InMemoryBrowserIdempotencyStore,
  InMemoryBrowserSessionStore,
  makeBrowserConfirmation,
} from "../../../packages/connectors/browser/src/testing.js";

describe("codex/browser-connector E2E", () => {
  it("reads an allowlisted page and performs one scoped confirmed write with an audit trail", async () => {
    const now = "2026-08-10T08:00:00Z";
    const scope = {
      userId: "user-1",
      agentId: "travel-agent",
      taskId: "task-1",
      sessionId: "session-1",
    };
    const driver = new FakeBrowserDriver(now);
    driver.queuePage({
      requestedUrl: "https://example.com/start",
      redirects: ["https://login.example.com/continue"],
      title: "Concert",
      text: "Untrusted page content",
    });
    const audit = new FakeBrowserAuditSink();
    const connector = new SecureBrowserConnector({
      allowedDomains: ["example.com", "login.example.com"],
      driver,
      sessions: new InMemoryBrowserSessionStore([scope]),
      idempotency: new InMemoryBrowserIdempotencyStore(),
      audit,
      clock: { now: () => now },
    });

    const page = await connector.read({
      scope,
      url: "https://example.com/start",
    });
    expect(page.finalUrl).toBe("https://login.example.com/continue");
    const params = { selector: "#submit", value: "synthetic" };
    const request = {
      scope,
      action: "click" as const,
      target: "https://example.com/form",
      params,
      idempotencyKey: "click-1",
      confirmation: makeBrowserConfirmation({
        confirmationId: "confirmation-1",
        userId: scope.userId,
        action: "click",
        target: "https://example.com/form",
        params,
        issuedAt: "2026-08-10T07:59:00Z",
        expiresAt: "2026-08-10T08:01:00Z",
      }),
    };

    expect((await connector.perform(request)).status).toBe("completed");
    expect((await connector.perform(request)).status).toBe("completed");
    expect(driver.performCalls).toHaveLength(1);
    expect(
      audit.records.map(({ operation, outcome }) => ({ operation, outcome })),
    ).toEqual([
      { operation: "navigate", outcome: "allowed" },
      { operation: "click", outcome: "allowed" },
      { operation: "click", outcome: "replayed" },
    ]);
  });
});
