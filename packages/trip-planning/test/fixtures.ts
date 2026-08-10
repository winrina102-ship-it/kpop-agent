import type { DiscoveryResult } from "@kpop-workspace/fan-discovery";
import {
  FixedFxRateFake,
  FixedOptionSearchFake,
  HalfUpRoundingFake,
  TripPlanningService,
  type Money,
  type OptionCategory,
  type TripOptionCandidate,
} from "../src/index.js";

export const now = "2026-08-10T00:00:00Z";

export const concert = (
  overrides: Partial<DiscoveryResult> = {},
): DiscoveryResult => ({
  concertId: "concert-1",
  performerId: "performer-1",
  performerName: "Example Group",
  venue: "Tokyo Dome",
  city: "Tokyo",
  startsAt: "2026-09-12T09:00:00Z",
  timeZone: "Asia/Tokyo",
  status: "on_sale",
  verificationStatus: "verified",
  plannable: true,
  observedAt: "2026-08-09T00:00:00Z",
  evidence: [],
  reasons: [],
  ...overrides,
});

export const option = (
  category: OptionCategory,
  id: string,
  minorAmount: number,
  overrides: Partial<TripOptionCandidate> = {},
): TripOptionCandidate => ({
  id,
  title: `${category} ${id}`,
  category,
  price: { currency: "JPY", minorAmount },
  collectedAt: "2026-08-09T00:00:00Z",
  validUntil: "2026-08-20T00:00:00Z",
  conditions: ["Synthetic test quote"],
  informationUrl: `https://example.test/${category}/${id}`,
  ...overrides,
});

export const candidates = (
  category: OptionCategory,
): readonly TripOptionCandidate[] => [
  option(category, `${category}-b`, 2_000),
  option(category, `${category}-a`, 1_000),
];

export const serviceFixture = (
  inputs: {
    stay?: readonly TripOptionCandidate[];
    transit?: readonly TripOptionCandidate[];
    food?: readonly TripOptionCandidate[];
  } = {},
) => {
  const stay = new FixedOptionSearchFake(inputs.stay ?? candidates("stay"));
  const transit = new FixedOptionSearchFake(
    inputs.transit ?? candidates("transit"),
  );
  const food = new FixedOptionSearchFake(inputs.food ?? candidates("food"));
  const service = new TripPlanningService({
    stay,
    transit,
    food,
    fx: new FixedFxRateFake([
      { from: "USD", to: "JPY", numerator: 150, denominator: 1, quotedAt: now },
    ]),
    rounding: new HalfUpRoundingFake(),
  });
  return { service, stay, transit, food };
};

export const budget = (minorAmount = 10_000): Money => ({
  currency: "JPY",
  minorAmount,
});
