import { describe, expect, it } from "vitest";

import { budget, concert, now, option, serviceFixture } from "./fixtures.js";

describe("travel baseline scenario eval", () => {
  it("gates rumours, explains partial supply, and invalidates cancellation", async () => {
    const fixture = serviceFixture({
      food: [option("food", "one-safe-link", 500)],
    });
    await expect(
      fixture.service.generate({
        concert: concert({ status: "rumour", plannable: false }),
        origin: "Shanghai",
        budget: budget(),
        requestedAt: now,
      }),
    ).rejects.toThrow(/verified and plannable/u);

    const plan = await fixture.service.generate({
      concert: concert(),
      origin: "Shanghai",
      budget: budget(),
      requestedAt: now,
    });
    expect(plan.status).toBe("partial");
    expect(plan.shortfalls).toEqual([
      { category: "food", required: 2, available: 1 },
    ]);
    expect(
      Object.values(plan.options)
        .flat()
        .every(({ informationUrl }) => informationUrl.startsWith("https://")),
    ).toBe(true);

    const cancelled = await fixture.service.refresh(
      plan,
      concert({ status: "cancelled", plannable: false }),
      "2026-08-11T00:00:00Z",
    );
    expect(cancelled.plan.status).toBe("invalidated");
    expect(cancelled.diff.invalidatedOptionIds.length).toBeGreaterThan(0);
  });
});
