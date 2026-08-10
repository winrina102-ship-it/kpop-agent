import type { DiscoveryResult } from "@kpop-workspace/fan-discovery";

import {
  assertCandidate,
  assertIanaTimeZone,
  assertMoney,
  assertUtcTimestamp,
  isConcertPlanningEligible,
  TripPlanningInputError,
  type ComparedTripOption,
  type Money,
  type OptionCategory,
  type TripOptionCandidate,
  type TripPlan,
} from "./domain.js";

export interface FxQuote {
  readonly from: string;
  readonly to: string;
  readonly numerator: number;
  readonly denominator: number;
  readonly quotedAt: string;
}

export interface FxRatePort {
  quote(from: string, to: string, at: string): Promise<FxQuote>;
}

export interface RoundingPort {
  round(numerator: bigint, denominator: bigint): bigint;
}

export interface OptionSearchQuery {
  readonly concert: DiscoveryResult;
  readonly origin: string;
  readonly requestedAt: string;
}

export interface OptionSearchPort {
  search(query: OptionSearchQuery): Promise<readonly TripOptionCandidate[]>;
}

export interface TripPlanningPorts {
  readonly stay: OptionSearchPort;
  readonly transit: OptionSearchPort;
  readonly food: OptionSearchPort;
  readonly fx: FxRatePort;
  readonly rounding: RoundingPort;
}

export interface GenerateTripPlanCommand {
  readonly concert: DiscoveryResult;
  readonly origin: string;
  readonly budget: Money;
  readonly requestedAt: string;
}

export interface TripGuideDiff {
  readonly fromRevision: number;
  readonly toRevision: number;
  readonly concertStatusChanged: boolean;
  readonly scheduleChanged: boolean;
  readonly addedOptionIds: readonly string[];
  readonly removedOptionIds: readonly string[];
  readonly expiredOptionIds: readonly string[];
  readonly invalidatedOptionIds: readonly string[];
}

export interface RefreshedTripGuide {
  readonly plan: TripPlan;
  readonly diff: TripGuideDiff;
}

const categories: readonly OptionCategory[] = ["stay", "transit", "food"];

const stablePlanId = (concertId: string, origin: string): string =>
  `trip_${concertId}_${origin
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")}`;

const toSafeNumber = (value: bigint): number => {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) {
    throw new TripPlanningInputError(
      "converted price exceeds safe integer range",
    );
  }
  return result;
};

const sortedUnique = (values: readonly string[]): readonly string[] =>
  [...new Set(values)].sort((left, right) => left.localeCompare(right));

export class TripPlanningService {
  constructor(private readonly ports: TripPlanningPorts) {}

  async generate(command: GenerateTripPlanCommand): Promise<TripPlan> {
    return this.createPlan(command, 1, "created");
  }

  async refresh(
    previous: TripPlan,
    concert: DiscoveryResult,
    requestedAt: string,
  ): Promise<RefreshedTripGuide> {
    assertUtcTimestamp(requestedAt, "requestedAt");
    if (concert.concertId !== previous.concert.concertId) {
      throw new TripPlanningInputError(
        "refresh concert must match the existing plan",
      );
    }

    if (!isConcertPlanningEligible(concert)) {
      const reason =
        concert.status === "cancelled"
          ? "concert-cancelled"
          : concert.status === "postponed"
            ? "concert-postponed"
            : "concert-unplannable";
      const invalidated = categories.flatMap((category) =>
        previous.options[category].map((option): ComparedTripOption => ({
          ...option,
          invalidatedReason: reason,
        })),
      );
      const options = {
        stay: invalidated.filter(({ category }) => category === "stay"),
        transit: invalidated.filter(({ category }) => category === "transit"),
        food: invalidated.filter(({ category }) => category === "food"),
      };
      const plan: TripPlan = {
        ...previous,
        revision: previous.revision + 1,
        concert,
        generatedAt: requestedAt,
        status: "invalidated",
        options,
        events: [
          {
            type: "TripGuideRefreshed",
            planId: previous.id,
            revision: previous.revision + 1,
          },
        ],
      };
      return {
        plan,
        diff: {
          fromRevision: previous.revision,
          toRevision: plan.revision,
          concertStatusChanged: concert.status !== previous.concert.status,
          scheduleChanged: concert.startsAt !== previous.concert.startsAt,
          addedOptionIds: [],
          removedOptionIds: [],
          expiredOptionIds: [],
          invalidatedOptionIds: sortedUnique(invalidated.map(({ id }) => id)),
        },
      };
    }

    const plan = await this.createPlan(
      {
        concert,
        origin: previous.origin,
        budget: previous.budget,
        requestedAt,
      },
      previous.revision + 1,
      "refreshed",
    );
    const prior = categories.flatMap((category) => previous.options[category]);
    const current = categories.flatMap((category) => plan.options[category]);
    const priorIds = new Set(prior.map(({ id }) => id));
    const currentIds = new Set(current.map(({ id }) => id));
    return {
      plan,
      diff: {
        fromRevision: previous.revision,
        toRevision: plan.revision,
        concertStatusChanged: concert.status !== previous.concert.status,
        scheduleChanged: concert.startsAt !== previous.concert.startsAt,
        addedOptionIds: sortedUnique(
          current.filter(({ id }) => !priorIds.has(id)).map(({ id }) => id),
        ),
        removedOptionIds: sortedUnique(
          prior.filter(({ id }) => !currentIds.has(id)).map(({ id }) => id),
        ),
        expiredOptionIds: sortedUnique(
          prior
            .filter(
              ({ id, validUntil }) =>
                !currentIds.has(id) && validUntil < requestedAt,
            )
            .map(({ id }) => id),
        ),
        invalidatedOptionIds: [],
      },
    };
  }

  private async createPlan(
    command: GenerateTripPlanCommand,
    revision: number,
    event: "created" | "refreshed",
  ): Promise<TripPlan> {
    this.validate(command);
    const options = {
      stay: await this.optionsFor("stay", command),
      transit: await this.optionsFor("transit", command),
      food: await this.optionsFor("food", command),
    };
    const shortfalls = categories.flatMap((category) =>
      options[category].length < 2
        ? [
            {
              category,
              required: 2 as const,
              available: options[category].length,
            },
          ]
        : [],
    );
    const baselineAmount = categories.reduce(
      (total, category) =>
        total + (options[category][0]?.convertedPrice.minorAmount ?? 0),
      0,
    );
    const baselineTotal = {
      currency: command.budget.currency,
      minorAmount: baselineAmount,
    };
    const id = stablePlanId(command.concert.concertId, command.origin);
    const violations =
      baselineAmount > command.budget.minorAmount
        ? [
            {
              code: "total-budget-exceeded" as const,
              message: "Cheapest comparable trip exceeds the total budget",
              excess: {
                currency: command.budget.currency,
                minorAmount: baselineAmount - command.budget.minorAmount,
              },
            },
          ]
        : [];
    const events = [
      event === "created"
        ? ({ type: "TripPlanCreated", planId: id, revision } as const)
        : ({ type: "TripGuideRefreshed", planId: id, revision } as const),
      ...violations.map(({ code }) => ({
        type: "TripConstraintViolated" as const,
        planId: id,
        code,
      })),
    ];
    return {
      id,
      revision,
      concert: command.concert,
      origin: command.origin.trim(),
      generatedAt: command.requestedAt,
      currency: command.budget.currency,
      budget: command.budget,
      status: shortfalls.length === 0 ? "complete" : "partial",
      options,
      baselineTotal,
      shortfalls,
      violations,
      events,
    };
  }

  private validate(command: GenerateTripPlanCommand): void {
    if (!isConcertPlanningEligible(command.concert)) {
      throw new TripPlanningInputError(
        "concert must be verified and plannable",
      );
    }
    if (command.origin.trim() === "")
      throw new TripPlanningInputError("origin is required");
    assertUtcTimestamp(command.requestedAt, "requestedAt");
    assertUtcTimestamp(command.concert.startsAt, "concert startsAt");
    assertIanaTimeZone(command.concert.timeZone);
    assertMoney(command.budget, "budget");
  }

  private async optionsFor(
    category: OptionCategory,
    command: GenerateTripPlanCommand,
  ): Promise<readonly ComparedTripOption[]> {
    const candidates = await this.ports[category].search({
      concert: command.concert,
      origin: command.origin.trim(),
      requestedAt: command.requestedAt,
    });
    const options = await Promise.all(
      candidates.map(async (candidate) => {
        if (candidate.category !== category) {
          throw new TripPlanningInputError(
            `option ${candidate.id} has the wrong category`,
          );
        }
        assertCandidate(candidate);
        if (candidate.validUntil < command.requestedAt) return undefined;
        return {
          ...candidate,
          convertedPrice: await this.convert(
            candidate.price,
            command.budget.currency,
            command.requestedAt,
          ),
        };
      }),
    );
    const sorted = options
      .filter((option): option is ComparedTripOption => option !== undefined)
      .sort(
        (left, right) =>
          left.convertedPrice.minorAmount - right.convertedPrice.minorAmount ||
          left.id.localeCompare(right.id),
      );
    return sorted.filter(
      ({ id }, index) =>
        sorted.findIndex((option) => option.id === id) === index,
    );
  }

  private async convert(
    money: Money,
    currency: string,
    at: string,
  ): Promise<Money> {
    if (money.currency === currency) return { ...money };
    const quote = await this.ports.fx.quote(money.currency, currency, at);
    assertUtcTimestamp(quote.quotedAt, "FX quotedAt");
    if (
      quote.from !== money.currency ||
      quote.to !== currency ||
      !Number.isSafeInteger(quote.numerator) ||
      quote.numerator <= 0 ||
      !Number.isSafeInteger(quote.denominator) ||
      quote.denominator <= 0
    ) {
      throw new TripPlanningInputError(
        "FX quote must be a matching positive rational rate",
      );
    }
    const rounded = this.ports.rounding.round(
      BigInt(money.minorAmount) * BigInt(quote.numerator),
      BigInt(quote.denominator),
    );
    return { currency, minorAmount: toSafeNumber(rounded) };
  }
}
