import { describe, expect, it } from "vitest";

import {
  assertCandidate,
  assertIanaTimeZone,
  assertMoney,
  assertUtcTimestamp,
  isConcertPlanningEligible,
  TripPlanningInputError,
} from "../src/index.js";
import { concert, option } from "./fixtures.js";

describe("concert planning gate", () => {
  it("accepts only verified and explicitly plannable lifecycle projections", () => {
    expect(isConcertPlanningEligible(concert())).toBe(true);
    expect(
      isConcertPlanningEligible(
        concert({ verificationStatus: "partially-verified" }),
      ),
    ).toBe(false);
    expect(
      isConcertPlanningEligible(
        concert({ status: "rumour", plannable: false }),
      ),
    ).toBe(false);
    expect(
      isConcertPlanningEligible(
        concert({ status: "postponed", plannable: false }),
      ),
    ).toBe(false);
    expect(
      isConcertPlanningEligible(
        concert({ status: "cancelled", plannable: false }),
      ),
    ).toBe(false);
  });
});

describe("planning value validation", () => {
  it("accepts UTC/IANA and integer ISO 4217 money", () => {
    expect(() =>
      assertUtcTimestamp("2026-08-10T00:00:00Z", "time"),
    ).not.toThrow();
    expect(() => assertIanaTimeZone("Asia/Seoul")).not.toThrow();
    expect(() =>
      assertMoney({ currency: "KRW", minorAmount: 1_000 }, "budget"),
    ).not.toThrow();
  });

  it.each([
    () => assertUtcTimestamp("2026-08-10T09:00:00+09:00", "time"),
    () => assertIanaTimeZone("KST"),
    () => assertMoney({ currency: "ZZZ", minorAmount: 1 }, "budget"),
    () => assertMoney({ currency: "JPY", minorAmount: 1.5 }, "budget"),
    () => assertMoney({ currency: "JPY", minorAmount: -1 }, "budget"),
  ])("rejects invalid temporal or monetary input", (act) => {
    expect(act).toThrow(TripPlanningInputError);
  });

  it("requires an HTTPS information link and valid quote metadata", () => {
    expect(() => assertCandidate(option("stay", "safe", 1))).not.toThrow();
    expect(() =>
      assertCandidate(
        option("stay", "unsafe", 1, { informationUrl: "http://example.test" }),
      ),
    ).toThrow(/HTTPS/u);
    expect(() =>
      assertCandidate(option("stay", "bad", 1, { validUntil: "tomorrow" })),
    ).toThrow(/validUntil/u);
  });
});
