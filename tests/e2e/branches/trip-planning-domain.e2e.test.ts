import { describe, expect, it } from "vitest";

import {
  FixedFxRateFake,
  FixedOptionSearchFake,
  HalfUpRoundingFake,
  TripPlanningService,
  type OptionCategory,
  type TripOptionCandidate,
} from "../../../packages/trip-planning/src/index.js";

const options = (category: OptionCategory): TripOptionCandidate[] =>
  ["a", "b"].map((suffix, index) => ({
    id: `${category}-${suffix}`,
    title: `${category} ${suffix}`,
    category,
    price: { currency: "JPY", minorAmount: 1_000 + index * 500 },
    collectedAt: "2026-08-10T06:00:00Z",
    validUntil: "2026-12-31T00:00:00Z",
    conditions: ["Synthetic quote"],
    informationUrl: `https://example.test/${category}/${suffix}`,
  }));

describe("codex/trip-planning-domain E2E", () => {
  it("queries all option ports and produces a complete auditable plan for a verified concert", async () => {
    const stay = new FixedOptionSearchFake(options("stay"));
    const transit = new FixedOptionSearchFake(options("transit"));
    const food = new FixedOptionSearchFake(options("food"));
    const service = new TripPlanningService({
      stay,
      transit,
      food,
      fx: new FixedFxRateFake([]),
      rounding: new HalfUpRoundingFake(),
    });
    const plan = await service.generate({
      concert: {
        concertId: "concert-1",
        venue: "Tokyo Dome",
        city: "Tokyo",
        startsAt: "2026-11-08T10:00:00Z",
        timeZone: "Asia/Tokyo",
        status: "on_sale",
        verificationStatus: "verified",
        plannable: true,
      },
      origin: "Shanghai",
      budget: { currency: "JPY", minorAmount: 100_000 },
      requestedAt: "2026-08-10T06:00:00Z",
    });

    expect(plan.status).toBe("complete");
    expect(plan.options.stay).toHaveLength(2);
    expect(plan.options.transit).toHaveLength(2);
    expect(plan.options.food).toHaveLength(2);
    expect(plan.events[0]?.type).toBe("TripPlanCreated");
    expect(stay.queries).toHaveLength(1);
    expect(transit.queries).toHaveLength(1);
    expect(food.queries).toHaveLength(1);
  });
});
