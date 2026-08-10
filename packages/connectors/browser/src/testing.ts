import type {
  BrowserActionRequest,
  BrowserActionResult,
  BrowserAuditRecord,
  BrowserAuditSink,
  BrowserConfirmation,
  BrowserDriver,
  BrowserIdempotencyStore,
  BrowserIdempotencyResult,
  BrowserReadRequest,
  BrowserSession,
  BrowserSessionStore,
  JsonValue,
  PageSnapshot,
  StoredBrowserAction,
} from "./index.js";
import { summarizeBrowserParams } from "./index.js";

interface QueuedPage {
  readonly requestedUrl: string;
  readonly redirects: readonly string[];
  readonly title: string;
  readonly text: string;
}

export class FakeBrowserDriver implements BrowserDriver {
  readonly readCalls: BrowserReadRequest[] = [];
  readonly performCalls: BrowserActionRequest[] = [];
  readonly followedUrls: string[] = [];
  failNextAction = false;
  private readonly pages: QueuedPage[] = [];
  private nextActionId = 1;

  constructor(private readonly timestamp: string) {}

  queuePage(page: QueuedPage): void {
    this.pages.push(page);
  }

  async read(
    request: BrowserReadRequest,
    authorizeNavigation: (url: string) => void,
  ): Promise<PageSnapshot> {
    this.readCalls.push(request);
    const page = this.pages.shift() ?? {
      requestedUrl: request.url,
      redirects: [],
      title: "Synthetic page",
      text: "Synthetic content",
    };
    const chain = [page.requestedUrl, ...page.redirects];
    for (const url of chain) {
      authorizeNavigation(url);
      this.followedUrls.push(url);
    }
    return {
      requestedUrl: page.requestedUrl,
      finalUrl: chain.at(-1) ?? page.requestedUrl,
      redirectChain: page.redirects,
      title: page.title,
      text: page.text,
      observedAt: this.timestamp,
    };
  }

  async perform(request: BrowserActionRequest): Promise<BrowserActionResult> {
    this.performCalls.push(request);
    if (this.failNextAction) {
      this.failNextAction = false;
      throw new Error("synthetic driver timeout");
    }
    return {
      actionId: `action-${this.nextActionId++}`,
      status: "completed",
      completedAt: this.timestamp,
    };
  }
}

export class InMemoryBrowserSessionStore implements BrowserSessionStore {
  private readonly sessions = new Map<string, BrowserSession>();

  constructor(sessions: readonly BrowserSession[] = []) {
    for (const session of sessions)
      this.sessions.set(session.sessionId, session);
  }

  async find(sessionId: string): Promise<BrowserSession | undefined> {
    return this.sessions.get(sessionId);
  }
}

export class InMemoryBrowserIdempotencyStore implements BrowserIdempotencyStore {
  private readonly entries = new Map<string, StoredBrowserAction>();
  private readonly pending = new Map<
    string,
    {
      readonly fingerprint: string;
      readonly result: Promise<BrowserActionResult>;
    }
  >();

  async executeOnce(
    key: string,
    fingerprint: string,
    operation: () => Promise<BrowserActionResult>,
  ): Promise<BrowserIdempotencyResult> {
    const stored = this.entries.get(key);
    if (stored !== undefined) {
      return stored.fingerprint === fingerprint
        ? { kind: "replayed", result: stored.result }
        : { kind: "conflict" };
    }
    const pending = this.pending.get(key);
    if (pending !== undefined) {
      if (pending.fingerprint !== fingerprint) return { kind: "conflict" };
      return { kind: "replayed", result: await pending.result };
    }

    const resultPromise = operation();
    this.pending.set(key, { fingerprint, result: resultPromise });
    try {
      const result = await resultPromise;
      this.entries.set(key, { fingerprint, result });
      return { kind: "executed", result };
    } finally {
      this.pending.delete(key);
    }
  }
}

export class FakeBrowserAuditSink implements BrowserAuditSink {
  readonly records: BrowserAuditRecord[] = [];

  async append(record: BrowserAuditRecord): Promise<void> {
    this.records.push(record);
  }
}

export const makeBrowserConfirmation = (input: {
  readonly confirmationId: string;
  readonly userId: string;
  readonly action: BrowserConfirmation["action"];
  readonly target: string;
  readonly params: Readonly<Record<string, JsonValue>>;
  readonly issuedAt: string;
  readonly expiresAt: string;
}): BrowserConfirmation => ({
  confirmationId: input.confirmationId,
  userId: input.userId,
  action: input.action,
  target: input.target,
  paramsDigest: summarizeBrowserParams(input.params),
  issuedAt: input.issuedAt,
  expiresAt: input.expiresAt,
});
