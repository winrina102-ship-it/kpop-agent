import {
  fanProfileProjectionSchema,
  type AgentType,
  type BoundedContext,
  type FanProfileProjectionV1,
  type ProfileField,
} from "@kpop-workspace/domain-contracts";

export type JsonValue =
  boolean | null | number | string | JsonValue[] | { [key: string]: JsonValue };

export type ProfileFields = Partial<Record<ProfileField, JsonValue>>;

export interface FanProfileSnapshot {
  readonly profileId: string;
  readonly userId: string;
  readonly ownerAgent: AgentType;
  readonly version: number;
  readonly fields: ProfileFields;
}

export interface ConsentSnapshot {
  readonly consentId: string;
  readonly profileId: string;
  readonly userId: string;
  readonly sourceContext: "identity";
  readonly targetContext: BoundedContext;
  readonly purpose: string;
  readonly fields: readonly ProfileField[];
  readonly grantedAt: string;
  readonly revokedAt?: string;
}

export type IdentityErrorCode =
  | "ACCESS_DENIED"
  | "CONSENT_NOT_FOUND"
  | "CONSENT_REVOKED"
  | "CONSENT_SCOPE_VIOLATION"
  | "IDEMPOTENCY_CONFLICT"
  | "INVALID_COMMAND"
  | "NOT_FOUND"
  | "VERSION_CONFLICT";

export class IdentityError extends Error {
  public constructor(
    public readonly code: IdentityErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "IdentityError";
  }
}

export interface AuditRecord {
  readonly action: string;
  readonly actorAgent: AgentType;
  readonly actorUserId: string;
  readonly idempotencyKey?: string;
  readonly occurredAt: string;
  readonly outcome: "allowed" | "denied";
  readonly resourceId: string;
}

export interface ProfileRepository {
  findById(profileId: string): FanProfileSnapshot | undefined;
  save(profile: FanProfileSnapshot, expectedVersion?: number): void;
}

export interface ConsentRepository {
  findById(consentId: string): ConsentSnapshot | undefined;
  save(consent: ConsentSnapshot): void;
}

export interface AuditPort {
  record(record: AuditRecord): void;
}

export interface IdempotencyEntry {
  readonly fingerprint: string;
  readonly result: unknown;
}

export interface IdempotencyStore {
  find(key: string): IdempotencyEntry | undefined;
  save(key: string, entry: IdempotencyEntry): void;
}

export interface Clock {
  nowUtc(): string;
}

export interface IdGenerator {
  next(): string;
}

const clone = <Value>(value: Value): Value => structuredClone(value);

export class FakeProfileRepository implements ProfileRepository {
  public readonly profiles = new Map<string, FanProfileSnapshot>();
  public saveCount = 0;

  public findById(profileId: string): FanProfileSnapshot | undefined {
    const profile = this.profiles.get(profileId);
    return profile === undefined ? undefined : clone(profile);
  }

  public save(profile: FanProfileSnapshot, expectedVersion?: number): void {
    const current = this.profiles.get(profile.profileId);
    if (
      (expectedVersion === undefined && current !== undefined) ||
      (expectedVersion !== undefined && current?.version !== expectedVersion)
    ) {
      throw new IdentityError("VERSION_CONFLICT", "Profile version changed");
    }
    this.profiles.set(profile.profileId, clone(profile));
    this.saveCount += 1;
  }
}

export class FakeConsentRepository implements ConsentRepository {
  public readonly consents = new Map<string, ConsentSnapshot>();
  public saveCount = 0;

  public findById(consentId: string): ConsentSnapshot | undefined {
    const consent = this.consents.get(consentId);
    return consent === undefined ? undefined : clone(consent);
  }

  public save(consent: ConsentSnapshot): void {
    this.consents.set(consent.consentId, clone(consent));
    this.saveCount += 1;
  }
}

export class FakeAuditPort implements AuditPort {
  public readonly records: AuditRecord[] = [];

  public record(record: AuditRecord): void {
    this.records.push(clone(record));
  }
}

export class FakeIdempotencyStore implements IdempotencyStore {
  public readonly entries = new Map<string, IdempotencyEntry>();

  public find(key: string): IdempotencyEntry | undefined {
    return this.entries.get(key);
  }

  public save(key: string, entry: IdempotencyEntry): void {
    this.entries.set(key, clone(entry));
  }
}

export class FakeClock implements Clock {
  public constructor(public now = "2026-08-06T10:00:00Z") {}

  public nowUtc(): string {
    return this.now;
  }
}

export class FakeIdGenerator implements IdGenerator {
  public constructor(private readonly ids: string[] = []) {}

  public next(): string {
    return this.ids.shift() ?? "generated-id";
  }
}

export interface IdentityServiceDependencies {
  readonly profiles: ProfileRepository;
  readonly consents: ConsentRepository;
  readonly audit: AuditPort;
  readonly idempotency: IdempotencyStore;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

export interface CreateProfileCommand {
  readonly idempotencyKey: string;
  readonly actorUserId: string;
  readonly actorAgent: AgentType;
  readonly fields: ProfileFields;
}

export interface ReadPrivateProfileQuery {
  readonly profileId: string;
  readonly actorUserId: string;
  readonly actorAgent: AgentType;
}

export interface UpdatePreferencesCommand extends ReadPrivateProfileQuery {
  readonly idempotencyKey: string;
  readonly expectedVersion: number;
  readonly changes: ProfileFields;
}

export interface GrantConsentCommand extends ReadPrivateProfileQuery {
  readonly idempotencyKey: string;
  readonly targetContext: BoundedContext;
  readonly purpose: string;
  readonly fields: readonly ProfileField[];
}

export interface RevokeConsentCommand {
  readonly idempotencyKey: string;
  readonly actorUserId: string;
  readonly actorAgent: AgentType;
  readonly consentId: string;
}

export interface ProjectProfileQuery {
  readonly profileId: string;
  readonly consentId: string;
  readonly actorUserId: string;
  readonly targetContext: BoundedContext;
  readonly purpose: string;
  readonly requestedFields: readonly ProfileField[];
  readonly runId: string;
}

const targetAgent = (context: BoundedContext): AgentType => {
  const agents: Record<BoundedContext, AgentType> = {
    connector: "connector-agent",
    creative: "creative-agent",
    "fan-discovery": "fan-discovery-agent",
    gateway: "gateway-agent",
    identity: "identity-agent",
    "information-acquisition": "information-acquisition-agent",
    travel: "travel-agent",
    workspace: "workspace-agent",
  };
  return agents[context];
};

const canonicalize = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalize(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const requireText = (value: string, label: string): void => {
  if (value.trim().length === 0) {
    throw new IdentityError("INVALID_COMMAND", `${label} must not be empty`);
  }
};

const requireFields = (
  fields: readonly ProfileField[],
  label: string,
): void => {
  if (fields.length === 0 || new Set(fields).size !== fields.length) {
    throw new IdentityError(
      "INVALID_COMMAND",
      `${label} must contain unique fields`,
    );
  }
};

export class IdentityFanProfileService {
  public constructor(
    private readonly dependencies: IdentityServiceDependencies,
  ) {}

  public createProfile(command: CreateProfileCommand): FanProfileSnapshot {
    requireText(command.actorUserId, "actorUserId");
    const fieldNames = Object.keys(command.fields) as ProfileField[];
    requireFields(fieldNames, "fields");
    return this.idempotent(
      "profile.created",
      command,
      command.idempotencyKey,
      command.actorUserId,
      command.actorAgent,
      "new-profile",
      () => {
        if (command.actorAgent !== "identity-agent") {
          throw new IdentityError(
            "ACCESS_DENIED",
            "Only the identity Agent may own a profile",
          );
        }
        const profile: FanProfileSnapshot = {
          profileId: this.dependencies.ids.next(),
          userId: command.actorUserId,
          ownerAgent: command.actorAgent,
          version: 1,
          fields: clone(command.fields),
        };
        this.dependencies.profiles.save(profile);
        return profile;
      },
    );
  }

  public readPrivateProfile(
    query: ReadPrivateProfileQuery,
  ): FanProfileSnapshot {
    const profile = this.requireProfile(query.profileId);
    try {
      this.assertOwner(profile, query.actorUserId, query.actorAgent);
      this.audit(
        "profile.read",
        query.actorUserId,
        query.actorAgent,
        query.profileId,
        "allowed",
      );
      return profile;
    } catch (error) {
      this.audit(
        "profile.read",
        query.actorUserId,
        query.actorAgent,
        query.profileId,
        "denied",
      );
      throw error;
    }
  }

  public updatePreferences(
    command: UpdatePreferencesCommand,
  ): FanProfileSnapshot {
    const changedFields = Object.keys(command.changes) as ProfileField[];
    requireFields(changedFields, "changes");
    return this.idempotent(
      "profile.updated",
      command,
      command.idempotencyKey,
      command.actorUserId,
      command.actorAgent,
      command.profileId,
      () => {
        const profile = this.requireProfile(command.profileId);
        this.assertOwner(profile, command.actorUserId, command.actorAgent);
        if (profile.version !== command.expectedVersion) {
          throw new IdentityError(
            "VERSION_CONFLICT",
            "Expected profile version is stale",
          );
        }
        const fields = clone(profile.fields);
        for (const [field, value] of Object.entries(command.changes) as [
          ProfileField,
          JsonValue,
        ][]) {
          if (value === null) {
            Reflect.deleteProperty(fields, field);
          } else {
            fields[field] = clone(value);
          }
        }
        const updated: FanProfileSnapshot = {
          ...profile,
          version: profile.version + 1,
          fields,
        };
        this.dependencies.profiles.save(updated, profile.version);
        return updated;
      },
    );
  }

  public grantConsent(command: GrantConsentCommand): ConsentSnapshot {
    requireText(command.purpose, "purpose");
    requireFields(command.fields, "fields");
    return this.idempotent(
      "consent.granted",
      command,
      command.idempotencyKey,
      command.actorUserId,
      command.actorAgent,
      command.profileId,
      () => {
        const profile = this.requireProfile(command.profileId);
        this.assertOwner(profile, command.actorUserId, command.actorAgent);
        const consent: ConsentSnapshot = {
          consentId: this.dependencies.ids.next(),
          profileId: profile.profileId,
          userId: profile.userId,
          sourceContext: "identity",
          targetContext: command.targetContext,
          purpose: command.purpose,
          fields: [...command.fields],
          grantedAt: this.dependencies.clock.nowUtc(),
        };
        this.dependencies.consents.save(consent);
        return consent;
      },
    );
  }

  public revokeConsent(command: RevokeConsentCommand): ConsentSnapshot {
    return this.idempotent(
      "consent.revoked",
      command,
      command.idempotencyKey,
      command.actorUserId,
      command.actorAgent,
      command.consentId,
      () => {
        const consent = this.requireConsent(command.consentId);
        if (
          consent.userId !== command.actorUserId ||
          command.actorAgent !== "identity-agent"
        ) {
          throw new IdentityError(
            "ACCESS_DENIED",
            "Only the granting user through the identity Agent may revoke",
          );
        }
        const revoked: ConsentSnapshot = {
          ...consent,
          revokedAt: consent.revokedAt ?? this.dependencies.clock.nowUtc(),
        };
        this.dependencies.consents.save(revoked);
        return revoked;
      },
    );
  }

  public projectProfile(query: ProjectProfileQuery): FanProfileProjectionV1 {
    const actorAgent = targetAgent(query.targetContext);
    try {
      requireText(query.purpose, "purpose");
      requireFields(query.requestedFields, "requestedFields");
      const profile = this.requireProfile(query.profileId);
      const consent = this.requireConsent(query.consentId);
      if (
        profile.userId !== query.actorUserId ||
        consent.userId !== query.actorUserId
      ) {
        throw new IdentityError(
          "ACCESS_DENIED",
          "Projection user does not own the profile and consent",
        );
      }
      if (consent.revokedAt !== undefined) {
        throw new IdentityError("CONSENT_REVOKED", "Consent has been revoked");
      }
      if (
        consent.profileId !== profile.profileId ||
        consent.targetContext !== query.targetContext ||
        consent.purpose !== query.purpose
      ) {
        throw new IdentityError(
          "CONSENT_SCOPE_VIOLATION",
          "Consent does not match projection scope",
        );
      }
      const allowed = new Set(consent.fields);
      const fields = query.requestedFields.map((field) => {
        const value = profile.fields[field];
        if (!allowed.has(field) || value === undefined || value === null) {
          throw new IdentityError(
            "CONSENT_SCOPE_VIOLATION",
            `Profile field ${field} is unavailable or outside consent`,
          );
        }
        return { field, value };
      });
      const projection = fanProfileProjectionSchema.parse({
        schemaVersion: "1.0",
        projectionId: this.dependencies.ids.next(),
        subjectUserId: profile.userId,
        producer: "identity-agent",
        runId: query.runId,
        createdAt: this.dependencies.clock.nowUtc(),
        targetContext: query.targetContext,
        fields,
        consent: {
          consentId: consent.consentId,
          grantedBy: consent.userId,
          grantedAt: consent.grantedAt,
          sourceContext: consent.sourceContext,
          targetContext: consent.targetContext,
          artifactIds: [],
          profileFields: [...consent.fields],
          purpose: consent.purpose,
        },
      });
      this.audit(
        "profile.projected",
        query.actorUserId,
        actorAgent,
        query.profileId,
        "allowed",
      );
      return projection;
    } catch (error) {
      this.audit(
        "profile.projected",
        query.actorUserId,
        actorAgent,
        query.profileId,
        "denied",
      );
      throw error;
    }
  }

  private requireProfile(profileId: string): FanProfileSnapshot {
    const profile = this.dependencies.profiles.findById(profileId);
    if (profile === undefined) {
      throw new IdentityError("NOT_FOUND", "Fan profile was not found");
    }
    return profile;
  }

  private requireConsent(consentId: string): ConsentSnapshot {
    const consent = this.dependencies.consents.findById(consentId);
    if (consent === undefined) {
      throw new IdentityError("CONSENT_NOT_FOUND", "Consent was not found");
    }
    return consent;
  }

  private assertOwner(
    profile: FanProfileSnapshot,
    actorUserId: string,
    actorAgent: AgentType,
  ): void {
    if (profile.userId !== actorUserId || profile.ownerAgent !== actorAgent) {
      throw new IdentityError(
        "ACCESS_DENIED",
        "Private fan profile access is restricted to its user and owning Agent",
      );
    }
  }

  private idempotent<Result>(
    action: string,
    command: object,
    key: string,
    actorUserId: string,
    actorAgent: AgentType,
    resourceId: string,
    execute: () => Result,
  ): Result {
    requireText(key, "idempotencyKey");
    const fingerprint = canonicalize({ action, command });
    const existing = this.dependencies.idempotency.find(key);
    if (existing !== undefined) {
      if (existing.fingerprint !== fingerprint) {
        this.audit(action, actorUserId, actorAgent, resourceId, "denied", key);
        throw new IdentityError(
          "IDEMPOTENCY_CONFLICT",
          "Idempotency key was already used for a different command",
        );
      }
      return clone(existing.result) as Result;
    }
    try {
      const result = execute();
      this.dependencies.idempotency.save(key, { fingerprint, result });
      this.audit(action, actorUserId, actorAgent, resourceId, "allowed", key);
      return result;
    } catch (error) {
      this.audit(action, actorUserId, actorAgent, resourceId, "denied", key);
      throw error;
    }
  }

  private audit(
    action: string,
    actorUserId: string,
    actorAgent: AgentType,
    resourceId: string,
    outcome: "allowed" | "denied",
    idempotencyKey?: string,
  ): void {
    this.dependencies.audit.record({
      action,
      actorUserId,
      actorAgent,
      resourceId,
      outcome,
      occurredAt: this.dependencies.clock.nowUtc(),
      ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
    });
  }
}
