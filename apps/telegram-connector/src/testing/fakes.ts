import {
  gatewaySchemaVersion,
  type StartRunRequestV1,
} from "@kpop-workspace/gateway-contracts";
import type { AccountBinding, PendingConfirmation } from "../connector.js";

export class FakeAccounts {
  current: AccountBinding | undefined;
  readonly saved: AccountBinding[] = [];
  readonly revoked: Array<{ externalUserId: string; chatId: string }> = [];
  seed(binding: AccountBinding): void {
    this.current = binding;
  }
  async find(
    externalUserId: string,
    chatId: string,
  ): Promise<AccountBinding | undefined> {
    return this.current?.externalUserId === externalUserId &&
      this.current.chatId === chatId
      ? this.current
      : undefined;
  }
  async save(binding: AccountBinding): Promise<void> {
    this.current = binding;
    this.saved.push(binding);
  }
  async revoke(externalUserId: string, chatId: string): Promise<void> {
    this.current = undefined;
    this.revoked.push({ externalUserId, chatId });
  }
}

export class FakeUpdates {
  readonly claimed = new Map<number, string>();
  readonly completed = new Set<number>();
  async claim(
    updateId: number,
    fingerprint: string,
  ): Promise<"new" | "replay" | "conflict"> {
    const found = this.claimed.get(updateId);
    if (found === undefined) {
      this.claimed.set(updateId, fingerprint);
      return "new";
    }
    return found === fingerprint && this.completed.has(updateId)
      ? "replay"
      : "conflict";
  }
  async complete(updateId: number): Promise<void> {
    this.completed.add(updateId);
  }
  async release(updateId: number): Promise<void> {
    this.claimed.delete(updateId);
    this.completed.delete(updateId);
  }
}

export class FakeGateway {
  readonly starts: Array<{ actorId: string; request: StartRunRequestV1 }> = [];
  private readonly results = new Map<
    string,
    { runId: string; traceId: string }
  >();
  async startRun(actorId: string, request: StartRunRequestV1) {
    const key = `${actorId}:${request.idempotencyKey}`;
    const found = this.results.get(key);
    if (found !== undefined) {
      return {
        schemaVersion: gatewaySchemaVersion,
        ...found,
        replayed: true,
      } as const;
    }
    this.starts.push({ actorId, request });
    const result = {
      runId: `run-${this.starts.length}`,
      traceId: `trace-${this.starts.length}`,
    };
    this.results.set(key, result);
    return {
      schemaVersion: gatewaySchemaVersion,
      ...result,
      replayed: false,
    } as const;
  }
}

export class FakeAssets {
  allowed = true;
  readonly checks: Array<{ externalUserId: string; fileId: string }> = [];
  readonly uploads: unknown[] = [];
  async canAccess(externalUserId: string, fileId: string): Promise<boolean> {
    this.checks.push({ externalUserId, fileId });
    return this.allowed;
  }
  async upload(input: unknown): Promise<{ assetId: string }> {
    this.uploads.push(input);
    return { assetId: "asset-1" };
  }
}

export class FakeConfirmations {
  pending: PendingConfirmation | undefined;
  async find(confirmationId: string): Promise<PendingConfirmation | undefined> {
    return this.pending?.confirmationId === confirmationId
      ? this.pending
      : undefined;
  }
}

export class FakeSender {
  readonly attempts: unknown[] = [];
  readonly deliveries: Array<{
    chatId: string;
    text: string;
    idempotencyKey: string;
  }> = [];
  readonly failures: Error[] = [];
  private readonly completed = new Set<string>();
  async send(input: {
    chatId: string;
    text: string;
    idempotencyKey: string;
  }): Promise<void> {
    this.attempts.push(input);
    if (this.completed.has(input.idempotencyKey)) return;
    const failure = this.failures.shift();
    if (failure !== undefined) throw failure;
    this.completed.add(input.idempotencyKey);
    this.deliveries.push(input);
  }
}

export class FakeAudit {
  readonly records: Array<Record<string, unknown>> = [];
  async record(input: Readonly<Record<string, unknown>>): Promise<void> {
    this.records.push({ ...input });
  }
}

export class FakeDelay {
  readonly waits: number[] = [];
  async wait(milliseconds: number): Promise<void> {
    this.waits.push(milliseconds);
  }
}

export class FakeLogger {
  readonly entries: Array<{
    event: string;
    metadata: Readonly<Record<string, unknown>>;
  }> = [];
  info(event: string, metadata: Readonly<Record<string, unknown>>): void {
    this.entries.push({ event, metadata });
  }
}
