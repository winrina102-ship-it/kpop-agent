import { createHash } from "node:crypto";

export type BrowserActionKind =
  "click" | "input" | "upload" | "send" | "publish" | "book";

export type BrowserOperationKind =
  "navigate" | "snapshot" | "download" | BrowserActionKind;

export type BrowserRisk = "read" | "write";
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface BrowserScope {
  readonly userId: string;
  readonly agentId: string;
  readonly taskId: string;
  readonly sessionId: string;
}

export type BrowserSession = BrowserScope;

export interface PageSnapshot {
  readonly requestedUrl: string;
  readonly finalUrl: string;
  readonly redirectChain: readonly string[];
  readonly title: string;
  readonly text: string;
  readonly observedAt: string;
}

export interface BrowserReadRequest {
  readonly scope: BrowserScope;
  readonly url: string;
}

export interface BrowserActionRequest {
  readonly scope: BrowserScope;
  readonly action: BrowserActionKind;
  readonly target: string;
  readonly params: Readonly<Record<string, JsonValue>>;
  readonly idempotencyKey: string;
  readonly confirmation?: BrowserConfirmation;
}

export interface BrowserConfirmation {
  readonly confirmationId: string;
  readonly userId: string;
  readonly action: BrowserActionKind;
  readonly target: string;
  readonly paramsDigest: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export interface BrowserActionResult {
  readonly actionId: string;
  readonly status: "completed";
  readonly completedAt: string;
}

export interface BrowserReader {
  read(request: BrowserReadRequest): Promise<PageSnapshot>;
}

export interface BrowserAction {
  perform(request: BrowserActionRequest): Promise<BrowserActionResult>;
}

export interface BrowserDriver {
  read(
    request: BrowserReadRequest,
    authorizeNavigation: (url: string) => void,
  ): Promise<PageSnapshot>;
  perform(request: BrowserActionRequest): Promise<BrowserActionResult>;
}

export interface BrowserSessionStore {
  find(sessionId: string): Promise<BrowserSession | undefined>;
}

export interface BrowserAuditRecord {
  readonly occurredAt: string;
  readonly outcome: "allowed" | "denied" | "replayed" | "failed";
  readonly operation: BrowserOperationKind;
  readonly userId: string;
  readonly agentId: string;
  readonly taskId: string;
  readonly sessionId: string;
  readonly target: string;
  readonly confirmationId?: string;
  readonly idempotencyKey?: string;
  readonly errorCode?: BrowserErrorCode;
}

export interface BrowserAuditSink {
  append(record: BrowserAuditRecord): Promise<void>;
}

export interface BrowserClock {
  now(): string;
}

export interface StoredBrowserAction {
  readonly fingerprint: string;
  readonly result: BrowserActionResult;
}

export type BrowserIdempotencyResult =
  | {
      readonly kind: "executed" | "replayed";
      readonly result: BrowserActionResult;
    }
  | { readonly kind: "conflict" };

export interface BrowserIdempotencyStore {
  executeOnce(
    key: string,
    fingerprint: string,
    operation: () => Promise<BrowserActionResult>,
  ): Promise<BrowserIdempotencyResult>;
}

export type BrowserErrorCode =
  | "INVALID_TARGET"
  | "DOMAIN_NOT_ALLOWED"
  | "SESSION_NOT_FOUND"
  | "SESSION_SCOPE_MISMATCH"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_MISMATCH"
  | "CONFIRMATION_EXPIRED"
  | "IDEMPOTENCY_CONFLICT"
  | "DRIVER_FAILURE";

export class BrowserConnectorError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly code: BrowserErrorCode,
    message: string,
    retryable = false,
  ) {
    super(message);
    this.name = "BrowserConnectorError";
    this.retryable = retryable;
  }
}

export interface BrowserConnectorDependencies {
  readonly allowedDomains: readonly string[];
  readonly driver: BrowserDriver;
  readonly sessions: BrowserSessionStore;
  readonly idempotency: BrowserIdempotencyStore;
  readonly audit: BrowserAuditSink;
  readonly clock: BrowserClock;
}

export const classifyBrowserOperation = (
  operation: BrowserOperationKind,
): BrowserRisk =>
  operation === "navigate" ||
  operation === "snapshot" ||
  operation === "download"
    ? "read"
    : "write";

const canonicalJson = (value: JsonValue): string => {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key] ?? null)}`)
    .join(",")}}`;
};

export const summarizeBrowserParams = (
  params: Readonly<Record<string, JsonValue>>,
): string => createHash("sha256").update(canonicalJson(params)).digest("hex");

export class SecureBrowserConnector implements BrowserReader, BrowserAction {
  private readonly allowedDomains: ReadonlySet<string>;

  constructor(private readonly dependencies: BrowserConnectorDependencies) {
    this.allowedDomains = new Set(
      this.dependencies.allowedDomains.map((domain) => domain.toLowerCase()),
    );
  }

  async read(request: BrowserReadRequest): Promise<PageSnapshot> {
    try {
      await this.assertSession(request.scope);
      this.assertAllowedTarget(request.url);
      const snapshot = await this.dependencies.driver.read(request, (url) =>
        this.assertAllowedTarget(url),
      );
      await this.appendAudit(request.scope, {
        operation: "navigate",
        target: request.url,
        outcome: "allowed",
      });
      return snapshot;
    } catch (cause: unknown) {
      const error = this.mapError(cause);
      await this.appendAudit(request.scope, {
        operation: "navigate",
        target: request.url,
        outcome: error.code === "DRIVER_FAILURE" ? "failed" : "denied",
        errorCode: error.code,
      });
      throw error;
    }
  }

  async perform(request: BrowserActionRequest): Promise<BrowserActionResult> {
    try {
      await this.assertSession(request.scope);
      this.assertAllowedTarget(request.target);
      this.assertConfirmation(request);

      const fingerprint = this.actionFingerprint(request);
      const idempotencyResult = await this.dependencies.idempotency.executeOnce(
        request.idempotencyKey,
        fingerprint,
        async () => {
          try {
            return await this.dependencies.driver.perform(request);
          } catch {
            throw new BrowserConnectorError(
              "DRIVER_FAILURE",
              "Browser driver could not complete the action",
              true,
            );
          }
        },
      );
      if (idempotencyResult.kind === "conflict") {
        throw new BrowserConnectorError(
          "IDEMPOTENCY_CONFLICT",
          "Idempotency key is already bound to another browser action",
        );
      }
      await this.appendActionAudit(
        request,
        idempotencyResult.kind === "replayed" ? "replayed" : "allowed",
      );
      return idempotencyResult.result;
    } catch (cause: unknown) {
      const error = this.mapError(cause);
      await this.appendActionAudit(
        request,
        error.code === "DRIVER_FAILURE" ? "failed" : "denied",
        error.code,
      );
      throw error;
    }
  }

  private async assertSession(scope: BrowserScope): Promise<void> {
    const session = await this.dependencies.sessions.find(scope.sessionId);
    if (session === undefined) {
      throw new BrowserConnectorError(
        "SESSION_NOT_FOUND",
        "Browser session was not found",
      );
    }
    if (
      session.userId !== scope.userId ||
      session.agentId !== scope.agentId ||
      session.taskId !== scope.taskId
    ) {
      throw new BrowserConnectorError(
        "SESSION_SCOPE_MISMATCH",
        "Browser session is not available in this user, agent, and task scope",
      );
    }
  }

  private assertAllowedTarget(target: string): void {
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      throw new BrowserConnectorError(
        "INVALID_TARGET",
        "Browser target must be an absolute HTTPS URL",
      );
    }
    if (
      url.protocol !== "https:" ||
      url.username !== "" ||
      url.password !== ""
    ) {
      throw new BrowserConnectorError(
        "INVALID_TARGET",
        "Browser target must be HTTPS and must not contain credentials",
      );
    }
    if (!this.allowedDomains.has(url.hostname.toLowerCase())) {
      throw new BrowserConnectorError(
        "DOMAIN_NOT_ALLOWED",
        "Browser target domain is not allowlisted",
      );
    }
  }

  private assertConfirmation(request: BrowserActionRequest): void {
    const confirmation = request.confirmation;
    if (confirmation === undefined) {
      throw new BrowserConnectorError(
        "CONFIRMATION_REQUIRED",
        "Browser write action requires explicit user confirmation",
      );
    }
    if (
      Date.parse(this.dependencies.clock.now()) >=
      Date.parse(confirmation.expiresAt)
    ) {
      throw new BrowserConnectorError(
        "CONFIRMATION_EXPIRED",
        "Browser action confirmation has expired",
      );
    }
    if (
      confirmation.userId !== request.scope.userId ||
      confirmation.action !== request.action ||
      confirmation.target !== request.target ||
      confirmation.paramsDigest !== summarizeBrowserParams(request.params)
    ) {
      throw new BrowserConnectorError(
        "CONFIRMATION_MISMATCH",
        "Browser action confirmation does not match this request",
      );
    }
  }

  private actionFingerprint(request: BrowserActionRequest): string {
    return createHash("sha256")
      .update(
        canonicalJson({
          userId: request.scope.userId,
          agentId: request.scope.agentId,
          taskId: request.scope.taskId,
          sessionId: request.scope.sessionId,
          action: request.action,
          target: request.target,
          paramsDigest: summarizeBrowserParams(request.params),
        }),
      )
      .digest("hex");
  }

  private mapError(cause: unknown): BrowserConnectorError {
    return cause instanceof BrowserConnectorError
      ? cause
      : new BrowserConnectorError(
          "DRIVER_FAILURE",
          "Browser driver could not complete the request",
          true,
        );
  }

  private async appendActionAudit(
    request: BrowserActionRequest,
    outcome: BrowserAuditRecord["outcome"],
    errorCode?: BrowserErrorCode,
  ): Promise<void> {
    await this.appendAudit(request.scope, {
      operation: request.action,
      target: request.target,
      outcome,
      idempotencyKey: request.idempotencyKey,
      ...(request.confirmation === undefined
        ? {}
        : { confirmationId: request.confirmation.confirmationId }),
      ...(errorCode === undefined ? {} : { errorCode }),
    });
  }

  private async appendAudit(
    scope: BrowserScope,
    details: Omit<
      BrowserAuditRecord,
      "occurredAt" | "userId" | "agentId" | "taskId" | "sessionId"
    >,
  ): Promise<void> {
    await this.dependencies.audit.append({
      occurredAt: this.dependencies.clock.now(),
      userId: scope.userId,
      agentId: scope.agentId,
      taskId: scope.taskId,
      sessionId: scope.sessionId,
      ...details,
    });
  }
}
