import { currencyCodeSchema } from "@kpop-workspace/domain-contracts";

export type ConcertPlanningStatus =
  | "rumour"
  | "announced"
  | "presale"
  | "on_sale"
  | "sold_out"
  | "postponed"
  | "cancelled";

export type ConcertPlanningVerificationStatus =
  "unverified" | "partially-verified" | "verified" | "disputed";

/** Trip-owned ACL DTO, mapped from upstream projections by an application adapter. */
export interface ConcertPlanningProjection {
  readonly concertId: string;
  readonly venue: string;
  readonly city: string;
  readonly startsAt: string;
  readonly timeZone: string;
  readonly status: ConcertPlanningStatus;
  readonly verificationStatus: ConcertPlanningVerificationStatus;
  readonly plannable: boolean;
}

export type OptionCategory = "stay" | "transit" | "food";

export interface Money {
  readonly currency: string;
  readonly minorAmount: number;
}

export interface TripOptionCandidate {
  readonly id: string;
  readonly title: string;
  readonly category: OptionCategory;
  readonly price: Money;
  readonly collectedAt: string;
  readonly validUntil: string;
  readonly conditions: readonly string[];
  readonly informationUrl: string;
}

export interface ComparedTripOption extends TripOptionCandidate {
  readonly convertedPrice: Money;
  readonly invalidatedReason?:
    | "concert-cancelled"
    | "concert-postponed"
    | "concert-unplannable"
    | "quote-expired";
}

export interface TripConstraintViolation {
  readonly code: "total-budget-exceeded";
  readonly message: string;
  readonly excess: Money;
}

export interface CategoryShortfall {
  readonly category: OptionCategory;
  readonly required: 2;
  readonly available: number;
}

export interface TripPlanCreated {
  readonly type: "TripPlanCreated";
  readonly planId: string;
  readonly revision: number;
}

export interface TripGuideRefreshed {
  readonly type: "TripGuideRefreshed";
  readonly planId: string;
  readonly revision: number;
}

export interface TripConstraintViolated {
  readonly type: "TripConstraintViolated";
  readonly planId: string;
  readonly code: TripConstraintViolation["code"];
}

export type TripPlanEvent =
  TripPlanCreated | TripGuideRefreshed | TripConstraintViolated;

export interface TripPlan {
  readonly id: string;
  readonly revision: number;
  readonly concert: ConcertPlanningProjection;
  readonly origin: string;
  readonly generatedAt: string;
  readonly currency: string;
  readonly budget: Money;
  readonly status: "complete" | "partial" | "invalidated";
  readonly options: Readonly<
    Record<OptionCategory, readonly ComparedTripOption[]>
  >;
  readonly baselineTotal: Money;
  readonly shortfalls: readonly CategoryShortfall[];
  readonly violations: readonly TripConstraintViolation[];
  readonly events: readonly TripPlanEvent[];
}

export class TripPlanningInputError extends Error {
  override readonly name = "TripPlanningInputError";
}

const planningStatuses = new Set<ConcertPlanningStatus>([
  "announced",
  "presale",
  "on_sale",
  "sold_out",
]);

export const isConcertPlanningEligible = (
  concert: ConcertPlanningProjection,
): boolean =>
  concert.verificationStatus === "verified" &&
  concert.plannable &&
  planningStatuses.has(concert.status);

export const assertUtcTimestamp = (value: string, field: string): void => {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new TripPlanningInputError(
      `${field} must be a UTC ISO 8601 timestamp`,
    );
  }
};

export const assertIanaTimeZone = (value: string): void => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    if (!value.includes("/") && value !== "UTC") throw new Error("not IANA");
  } catch {
    throw new TripPlanningInputError(
      "concert timeZone must be a valid IANA time zone",
    );
  }
};

export const assertMoney = (money: Money, field: string): void => {
  if (!currencyCodeSchema.safeParse(money.currency).success) {
    throw new TripPlanningInputError(`${field} currency must be ISO 4217`);
  }
  if (!Number.isSafeInteger(money.minorAmount) || money.minorAmount < 0) {
    throw new TripPlanningInputError(
      `${field} minorAmount must be a non-negative safe integer`,
    );
  }
};

export const assertCandidate = (candidate: TripOptionCandidate): void => {
  if (candidate.id.trim() === "" || candidate.title.trim() === "") {
    throw new TripPlanningInputError("option identity and title are required");
  }
  assertMoney(candidate.price, `option ${candidate.id} price`);
  assertUtcTimestamp(
    candidate.collectedAt,
    `option ${candidate.id} collectedAt`,
  );
  assertUtcTimestamp(candidate.validUntil, `option ${candidate.id} validUntil`);
  let url: URL;
  try {
    url = new URL(candidate.informationUrl);
  } catch {
    throw new TripPlanningInputError(
      `option ${candidate.id} informationUrl must be HTTPS`,
    );
  }
  if (url.protocol !== "https:") {
    throw new TripPlanningInputError(
      `option ${candidate.id} informationUrl must be HTTPS`,
    );
  }
};
