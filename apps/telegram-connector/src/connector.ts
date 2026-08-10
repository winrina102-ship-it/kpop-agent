import type {
  GatewayAgentType,
  StartRunRequestV1,
  StartRunResponseV1,
} from "@kpop-workspace/gateway-contracts";

export interface AccountBinding {
  readonly externalUserId: string;
  readonly chatId: string;
  readonly actorId: string;
  readonly sessionId: string;
  readonly agentType: GatewayAgentType | undefined;
}

export interface PendingConfirmation {
  readonly confirmationId: string;
  readonly externalUserId: string;
  readonly chatId: string;
  readonly messageId: number;
  readonly actorId: string;
  readonly sessionId: string;
  readonly agentType: GatewayAgentType;
  readonly input: Readonly<Record<string, unknown>>;
}

export interface TelegramPorts {
  readonly accounts: {
    find(
      externalUserId: string,
      chatId: string,
    ): Promise<AccountBinding | undefined>;
    save(binding: AccountBinding): Promise<void>;
    revoke(externalUserId: string, chatId: string): Promise<void>;
  };
  readonly updates: {
    claim(
      updateId: number,
      fingerprint: string,
    ): Promise<"new" | "replay" | "conflict">;
    complete(updateId: number): Promise<void>;
    release(updateId: number): Promise<void>;
  };
  readonly gateway: {
    startRun(
      actorId: string,
      request: StartRunRequestV1,
    ): Promise<StartRunResponseV1>;
  };
  readonly assets: {
    canAccess(externalUserId: string, fileId: string): Promise<boolean>;
    upload(input: {
      readonly actorId: string;
      readonly fileId: string;
      readonly mimeType: string;
      readonly sizeBytes: number;
      readonly idempotencyKey: string;
    }): Promise<{ readonly assetId: string }>;
  };
  readonly confirmations: {
    find(confirmationId: string): Promise<PendingConfirmation | undefined>;
  };
  readonly sender: {
    send(input: {
      readonly chatId: string;
      readonly text: string;
      readonly idempotencyKey: string;
    }): Promise<void>;
  };
  readonly audit: {
    record(input: Readonly<Record<string, unknown>>): Promise<void>;
  };
  readonly delay: { wait(milliseconds: number): Promise<void> };
  readonly logger: {
    info(event: string, metadata: Readonly<Record<string, unknown>>): void;
  };
}

export interface TelegramConnectorOptions {
  readonly webhookSecret: string;
  readonly maxMessageUnits?: number;
  readonly maxAttachmentBytes?: number;
  readonly maxSendAttempts?: number;
}

export class ConnectorFault extends Error {
  constructor(
    readonly code: string,
    readonly retryable = false,
  ) {
    super(code);
    this.name = "ConnectorFault";
  }
}

export class DeliveryFault extends Error {
  constructor(
    readonly kind: "rate-limited" | "timeout" | "permanent" | "unknown",
    readonly retryAfterMs?: number,
  ) {
    super(kind);
    this.name = "DeliveryFault";
  }
}

export class TelegramConnector {
  constructor(
    private readonly options: TelegramConnectorOptions,
    private readonly ports: TelegramPorts,
  ) {}

  acceptsWebhook(token: string): boolean {
    const expected = this.options.webhookSecret;
    if (token.length !== expected.length || token.length === 0) return false;
    let difference = 0;
    for (let index = 0; index < token.length; index += 1) {
      difference |= token.charCodeAt(index) ^ expected.charCodeAt(index);
    }
    return difference === 0;
  }

  async bindAccount(
    binding: AccountBinding,
    confirmed: boolean,
  ): Promise<void> {
    if (!confirmed) throw new ConnectorFault("BINDING_CONFIRMATION_REQUIRED");
    const existing = await this.ports.accounts.find(
      binding.externalUserId,
      binding.chatId,
    );
    if (existing !== undefined && existing.actorId !== binding.actorId) {
      throw new ConnectorFault("BINDING_CONFLICT");
    }
    await this.ports.accounts.save(binding);
    await this.ports.audit.record({
      action: "telegram.account-bound",
      actorId: binding.actorId,
      externalUserId: binding.externalUserId,
      chatId: binding.chatId,
    });
  }

  async revokeAccount(
    externalUserId: string,
    chatId: string,
    confirmed: boolean,
  ): Promise<void> {
    if (!confirmed)
      throw new ConnectorFault("REVOCATION_CONFIRMATION_REQUIRED");
    const binding = await this.ports.accounts.find(externalUserId, chatId);
    if (binding === undefined) throw new ConnectorFault("ACCOUNT_NOT_BOUND");
    await this.ports.accounts.revoke(externalUserId, chatId);
    await this.ports.audit.record({
      action: "telegram.account-revoked",
      actorId: binding.actorId,
      externalUserId,
      chatId,
    });
  }

  async handleWebhook(request: {
    readonly token: string;
    readonly body: unknown;
  }): Promise<{ readonly status: "processed" | "replayed" }> {
    if (!this.acceptsWebhook(request.token)) {
      this.ports.logger.info("telegram.webhook-rejected", {
        reason: "invalid-token",
      });
      throw new ConnectorFault("INVALID_WEBHOOK_TOKEN");
    }
    const update = parseUpdate(request.body);
    const fingerprint = stableStringify(request.body);
    const claim = await this.ports.updates.claim(update.updateId, fingerprint);
    if (claim === "replay") return { status: "replayed" };
    if (claim === "conflict") throw new ConnectorFault("UPDATE_ID_CONFLICT");

    try {
      if (update.kind === "message") await this.handleMessage(update);
      else await this.handleCallback(update);
      await this.ports.updates.complete(update.updateId);
      this.ports.logger.info("telegram.webhook-processed", {
        updateId: update.updateId,
      });
      return { status: "processed" };
    } catch (error) {
      await this.ports.updates.release(update.updateId);
      throw error;
    }
  }

  async deliverText(input: {
    readonly chatId: string;
    readonly text: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const chunks = splitMessage(
      input.text,
      this.options.maxMessageUnits ?? 4_096,
    );
    for (const [index, text] of chunks.entries()) {
      const idempotencyKey = `${input.idempotencyKey}:chunk:${index + 1}-of-${chunks.length}`;
      await this.sendWithRetry({ chatId: input.chatId, text, idempotencyKey });
    }
  }

  private async handleMessage(update: MessageUpdate): Promise<void> {
    const binding = await this.requireBinding(
      update.externalUserId,
      update.chatId,
    );
    if (update.text?.startsWith("/agent ") === true) {
      const requested = update.text.slice("/agent ".length).trim();
      const agentType =
        requested === "travel"
          ? "travel-agent"
          : requested === "creative"
            ? "creative-agent"
            : undefined;
      if (agentType === undefined) throw new ConnectorFault("UNKNOWN_AGENT");
      await this.ports.accounts.save({ ...binding, agentType });
      await this.ports.audit.record({
        action: "telegram.agent-selected",
        actorId: binding.actorId,
        agentType,
      });
      return;
    }
    if (binding.agentType === undefined)
      throw new ConnectorFault("AGENT_NOT_SELECTED");

    let input: Readonly<Record<string, unknown>>;
    if (update.attachment !== undefined) {
      const attachment = update.attachment;
      const allowedTypes = new Set(["image/jpeg", "image/png", "video/mp4"]);
      if (!allowedTypes.has(attachment.mimeType)) {
        throw new ConnectorFault("ATTACHMENT_TYPE_NOT_ALLOWED");
      }
      if (
        attachment.sizeBytes >
        (this.options.maxAttachmentBytes ?? 20 * 1024 * 1024)
      ) {
        throw new ConnectorFault("ATTACHMENT_TOO_LARGE");
      }
      const allowed = await this.ports.assets.canAccess(
        update.externalUserId,
        attachment.fileId,
      );
      if (!allowed) throw new ConnectorFault("ATTACHMENT_FORBIDDEN");
      const uploaded = await this.ports.assets.upload({
        actorId: binding.actorId,
        fileId: attachment.fileId,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        idempotencyKey: `telegram:update:${update.updateId}:asset`,
      });
      await this.ports.audit.record({
        action: "telegram.attachment-uploaded",
        actorId: binding.actorId,
        assetId: uploaded.assetId,
        updateId: update.updateId,
      });
      input = { assetId: uploaded.assetId };
    } else {
      if (update.text === undefined || update.text.trim().length === 0) {
        throw new ConnectorFault("INVALID_UPDATE");
      }
      input = { prompt: update.text };
    }
    await this.startGatewayRun(binding, update.updateId, "read-only", input);
  }

  private async handleCallback(update: CallbackUpdate): Promise<void> {
    const binding = await this.requireBinding(
      update.externalUserId,
      update.chatId,
    );
    const confirmation = await this.ports.confirmations.find(
      update.confirmationId,
    );
    if (
      confirmation === undefined ||
      confirmation.externalUserId !== update.externalUserId ||
      confirmation.chatId !== update.chatId ||
      confirmation.messageId !== update.messageId ||
      confirmation.actorId !== binding.actorId ||
      confirmation.sessionId !== binding.sessionId
    ) {
      throw new ConnectorFault("CONFIRMATION_MISMATCH");
    }
    await this.startGatewayRun(
      {
        ...binding,
        sessionId: confirmation.sessionId,
        agentType: confirmation.agentType,
      },
      update.updateId,
      "external-side-effect",
      { ...confirmation.input, confirmationId: confirmation.confirmationId },
      `telegram:confirmation:${confirmation.confirmationId}`,
    );
  }

  private async requireBinding(
    externalUserId: string,
    chatId: string,
  ): Promise<AccountBinding> {
    const binding = await this.ports.accounts.find(externalUserId, chatId);
    if (binding === undefined) throw new ConnectorFault("ACCOUNT_NOT_BOUND");
    return binding;
  }

  private async startGatewayRun(
    binding: AccountBinding,
    updateId: number,
    kind: "read-only" | "external-side-effect",
    input: Readonly<Record<string, unknown>>,
    idempotencyKey = `telegram:update:${updateId}`,
  ): Promise<void> {
    if (binding.agentType === undefined)
      throw new ConnectorFault("AGENT_NOT_SELECTED");
    const request: StartRunRequestV1 = {
      schemaVersion: "1.0",
      sessionId: binding.sessionId,
      agentType: binding.agentType,
      idempotencyKey,
      action:
        kind === "external-side-effect"
          ? { kind, confirmed: true, input }
          : { kind, input },
    };
    const result = await this.ports.gateway.startRun(binding.actorId, request);
    await this.ports.audit.record({
      action: "telegram.gateway-run-started",
      actorId: binding.actorId,
      runId: result.runId,
      updateId,
    });
  }

  private async sendWithRetry(input: {
    readonly chatId: string;
    readonly text: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const limit = this.options.maxSendAttempts ?? 3;
    for (let attempt = 1; attempt <= limit; attempt += 1) {
      try {
        await this.ports.sender.send(input);
        await this.ports.audit.record({
          action: "telegram.message-sent",
          chatId: input.chatId,
          idempotencyKey: input.idempotencyKey,
        });
        return;
      } catch (error) {
        const transient =
          error instanceof DeliveryFault &&
          (error.kind === "rate-limited" || error.kind === "timeout");
        if (!transient || attempt === limit) {
          const suffix =
            error instanceof DeliveryFault
              ? error.kind.replace("-", "_").toUpperCase()
              : "UNKNOWN";
          throw new ConnectorFault(`DELIVERY_${suffix}`, transient);
        }
        if (error.kind === "rate-limited" && error.retryAfterMs !== undefined) {
          await this.ports.delay.wait(error.retryAfterMs);
        }
      }
    }
  }
}

interface Attachment {
  readonly fileId: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}

interface MessageUpdate {
  readonly kind: "message";
  readonly updateId: number;
  readonly externalUserId: string;
  readonly chatId: string;
  readonly messageId: number;
  readonly text?: string;
  readonly attachment?: Attachment;
}

interface CallbackUpdate {
  readonly kind: "callback";
  readonly updateId: number;
  readonly externalUserId: string;
  readonly chatId: string;
  readonly messageId: number;
  readonly confirmationId: string;
}

type ParsedUpdate = MessageUpdate | CallbackUpdate;

const parseUpdate = (body: unknown): ParsedUpdate => {
  const root = record(body);
  const updateId = safeInteger(root?.update_id);
  if (root === undefined || updateId === undefined || updateId < 0) {
    throw new ConnectorFault("INVALID_UPDATE");
  }
  const message = record(root.message);
  if (message !== undefined) {
    const from = record(message.from);
    const chat = record(message.chat);
    const externalUserId = scalarId(from?.id);
    const chatId = scalarId(chat?.id);
    const messageId = safeInteger(message.message_id);
    if (
      externalUserId === undefined ||
      chatId === undefined ||
      messageId === undefined
    ) {
      throw new ConnectorFault("INVALID_UPDATE");
    }
    const text = typeof message.text === "string" ? message.text : undefined;
    const document = record(message.document);
    const attachment =
      document === undefined ? undefined : parseAttachment(document);
    if (text === undefined && attachment === undefined)
      throw new ConnectorFault("INVALID_UPDATE");
    return {
      kind: "message",
      updateId,
      externalUserId,
      chatId,
      messageId,
      ...(text === undefined ? {} : { text }),
      ...(attachment === undefined ? {} : { attachment }),
    };
  }
  const callback = record(root.callback_query);
  const from = record(callback?.from);
  const callbackMessage = record(callback?.message);
  const chat = record(callbackMessage?.chat);
  const externalUserId = scalarId(from?.id);
  const chatId = scalarId(chat?.id);
  const messageId = safeInteger(callbackMessage?.message_id);
  const data = callback?.data;
  if (
    callback === undefined ||
    externalUserId === undefined ||
    chatId === undefined ||
    messageId === undefined ||
    typeof data !== "string" ||
    !data.startsWith("confirm:") ||
    data.length <= "confirm:".length
  ) {
    throw new ConnectorFault("INVALID_UPDATE");
  }
  return {
    kind: "callback",
    updateId,
    externalUserId,
    chatId,
    messageId,
    confirmationId: data.slice("confirm:".length),
  };
};

const parseAttachment = (
  value: Record<string, unknown>,
): Attachment | undefined => {
  const fileId = value.file_id;
  const mimeType = value.mime_type;
  const sizeBytes = safeInteger(value.file_size);
  return typeof fileId === "string" &&
    typeof mimeType === "string" &&
    sizeBytes !== undefined &&
    sizeBytes >= 0
    ? { fileId, mimeType, sizeBytes }
    : undefined;
};

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const safeInteger = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : undefined;

const scalarId = (value: unknown): string | undefined =>
  typeof value === "string" || typeof value === "number"
    ? String(value)
    : undefined;

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const object = record(value);
  if (object !== undefined) {
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
};

export const splitMessage = (
  text: string,
  maxUnits = 4_096,
): readonly string[] => {
  if (!Number.isSafeInteger(maxUnits) || maxUnits < 1)
    throw new ConnectorFault("INVALID_MESSAGE_LIMIT");
  if (text.length === 0) throw new ConnectorFault("EMPTY_MESSAGE");
  const chunks: string[] = [];
  let offset = 0;
  while (offset < text.length) {
    let end = Math.min(offset + maxUnits, text.length);
    if (end < text.length) {
      const previous = text.charCodeAt(end - 1);
      if (previous >= 0xd800 && previous <= 0xdbff) end -= 1;
    }
    if (end === offset) end = Math.min(offset + 2, text.length);
    chunks.push(text.slice(offset, end));
    offset = end;
  }
  return chunks;
};
