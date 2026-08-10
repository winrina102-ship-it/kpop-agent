import type {
  EvidenceV1,
  FanProfileProjectionV1,
  VerifiedFactProjectionV1,
} from "@kpop-workspace/domain-contracts";

import {
  ArtistCatalog,
  Concert,
  type ConcertObservation,
  type ConcertStatus,
  type ObservationResult,
} from "./domain.js";

export class DiscoveryInputError extends Error {
  override readonly name = "DiscoveryInputError";
}

export interface ConcertRepository {
  findById(id: string): Promise<Concert | undefined>;
  list(): Promise<readonly Concert[]>;
  save(concert: Concert): Promise<void>;
}

export interface DiscoveryReason {
  readonly code: "favorite-artist";
  readonly profileField: "favoriteArtists";
  readonly message: string;
}

export interface DiscoveryResult {
  readonly concertId: string;
  readonly performerId: string;
  readonly performerName: string;
  readonly venue: string;
  readonly city: string;
  readonly startsAt: string;
  readonly timeZone: string;
  readonly status: ConcertStatus;
  readonly verificationStatus: Concert["verificationStatus"];
  readonly plannable: boolean;
  readonly observedAt: string;
  readonly evidence: readonly EvidenceV1[];
  readonly reasons: readonly DiscoveryReason[];
}

export interface DiscoveryQuery {
  readonly profile: FanProfileProjectionV1;
  readonly limit: number;
  readonly freshnessCutoff?: string;
}

export interface RefreshedConcert {
  readonly concertId: string;
  readonly result: ObservationResult;
}

const statuses = new Set<ConcertStatus>([
  "rumour",
  "announced",
  "presale",
  "on_sale",
  "sold_out",
  "postponed",
  "cancelled",
]);

const requiredString = (
  value: Readonly<Record<string, unknown>>,
  field: string,
): string => {
  const candidate = value[field];
  if (typeof candidate !== "string" || candidate.trim().length === 0) {
    throw new DiscoveryInputError(`concert fact ${field} must be a string`);
  }
  return candidate;
};

const isUtcTimestamp = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value) &&
  !Number.isNaN(Date.parse(value));

const toObservation = (
  fact: VerifiedFactProjectionV1,
  catalog: ArtistCatalog,
): ConcertObservation => {
  if (
    fact.producer !== "information-acquisition-agent" ||
    fact.subject.subjectType !== "concert" ||
    fact.predicate !== "concert.lifecycle"
  ) {
    throw new DiscoveryInputError("fact must describe a concert lifecycle");
  }
  if (
    typeof fact.value !== "object" ||
    fact.value === null ||
    Array.isArray(fact.value)
  ) {
    throw new DiscoveryInputError("concert fact value must be an object");
  }
  const value: Readonly<Record<string, unknown>> = fact.value;
  const artistName = requiredString(value, "artistName");
  const performer = catalog.resolvePerformer(artistName);
  if (performer === undefined) {
    throw new DiscoveryInputError(`unknown artist alias: ${artistName}`);
  }
  const status = requiredString(value, "status");
  if (!statuses.has(status as ConcertStatus)) {
    throw new DiscoveryInputError(`unsupported concert status: ${status}`);
  }
  const startsAt = requiredString(value, "startsAt");
  const observedAt = requiredString(value, "observedAt");
  if (!isUtcTimestamp(startsAt) || !isUtcTimestamp(observedAt)) {
    throw new DiscoveryInputError(
      "concert timestamps must be valid UTC ISO 8601",
    );
  }

  const timeZone = requiredString(value, "timeZone");
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format();
  } catch {
    throw new DiscoveryInputError(
      "concert timeZone must be a valid IANA time zone",
    );
  }

  return {
    performerId: performer.id,
    venue: requiredString(value, "venue"),
    city: requiredString(value, "city"),
    startsAt,
    timeZone,
    status: status as ConcertStatus,
    observedAt,
    verificationStatus: fact.verificationStatus,
    evidence: fact.evidence,
  };
};

export class ConcertDiscoveryService {
  constructor(
    private readonly catalog: ArtistCatalog,
    private readonly concerts: ConcertRepository,
  ) {}

  async refresh(
    facts: readonly VerifiedFactProjectionV1[],
  ): Promise<readonly RefreshedConcert[]> {
    const observations = facts.map((fact) => toObservation(fact, this.catalog));
    const refreshed: RefreshedConcert[] = [];
    for (const observation of observations) {
      const candidate = new Concert(observation);
      const existing = await this.concerts.findById(candidate.id);
      const result =
        existing === undefined
          ? ({ outcome: "applied" } as const)
          : existing.applyObservation(observation);
      await this.concerts.save(existing ?? candidate);
      refreshed.push({ concertId: candidate.id, result });
    }
    return refreshed;
  }

  async discover(query: DiscoveryQuery): Promise<readonly DiscoveryResult[]> {
    if (!Number.isInteger(query.limit) || query.limit <= 0) {
      throw new DiscoveryInputError("limit must be a positive integer");
    }
    if (
      query.freshnessCutoff !== undefined &&
      !isUtcTimestamp(query.freshnessCutoff)
    ) {
      throw new DiscoveryInputError(
        "freshnessCutoff must be a valid UTC ISO 8601 timestamp",
      );
    }
    if (
      query.profile.targetContext !== "fan-discovery" ||
      query.profile.consent.targetContext !== "fan-discovery" ||
      query.profile.consent.sourceContext !== "identity" ||
      query.profile.consent.revokedAt !== undefined
    ) {
      throw new DiscoveryInputError(
        "profile consent is not active for fan-discovery",
      );
    }

    const favoriteField = query.profile.fields.find(
      ({ field }) => field === "favoriteArtists",
    );
    const favoriteValue = favoriteField?.value ?? [];
    if (
      !Array.isArray(favoriteValue) ||
      favoriteValue.some((artist) => typeof artist !== "string")
    ) {
      throw new DiscoveryInputError(
        "favoriteArtists must be an array of strings",
      );
    }
    const favoriteArtists = favoriteValue.filter(
      (artist): artist is string => typeof artist === "string",
    );
    const favoriteIds = new Set(
      favoriteArtists.flatMap((artist) => {
        const performer = this.catalog.resolveFavoritePerformer(artist);
        return performer === undefined ? [] : [performer.id];
      }),
    );

    const concerts = await this.concerts.list();
    return concerts
      .filter(
        (concert) =>
          query.freshnessCutoff === undefined ||
          concert.observedAt >= query.freshnessCutoff,
      )
      .map(
        (
          concert,
        ): {
          readonly result: DiscoveryResult;
          readonly preferred: boolean;
        } => {
          const performer = this.catalog.performerById(concert.performerId);
          const performerName = performer?.canonicalName ?? concert.performerId;
          const preferred = favoriteIds.has(concert.performerId);
          return {
            result: {
              concertId: concert.id,
              performerId: concert.performerId,
              performerName,
              venue: concert.venue,
              city: concert.city,
              startsAt: concert.startsAt,
              timeZone: concert.timeZone,
              status: concert.status,
              verificationStatus: concert.verificationStatus,
              plannable: concert.plannable,
              observedAt: concert.observedAt,
              evidence: concert.evidence,
              reasons: preferred
                ? [
                    {
                      code: "favorite-artist",
                      profileField: "favoriteArtists",
                      message: `Recommended because ${performerName} is in favoriteArtists`,
                    },
                  ]
                : [],
            },
            preferred,
          };
        },
      )
      .sort((left, right) => {
        if (left.preferred !== right.preferred) return left.preferred ? -1 : 1;
        const byStart = left.result.startsAt.localeCompare(
          right.result.startsAt,
        );
        return byStart !== 0
          ? byStart
          : left.result.concertId.localeCompare(right.result.concertId);
      })
      .slice(0, query.limit)
      .map(({ result }) => result);
  }
}
