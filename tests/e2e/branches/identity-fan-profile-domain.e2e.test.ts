import { describe, expect, it } from "vitest";

import { fanProfileProjectionSchema } from "../../../packages/domain-contracts/src/index.js";
import {
  FakeAuditPort,
  FakeClock,
  FakeConsentRepository,
  FakeIdempotencyStore,
  FakeIdGenerator,
  FakeProfileRepository,
  IdentityFanProfileService,
} from "../../../packages/identity-fan-profile/src/index.js";

describe("codex/identity-fan-profile-domain E2E", () => {
  it("persists preferences, exports only consented fields, and closes access after revocation", () => {
    const profiles = new FakeProfileRepository();
    const consents = new FakeConsentRepository();
    const audit = new FakeAuditPort();
    const service = new IdentityFanProfileService({
      profiles,
      consents,
      audit,
      idempotency: new FakeIdempotencyStore(),
      clock: new FakeClock("2026-08-10T06:00:00Z"),
      ids: new FakeIdGenerator(["profile-1", "consent-1", "projection-1"]),
    });
    const created = service.createProfile({
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      idempotencyKey: "create-1",
      fields: {
        favoriteArtists: ["aespa"],
        preferredLanguage: "zh-CN",
        homeCity: "Shanghai",
      },
    });
    const updated = service.updatePreferences({
      profileId: created.profileId,
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      idempotencyKey: "update-1",
      expectedVersion: 1,
      changes: { preferredLanguage: "ko-KR" },
    });
    const consent = service.grantConsent({
      profileId: updated.profileId,
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      idempotencyKey: "grant-1",
      targetContext: "fan-discovery",
      purpose: "Personalized concert discovery",
      fields: ["favoriteArtists", "preferredLanguage"],
    });
    const projection = service.projectProfile({
      profileId: updated.profileId,
      consentId: consent.consentId,
      actorUserId: "user-1",
      targetContext: "fan-discovery",
      purpose: "Personalized concert discovery",
      requestedFields: ["favoriteArtists"],
      runId: "identity-run-1",
    });

    expect(fanProfileProjectionSchema.parse(projection)).toEqual(projection);
    expect(JSON.stringify(projection)).not.toContain("Shanghai");
    expect(profiles.profiles.get(created.profileId)?.version).toBe(2);

    service.revokeConsent({
      consentId: consent.consentId,
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      idempotencyKey: "revoke-1",
    });
    expect(() =>
      service.projectProfile({
        profileId: updated.profileId,
        consentId: consent.consentId,
        actorUserId: "user-1",
        targetContext: "fan-discovery",
        purpose: "Personalized concert discovery",
        requestedFields: ["favoriteArtists"],
        runId: "identity-run-2",
      }),
    ).toThrowError(expect.objectContaining({ code: "CONSENT_REVOKED" }));
    expect(audit.records.map(({ action }) => action)).toContain(
      "consent.revoked",
    );
  });
});
