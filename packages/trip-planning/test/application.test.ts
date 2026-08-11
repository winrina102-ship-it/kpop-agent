import { describe, expect, it } from "vitest";

import {
  FixedFxRateFake,
  FixedOptionSearchFake,
  TripPlanningInputError,
  TripPlanningService,
  type RoundingPort,
} from "../src/index.js";
import {
  budget,
  candidates,
  concert,
  now,
  option,
  serviceFixture,
} from "./fixtures.js";

describe("TripPlanningService.generate", () => {
  it("returns a complete, deterministic comparison with two options per category", async () => {
    const { service } = serviceFixture();
    const plan = await service.generate({
      concert: concert(),
      origin: "Shanghai",
      budget: budget(),
      requestedAt: now,
    });

    expect(plan.status).toBe("complete");
    expect(plan.options.stay.map(({ id }) => id)).toEqual(["stay-a", "stay-b"]);
    expect(plan.options.transit).toHaveLength(2);
    expect(plan.options.food).toHaveLength(2);
    expect(plan.baselineTotal).toEqual({ currency: "JPY", minorAmount: 3_000 });
    expect(plan.events[0]?.type).toBe("TripPlanCreated");
    expect(plan.options.stay[0]?.informationUrl).toMatch(/^https:/u);
  });

  it("returns an honest partial result when valid candidates are insufficient", async () => {
    const { service } = serviceFixture({
      food: [
        option("food", "food-current", 500),
        option("food", "food-expired", 400, {
          validUntil: "2026-08-09T00:00:00Z",
        }),
      ],
    });
    const plan = await service.generate({
      concert: concert(),
      origin: "Shanghai",
      budget: budget(),
      requestedAt: now,
    });

    expect(plan.status).toBe("partial");
    expect(plan.options.food.map(({ id }) => id)).toEqual(["food-current"]);
    expect(plan.shortfalls).toEqual([
      { category: "food", required: 2, available: 1 },
    ]);
  });

  it("keeps an over-budget comparison and emits an explicit violation", async () => {
    const { service } = serviceFixture();
    const plan = await service.generate({
      concert: concert(),
      origin: "Shanghai",
      budget: budget(2_999),
      requestedAt: now,
    });

    expect(plan.status).toBe("complete");
    expect(plan.violations).toEqual([
      expect.objectContaining({
        code: "total-budget-exceeded",
        excess: { currency: "JPY", minorAmount: 1 },
      }),
    ]);
    expect(plan.events.map(({ type }) => type)).toContain(
      "TripConstraintViolated",
    );
  });

  it("uses injected rational FX and rounding over integer minor units", async () => {
    const calls: Array<[bigint, bigint]> = [];
    const rounding: RoundingPort = {
      round(numerator, denominator) {
        calls.push([numerator, denominator]);
        return 123n;
      },
    };
    const service = new TripPlanningService({
      stay: new FixedOptionSearchFake([
        option("stay", "usd", 101, {
          price: { currency: "USD", minorAmount: 101 },
        }),
        ...candidates("stay"),
      ]),
      transit: new FixedOptionSearchFake(candidates("transit")),
      food: new FixedOptionSearchFake(candidates("food")),
      fx: new FixedFxRateFake([
        { from: "USD", to: "JPY", numerator: 3, denominator: 2, quotedAt: now },
      ]),
      rounding,
    });
    const plan = await service.generate({
      concert: concert(),
      origin: "Shanghai",
      budget: budget(),
      requestedAt: now,
    });

    expect(calls).toEqual([[303n, 2n]]);
    expect(plan.options.stay[0]?.convertedPrice).toEqual({
      currency: "JPY",
      minorAmount: 123,
    });
  });

  it("rejects ineligible concerts and invalid inputs before querying suppliers", async () => {
    const { service, stay } = serviceFixture();
    await expect(
      service.generate({
        concert: concert({ status: "rumour", plannable: false }),
        origin: "Shanghai",
        budget: budget(),
        requestedAt: now,
      }),
    ).rejects.toThrow(/verified and plannable/u);
    await expect(
      service.generate({
        concert: concert(),
        origin: "",
        budget: budget(),
        requestedAt: now,
      }),
    ).rejects.toThrow(/origin/u);
    await expect(
      service.generate({
        concert: concert({ timeZone: "KST" }),
        origin: "Shanghai",
        budget: budget(),
        requestedAt: now,
      }),
    ).rejects.toThrow(/IANA/u);
    expect(stay.queries).toHaveLength(0);
  });

  it("rejects mismatched option categories and FX quotes", async () => {
    const wrongCategory = serviceFixture({
      stay: [option("food", "wrong", 1)],
    });
    await expect(
      wrongCategory.service.generate({
        concert: concert(),
        origin: "Shanghai",
        budget: budget(),
        requestedAt: now,
      }),
    ).rejects.toThrow(/wrong category/u);

    const badFx = new TripPlanningService({
      stay: new FixedOptionSearchFake([
        option("stay", "usd", 1, {
          price: { currency: "USD", minorAmount: 1 },
        }),
      ]),
      transit: new FixedOptionSearchFake(candidates("transit")),
      food: new FixedOptionSearchFake(candidates("food")),
      fx: new FixedFxRateFake([
        {
          from: "USD",
          to: "JPY",
          numerator: -1,
          denominator: 1,
          quotedAt: now,
        },
      ]),
      rounding: { round: () => 1n },
    });
    await expect(
      badFx.generate({
        concert: concert(),
        origin: "Shanghai",
        budget: budget(),
        requestedAt: now,
      }),
    ).rejects.toThrow(TripPlanningInputError);
  });
});

describe("TripPlanningService.refresh", () => {
  it.each(["cancelled", "postponed"] as const)(
    "invalidates all prior options when a concert is %s",
    async (status) => {
      const { service } = serviceFixture();
      const previous = await service.generate({
        concert: concert(),
        origin: "Shanghai",
        budget: budget(),
        requestedAt: now,
      });
      const nextConcert = concert({
        status,
        plannable: false,
        startsAt:
          status === "postponed" ? "2026-10-12T09:00:00Z" : concert().startsAt,
      });
      const refreshed = await service.refresh(
        previous,
        nextConcert,
        "2026-08-11T00:00:00Z",
      );

      expect(refreshed.plan.status).toBe("invalidated");
      expect(refreshed.diff.invalidatedOptionIds).toHaveLength(6);
      expect(refreshed.plan.options.stay[0]?.invalidatedReason).toBe(
        `concert-${status}`,
      );
      expect(refreshed.diff.scheduleChanged).toBe(status === "postponed");
    },
  );

  it("reports stable added, removed, and expired option differences", async () => {
    const fixture = serviceFixture();
    const previous = await fixture.service.generate({
      concert: concert(),
      origin: "Shanghai",
      budget: budget(),
      requestedAt: now,
    });
    fixture.stay.candidates = [
      option("stay", "stay-b", 2_000),
      option("stay", "stay-new", 900),
    ];
    const stale = previous.options.stay[0];
    if (stale === undefined) throw new Error("fixture must have a stay option");
    const adjusted = {
      ...previous,
      options: {
        ...previous.options,
        stay: [
          { ...stale, validUntil: "2026-08-10T12:00:00Z" },
          previous.options.stay[1]!,
        ],
      },
    };
    const refreshed = await fixture.service.refresh(
      adjusted,
      concert(),
      "2026-08-11T00:00:00Z",
    );

    expect(refreshed.diff.addedOptionIds).toEqual(["stay-new"]);
    expect(refreshed.diff.removedOptionIds).toEqual(["stay-a"]);
    expect(refreshed.diff.expiredOptionIds).toEqual(["stay-a"]);
    expect(refreshed.plan.revision).toBe(2);
  });

  it("rejects refreshing a plan with another concert", async () => {
    const { service } = serviceFixture();
    const previous = await service.generate({
      concert: concert(),
      origin: "Shanghai",
      budget: budget(),
      requestedAt: now,
    });
    await expect(
      service.refresh(
        previous,
        concert({ concertId: "other" }),
        "2026-08-11T00:00:00Z",
      ),
    ).rejects.toThrow(/must match/u);
  });
});
