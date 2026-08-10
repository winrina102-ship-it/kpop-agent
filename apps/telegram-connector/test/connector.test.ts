import { beforeEach, describe, expect, it } from "vitest";
import {
  DeliveryFault,
  TelegramConnector,
  type AccountBinding,
} from "../src/connector.js";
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
} from "../src/testing/fakes.js";

const binding: AccountBinding = {
  externalUserId: "tg-user-7",
  chatId: "chat-9",
  actorId: "actor-1",
  sessionId: "session-1",
  agentType: "travel-agent",
};

describe("TelegramConnector", () => {
  let accounts: FakeAccounts;
  let updates: FakeUpdates;
  let gateway: FakeGateway;
  let assets: FakeAssets;
  let confirmations: FakeConfirmations;
  let sender: FakeSender;
  let audit: FakeAudit;
  let delay: FakeDelay;
  let logger: FakeLogger;
  let connector: TelegramConnector;

  beforeEach(() => {
    accounts = new FakeAccounts();
    updates = new FakeUpdates();
    gateway = new FakeGateway();
    assets = new FakeAssets();
    confirmations = new FakeConfirmations();
    sender = new FakeSender();
    audit = new FakeAudit();
    delay = new FakeDelay();
    logger = new FakeLogger();
    connector = new TelegramConnector(
      { webhookSecret: "secret-value", maxMessageUnits: 8 },
      {
        accounts,
        updates,
        gateway,
        assets,
        confirmations,
        sender,
        audit,
        delay,
        logger,
      },
    );
  });

  it("rejects invalid token and malformed requests without starting a run or leaking the token", async () => {
    await expect(
      connector.handleWebhook({
        token: "attacker-token",
        body: { update_id: 1 },
      }),
    ).rejects.toMatchObject({ code: "INVALID_WEBHOOK_TOKEN" });
    await expect(
      connector.handleWebhook({
        token: "secret-value",
        body: { update_id: "bad" },
      }),
    ).rejects.toMatchObject({ code: "INVALID_UPDATE" });

    expect(gateway.starts).toHaveLength(0);
    expect(JSON.stringify(logger.entries)).not.toContain("attacker-token");
    expect(JSON.stringify(logger.entries)).not.toContain("secret-value");
  });

  it("requires explicit account binding and audits binding and revocation", async () => {
    await expect(connector.bindAccount(binding, false)).rejects.toMatchObject({
      code: "BINDING_CONFIRMATION_REQUIRED",
    });
    expect(accounts.saved).toHaveLength(0);
    await connector.bindAccount(binding, true);
    await connector.revokeAccount(binding.externalUserId, binding.chatId, true);

    expect(accounts.saved).toEqual([binding]);
    expect(accounts.revoked).toEqual([
      { externalUserId: "tg-user-7", chatId: "chat-9" },
    ]);
    expect(audit.records.map((record) => record.action)).toEqual([
      "telegram.account-bound",
      "telegram.account-revoked",
    ]);
  });

  it("does not overwrite an account that is already bound to another actor", async () => {
    accounts.seed(binding);

    await expect(
      connector.bindAccount({ ...binding, actorId: "actor-attacker" }, true),
    ).rejects.toMatchObject({ code: "BINDING_CONFLICT" });

    expect(accounts.current).toEqual(binding);
    expect(accounts.saved).toHaveLength(0);
  });

  it("does not start a run for an unbound user or unsupported agent selection", async () => {
    const message = update(2, "/agent unknown");
    await expect(
      connector.handleWebhook({ token: "secret-value", body: message }),
    ).rejects.toMatchObject({
      code: "ACCOUNT_NOT_BOUND",
    });
    accounts.seed({ ...binding, agentType: undefined });
    await expect(
      connector.handleWebhook({
        token: "secret-value",
        body: update(3, "/agent unknown"),
      }),
    ).rejects.toMatchObject({ code: "UNKNOWN_AGENT" });
    expect(gateway.starts).toHaveLength(0);
  });

  it("selects an agent and starts a read-only Gateway run", async () => {
    accounts.seed({ ...binding, agentType: undefined });
    await connector.handleWebhook({
      token: "secret-value",
      body: update(4, "/agent creative"),
    });
    await connector.handleWebhook({
      token: "secret-value",
      body: update(5, "make a teaser"),
    });

    expect(accounts.current?.agentType).toBe("creative-agent");
    expect(gateway.starts).toHaveLength(1);
    expect(gateway.starts[0]).toMatchObject({
      actorId: "actor-1",
      request: {
        schemaVersion: "1.0",
        sessionId: "session-1",
        agentType: "creative-agent",
        idempotencyKey: "telegram:update:5",
        action: { kind: "read-only", input: { prompt: "make a teaser" } },
      },
    });
  });

  it("replays the same Update ID and rejects a different payload without duplicate runs", async () => {
    accounts.seed(binding);
    const first = update(6, "plan my trip");
    await connector.handleWebhook({ token: "secret-value", body: first });
    await expect(
      connector.handleWebhook({ token: "secret-value", body: first }),
    ).resolves.toEqual({
      status: "replayed",
    });
    await expect(
      connector.handleWebhook({
        token: "secret-value",
        body: update(6, "different payload"),
      }),
    ).rejects.toMatchObject({ code: "UPDATE_ID_CONFLICT" });
    expect(gateway.starts).toHaveLength(1);
  });

  it.each([
    ["application/pdf", 100, true, "ATTACHMENT_TYPE_NOT_ALLOWED"],
    ["image/jpeg", 20 * 1024 * 1024 + 1, true, "ATTACHMENT_TOO_LARGE"],
    ["image/jpeg", 100, false, "ATTACHMENT_FORBIDDEN"],
  ])(
    "rejects attachment type, size, or permission before upload",
    async (mimeType, sizeBytes, allowed, code) => {
      accounts.seed(binding);
      assets.allowed = allowed;
      await expect(
        connector.handleWebhook({
          token: "secret-value",
          body: attachmentUpdate(10 + sizeBytes, mimeType, sizeBytes),
        }),
      ).rejects.toMatchObject({ code });
      expect(assets.uploads).toHaveLength(0);
    },
  );

  it("uploads an allowed attachment before starting its run", async () => {
    accounts.seed(binding);
    await connector.handleWebhook({
      token: "secret-value",
      body: attachmentUpdate(20, "image/png", 512),
    });

    expect(assets.checks).toEqual([
      { externalUserId: "tg-user-7", fileId: "file-1" },
    ]);
    expect(assets.uploads).toHaveLength(1);
    expect(gateway.starts[0]?.request.action.input).toMatchObject({
      assetId: "asset-1",
    });
  });

  it("binds a confirmation callback to its user, chat, message, and object", async () => {
    accounts.seed(binding);
    confirmations.pending = {
      confirmationId: "confirm-1",
      externalUserId: "tg-user-7",
      chatId: "chat-9",
      messageId: 44,
      actorId: "actor-1",
      sessionId: "session-1",
      agentType: "travel-agent",
      input: { operation: "send itinerary" },
    };
    await expect(
      connector.handleWebhook({
        token: "secret-value",
        body: callbackUpdate(30, "confirm-1", 45),
      }),
    ).rejects.toMatchObject({ code: "CONFIRMATION_MISMATCH" });
    await connector.handleWebhook({
      token: "secret-value",
      body: callbackUpdate(31, "confirm-1", 44),
    });
    await connector.handleWebhook({
      token: "secret-value",
      body: callbackUpdate(32, "confirm-1", 44),
    });

    expect(gateway.starts).toHaveLength(1);
    expect(gateway.starts[0]?.request.idempotencyKey).toBe(
      "telegram:confirmation:confirm-1",
    );
    expect(gateway.starts[0]?.request.action).toEqual({
      kind: "external-side-effect",
      confirmed: true,
      input: { operation: "send itinerary", confirmationId: "confirm-1" },
    });
  });

  it("splits messages deterministically and makes every chunk idempotent", async () => {
    await connector.deliverText({
      chatId: "chat-9",
      text: "123456789ABC",
      idempotencyKey: "delivery-1",
    });
    await connector.deliverText({
      chatId: "chat-9",
      text: "123456789ABC",
      idempotencyKey: "delivery-1",
    });

    expect(sender.deliveries.map((item) => item.text)).toEqual([
      "12345678",
      "9ABC",
    ]);
    expect(sender.deliveries.map((item) => item.idempotencyKey)).toEqual([
      "delivery-1:chunk:1-of-2",
      "delivery-1:chunk:2-of-2",
    ]);
  });

  it.each([
    [new DeliveryFault("rate-limited", 250), [250]],
    [new DeliveryFault("timeout"), []],
  ])(
    "safely retries classified transient send errors",
    async (failure, expectedDelays) => {
      sender.failures.push(failure);
      await connector.deliverText({
        chatId: "chat-9",
        text: "hello",
        idempotencyKey: "retry-1",
      });

      expect(sender.attempts).toHaveLength(2);
      expect(sender.deliveries).toHaveLength(1);
      expect(delay.waits).toEqual(expectedDelays);
    },
  );

  it("does not retry permanent or unknown send errors", async () => {
    sender.failures.push(new DeliveryFault("permanent"));
    await expect(
      connector.deliverText({
        chatId: "chat-9",
        text: "hello",
        idempotencyKey: "bad-1",
      }),
    ).rejects.toMatchObject({ code: "DELIVERY_PERMANENT", retryable: false });
    expect(sender.attempts).toHaveLength(1);

    sender.failures.push(new Error("socket exploded"));
    await expect(
      connector.deliverText({
        chatId: "chat-9",
        text: "hello",
        idempotencyKey: "bad-2",
      }),
    ).rejects.toMatchObject({ code: "DELIVERY_UNKNOWN", retryable: false });
  });

  it("stops retrying a transient delivery after the configured attempt budget", async () => {
    sender.failures.push(
      new DeliveryFault("timeout"),
      new DeliveryFault("timeout"),
      new DeliveryFault("timeout"),
    );

    await expect(
      connector.deliverText({
        chatId: "chat-9",
        text: "hello",
        idempotencyKey: "timeout-1",
      }),
    ).rejects.toMatchObject({ code: "DELIVERY_TIMEOUT", retryable: true });
    expect(sender.attempts).toHaveLength(3);
  });
});

const update = (updateId: number, text: string) => ({
  update_id: updateId,
  message: {
    message_id: 11,
    from: { id: "tg-user-7" },
    chat: { id: "chat-9" },
    text,
  },
});

const attachmentUpdate = (
  updateId: number,
  mimeType: string,
  sizeBytes: number,
) => ({
  update_id: updateId,
  message: {
    message_id: 12,
    from: { id: "tg-user-7" },
    chat: { id: "chat-9" },
    document: { file_id: "file-1", mime_type: mimeType, file_size: sizeBytes },
  },
});

const callbackUpdate = (
  updateId: number,
  confirmationId: string,
  messageId: number,
) => ({
  update_id: updateId,
  callback_query: {
    id: "callback-1",
    from: { id: "tg-user-7" },
    data: `confirm:${confirmationId}`,
    message: { message_id: messageId, chat: { id: "chat-9" } },
  },
});
