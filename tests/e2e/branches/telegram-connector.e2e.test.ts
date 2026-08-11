import { describe, expect, it } from "vitest";

import { TelegramConnector } from "../../../apps/telegram-connector/src/connector.js";
import {
  FakeAccounts,
  FakeAssets,
  FakeAudit,
  FakeConfirmations,
  FakeDelay,
  FakeGateway,
  FakeLogger,
  FakeSender,
  FakeUpdates,
} from "../../../apps/telegram-connector/src/testing/fakes.js";

describe("codex/telegram-connector E2E", () => {
  it("accepts an authenticated update, invokes Gateway once, and delivers an idempotent reply", async () => {
    const accounts = new FakeAccounts();
    accounts.seed({
      externalUserId: "tg-user-7",
      chatId: "chat-9",
      actorId: "actor-1",
      sessionId: "session-1",
      agentType: "travel-agent",
    });
    const gateway = new FakeGateway();
    const sender = new FakeSender();
    const connector = new TelegramConnector(
      { webhookSecret: "secret", maxMessageUnits: 100 },
      {
        accounts,
        updates: new FakeUpdates(),
        gateway,
        assets: new FakeAssets(),
        confirmations: new FakeConfirmations(),
        sender,
        audit: new FakeAudit(),
        delay: new FakeDelay(),
        logger: new FakeLogger(),
      },
    );
    const update = {
      update_id: 42,
      message: {
        message_id: 11,
        from: { id: "tg-user-7" },
        chat: { id: "chat-9" },
        text: "plan my concert trip",
      },
    };

    expect(
      await connector.handleWebhook({ token: "secret", body: update }),
    ).toEqual({ status: "processed" });
    expect(
      await connector.handleWebhook({ token: "secret", body: update }),
    ).toEqual({ status: "replayed" });
    expect(gateway.starts).toHaveLength(1);
    expect(gateway.starts[0]).toMatchObject({
      actorId: "actor-1",
      request: {
        agentType: "travel-agent",
        idempotencyKey: "telegram:update:42",
        action: {
          kind: "read-only",
          input: { prompt: "plan my concert trip" },
        },
      },
    });

    await connector.deliverText({
      chatId: "chat-9",
      text: "Trip ready",
      idempotencyKey: "reply-42",
    });
    await connector.deliverText({
      chatId: "chat-9",
      text: "Trip ready",
      idempotencyKey: "reply-42",
    });
    expect(sender.deliveries).toHaveLength(1);
  });
});
