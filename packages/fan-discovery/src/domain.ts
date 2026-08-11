import type {
  EvidenceV1,
  VerificationStatus,
} from "@kpop-workspace/domain-contracts";

export type PerformerKind = "artist" | "group";

export interface Performer {
  readonly id: string;
  readonly kind: PerformerKind;
  readonly canonicalName: string;
}

export interface Member {
  readonly id: string;
  readonly canonicalName: string;
  readonly groupId: string;
}

export const normalizeIdentity = (value: string): string =>
  value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();

export class ArtistCatalog {
  readonly #performers = new Map<string, Performer>();
  readonly #aliases = new Map<string, string>();
  readonly #members = new Map<string, Member>();

  registerPerformer(
    input: Performer & { readonly aliases?: readonly string[] },
  ): void {
    if (this.#performers.has(input.id)) {
      throw new Error(`performer ${input.id} is already registered`);
    }
    this.#claimAliases(input.id, [
      input.canonicalName,
      ...(input.aliases ?? []),
    ]);
    this.#performers.set(input.id, {
      id: input.id,
      kind: input.kind,
      canonicalName: input.canonicalName,
    });
  }

  registerMember(
    input: Member & { readonly aliases?: readonly string[] },
  ): void {
    const group = this.#performers.get(input.groupId);
    if (group?.kind !== "group") {
      throw new Error(`group ${input.groupId} is not registered`);
    }
    if (this.#members.has(input.id)) {
      throw new Error(`member ${input.id} is already registered`);
    }
    this.#claimAliases(input.id, [
      input.canonicalName,
      ...(input.aliases ?? []),
    ]);
    this.#members.set(input.id, {
      id: input.id,
      canonicalName: input.canonicalName,
      groupId: input.groupId,
    });
  }

  resolvePerformer(name: string): Performer | undefined {
    const id = this.#aliases.get(normalizeIdentity(name));
    return id === undefined ? undefined : this.#performers.get(id);
  }

  performerById(id: string): Performer | undefined {
    return this.#performers.get(id);
  }

  resolveFavoritePerformer(name: string): Performer | undefined {
    return this.resolvePerformer(name) ?? this.memberGroup(name);
  }

  memberGroup(memberName: string): Performer | undefined {
    const memberId = this.#aliases.get(normalizeIdentity(memberName));
    const member =
      memberId === undefined ? undefined : this.#members.get(memberId);
    return member === undefined
      ? undefined
      : this.#performers.get(member.groupId);
  }

  #claimAliases(ownerId: string, aliases: readonly string[]): void {
    const normalizedAliases = aliases.map(normalizeIdentity);
    for (const alias of normalizedAliases) {
      if (alias.length === 0) {
        throw new Error("artist aliases cannot be empty");
      }
      const existingOwner = this.#aliases.get(alias);
      if (existingOwner !== undefined && existingOwner !== ownerId) {
        throw new Error(`artist alias ${alias} is already registered`);
      }
    }
    for (const alias of normalizedAliases) {
      this.#aliases.set(alias, ownerId);
    }
  }
}

export type ConcertStatus =
  | "rumour"
  | "announced"
  | "presale"
  | "on_sale"
  | "sold_out"
  | "postponed"
  | "cancelled";

export interface ConcertIdentity {
  readonly performerId: string;
  readonly venue: string;
  readonly startsAt: string;
  readonly timeZone: string;
}

export interface ConcertObservation extends ConcertIdentity {
  readonly city: string;
  readonly status: ConcertStatus;
  readonly observedAt: string;
  readonly verificationStatus: VerificationStatus;
  readonly evidence: readonly EvidenceV1[];
}

const simpleHash = (value: string): string => {
  let hash = 0xcbf29ce484222325n;
  for (const character of value) {
    hash ^= BigInt(character.codePointAt(0) ?? 0);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
};

export const deriveConcertId = (identity: ConcertIdentity): string =>
  `concert_${simpleHash(
    [
      identity.performerId,
      normalizeIdentity(identity.venue),
      identity.startsAt,
      identity.timeZone,
    ].join("|"),
  )}`;

export interface ObservationResult {
  readonly outcome: "applied" | "ignored" | "rejected";
  readonly reason?: string;
}

const statusPrecedence: Readonly<Record<ConcertStatus, number>> = {
  rumour: 0,
  announced: 1,
  presale: 2,
  on_sale: 3,
  sold_out: 4,
  postponed: 5,
  cancelled: 6,
};

const allowedTransitions: Readonly<
  Record<ConcertStatus, ReadonlySet<ConcertStatus>>
> = {
  rumour: new Set(["rumour", "announced", "cancelled"]),
  announced: new Set([
    "announced",
    "presale",
    "on_sale",
    "sold_out",
    "postponed",
    "cancelled",
  ]),
  presale: new Set([
    "presale",
    "on_sale",
    "sold_out",
    "postponed",
    "cancelled",
  ]),
  on_sale: new Set(["on_sale", "sold_out", "postponed", "cancelled"]),
  sold_out: new Set(["sold_out", "on_sale", "postponed", "cancelled"]),
  postponed: new Set([
    "postponed",
    "announced",
    "presale",
    "on_sale",
    "cancelled",
  ]),
  cancelled: new Set(["cancelled"]),
};

const evidenceKey = (value: EvidenceV1): string =>
  `${value.sourceId}\u0000${value.sourceUri}\u0000${value.claim}`;

const mergeEvidence = (
  current: readonly EvidenceV1[],
  incoming: readonly EvidenceV1[],
): readonly EvidenceV1[] => {
  const merged = new Map<string, EvidenceV1>();
  for (const item of [...current, ...incoming]) {
    const key = evidenceKey(item);
    const existing = merged.get(key);
    if (existing === undefined || item.observedAt > existing.observedAt) {
      merged.set(key, item);
    }
  }
  return [...merged.values()].sort((left, right) => {
    const bySource = left.sourceId.localeCompare(right.sourceId);
    if (bySource !== 0) return bySource;
    const byUri = left.sourceUri.localeCompare(right.sourceUri);
    return byUri !== 0 ? byUri : left.claim.localeCompare(right.claim);
  });
};

export class Concert {
  readonly id: string;
  readonly performerId: string;
  readonly venue: string;
  readonly city: string;
  readonly startsAt: string;
  readonly timeZone: string;
  status: ConcertStatus;
  observedAt: string;
  verificationStatus: VerificationStatus;
  evidence: readonly EvidenceV1[];

  constructor(observation: ConcertObservation) {
    this.id = deriveConcertId(observation);
    this.performerId = observation.performerId;
    this.venue = observation.venue;
    this.city = observation.city;
    this.startsAt = observation.startsAt;
    this.timeZone = observation.timeZone;
    this.status = observation.status;
    this.observedAt = observation.observedAt;
    this.verificationStatus = observation.verificationStatus;
    this.evidence = mergeEvidence([], observation.evidence);
  }

  applyObservation(observation: ConcertObservation): ObservationResult {
    if (deriveConcertId(observation) !== this.id) {
      return {
        outcome: "rejected",
        reason: "observation belongs to a different concert",
      };
    }
    this.evidence = mergeEvidence(this.evidence, observation.evidence);
    if (observation.observedAt < this.observedAt) {
      return { outcome: "ignored", reason: "observation is stale" };
    }
    if (
      observation.observedAt === this.observedAt &&
      statusPrecedence[observation.status] < statusPrecedence[this.status]
    ) {
      return { outcome: "ignored", reason: "safer equal-time state retained" };
    }
    if (!allowedTransitions[this.status].has(observation.status)) {
      return {
        outcome: "rejected",
        reason:
          this.status === "cancelled"
            ? "cancelled concerts cannot transition"
            : `invalid transition from ${this.status} to ${observation.status}`,
      };
    }
    this.status = observation.status;
    this.observedAt = observation.observedAt;
    this.verificationStatus = observation.verificationStatus;
    return { outcome: "applied" };
  }

  get plannable(): boolean {
    return (
      this.verificationStatus === "verified" &&
      ["announced", "presale", "on_sale", "sold_out"].includes(this.status)
    );
  }
}
