import { describe, expect, it } from "vitest";

import { fanProfileProjectionSchema } from "@kpop-workspace/domain-contracts";

import {
  FakeAuditPort,
  FakeClock,
  FakeConsentRepository,
  FakeIdempotencyStore,
  FakeIdGenerator,
  FakeProfileRepository,
  IdentityError,
  IdentityFanProfileService,
} from "../src/index.js";

const createHarness = (
  ids: string[] = ["profile-1", "consent-1", "projection-1"],
) => {
  const dependencies = {
    profiles: new FakeProfileRepository(),
    consents: new FakeConsentRepository(),
    audit: new FakeAuditPort(),
    idempotency: new FakeIdempotencyStore(),
    clock: new FakeClock(),
    ids: new FakeIdGenerator(ids),
  };
  return {
    dependencies,
    service: new IdentityFanProfileService(dependencies),
  };
};

const createProfile = (service: IdentityFanProfileService) =>
  service.createProfile({
    idempotencyKey: "create-user-1",
    actorUserId: "user-1",
    actorAgent: "identity-agent",
    fields: {
      displayName: "Synthetic Fan",
      preferredLanguage: "zh-CN",
      favoriteArtists: ["Example Group"],
      homeCity: "Shanghai",
    },
  });

const expectCode = (operation: () => unknown, code: string) => {
  try {
    operation();
    throw new Error("Expected operation to fail");
  } catch (error) {
    expect(error).toBeInstanceOf(IdentityError);
    expect((error as IdentityError).code).toBe(code);
  }
};

describe("private fan profile isolation", () => {
  it("allows only the owning user and Agent to read private fields", () => {
    const { dependencies, service } = createHarness();
    const profile = createProfile(service);

    expect(
      service.readPrivateProfile({
        profileId: profile.profileId,
        actorUserId: "user-1",
        actorAgent: "identity-agent",
      }),
    ).toEqual(profile);
    expectCode(
      () =>
        service.readPrivateProfile({
          profileId: profile.profileId,
          actorUserId: "user-2",
          actorAgent: "identity-agent",
        }),
      "ACCESS_DENIED",
    );
    expectCode(
      () =>
        service.readPrivateProfile({
          profileId: profile.profileId,
          actorUserId: "user-1",
          actorAgent: "travel-agent",
        }),
      "ACCESS_DENIED",
    );

    expect(
      dependencies.audit.records.filter(({ outcome }) => outcome === "denied"),
    ).toHaveLength(2);
    expect(JSON.stringify(dependencies.audit.records)).not.toContain(
      "Shanghai",
    );
  });

  it("denies cross-user and cross-Agent preference updates", () => {
    const { dependencies, service } = createHarness();
    const profile = createProfile(service);
    const base = {
      profileId: profile.profileId,
      actorAgent: "identity-agent" as const,
      expectedVersion: 1,
      changes: { homeCity: "Seoul" },
    };

    expectCode(
      () =>
        service.updatePreferences({
          ...base,
          idempotencyKey: "cross-user",
          actorUserId: "user-2",
        }),
      "ACCESS_DENIED",
    );
    expectCode(
      () =>
        service.updatePreferences({
          ...base,
          idempotencyKey: "cross-agent",
          actorUserId: "user-1",
          actorAgent: "creative-agent",
        }),
      "ACCESS_DENIED",
    );

    expect(
      dependencies.profiles.profiles.get(profile.profileId)?.fields.homeCity,
    ).toBe("Shanghai");
    expect(dependencies.profiles.saveCount).toBe(1);
  });
});

describe("field-level consent", () => {
  it("grants no-expiry consent and exports the minimal requested projection", () => {
    const { dependencies, service } = createHarness();
    const profile = createProfile(service);
    const consent = service.grantConsent({
      idempotencyKey: "grant-travel",
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      profileId: profile.profileId,
      targetContext: "travel",
      purpose: "personalize-trip",
      fields: ["preferredLanguage", "favoriteArtists", "homeCity"],
    });

    expect(consent).not.toHaveProperty("expiresAt");
    const projection = service.projectProfile({
      profileId: profile.profileId,
      consentId: consent.consentId,
      actorUserId: "user-1",
      targetContext: "travel",
      purpose: "personalize-trip",
      requestedFields: ["preferredLanguage", "favoriteArtists"],
      runId: "run-1",
    });

    expect(fanProfileProjectionSchema.parse(projection)).toEqual(projection);
    expect(projection.fields).toEqual([
      { field: "preferredLanguage", value: "zh-CN" },
      { field: "favoriteArtists", value: ["Example Group"] },
    ]);
    expect(projection.fields.map(({ field }) => field)).not.toContain(
      "homeCity",
    );
    expect(dependencies.audit.records.at(-1)?.action).toBe("profile.projected");
  });

  it("fails closed for target, purpose, field, user, and missing-field mismatches", () => {
    const { service } = createHarness();
    const profile = createProfile(service);
    const consent = service.grantConsent({
      idempotencyKey: "grant-travel",
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      profileId: profile.profileId,
      targetContext: "travel",
      purpose: "personalize-trip",
      fields: ["preferredLanguage"],
    });
    const base = {
      profileId: profile.profileId,
      consentId: consent.consentId,
      actorUserId: "user-1",
      targetContext: "travel" as const,
      purpose: "personalize-trip",
      requestedFields: ["preferredLanguage"] as const,
      runId: "run-1",
    };

    expectCode(
      () => service.projectProfile({ ...base, targetContext: "creative" }),
      "CONSENT_SCOPE_VIOLATION",
    );
    expectCode(
      () => service.projectProfile({ ...base, purpose: "create-storyboard" }),
      "CONSENT_SCOPE_VIOLATION",
    );
    expectCode(
      () => service.projectProfile({ ...base, requestedFields: ["homeCity"] }),
      "CONSENT_SCOPE_VIOLATION",
    );
    expectCode(
      () => service.projectProfile({ ...base, actorUserId: "user-2" }),
      "ACCESS_DENIED",
    );

    service.updatePreferences({
      idempotencyKey: "remove-language",
      profileId: profile.profileId,
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      expectedVersion: 1,
      changes: { preferredLanguage: null },
    });
    expectCode(() => service.projectProfile(base), "CONSENT_SCOPE_VIOLATION");
  });

  it("blocks every new projection immediately after revocation", () => {
    const { service } = createHarness();
    const profile = createProfile(service);
    const consent = service.grantConsent({
      idempotencyKey: "grant-travel",
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      profileId: profile.profileId,
      targetContext: "travel",
      purpose: "personalize-trip",
      fields: ["preferredLanguage"],
    });

    const revoked = service.revokeConsent({
      idempotencyKey: "revoke-travel",
      actorUserId: "user-1",
      actorAgent: "identity-agent",
      consentId: consent.consentId,
    });
    expect(revoked.revokedAt).toBe("2026-08-06T10:00:00Z");
    expectCode(
      () =>
        service.projectProfile({
          profileId: profile.profileId,
          consentId: consent.consentId,
          actorUserId: "user-1",
          targetContext: "travel",
          purpose: "personalize-trip",
          requestedFields: ["preferredLanguage"],
          runId: "run-1",
        }),
      "CONSENT_REVOKED",
    );
  });

  it("rejects invalid consent scopes and unauthorized revocation", () => {
    const { dependencies, service } = createHarness();
    const profile = createProfile(service);
    const command = {
      idempotencyKey: "grant-invalid",
      actorUserId: "user-1",
      actorAgent: "identity-agent" as const,
      profileId: profile.profileId,
      targetContext: "travel" as const,
      purpose: "personalize-trip",
    };

    expectCode(
      () => service.grantConsent({ ...command, fields: [] }),
      "INVALID_COMMAND",
    );
    expectCode(
      () =>
        service.grantConsent({
          ...command,
          fields: ["homeCity", "homeCity"],
        }),
      "INVALID_COMMAND",
    );
    const consent = service.grantConsent({
      ...command,
      idempotencyKey: "grant-valid",
      fields: ["homeCity"],
    });
    expectCode(
      () =>
        service.revokeConsent({
          idempotencyKey: "revoke-cross-user",
          actorUserId: "user-2",
          actorAgent: "identity-agent",
          consentId: consent.consentId,
        }),
      "ACCESS_DENIED",
    );
    expectCode(
      () =>
        service.revokeConsent({
          idempotencyKey: "revoke-missing",
          actorUserId: "user-1",
          actorAgent: "identity-agent",
          consentId: "missing-consent",
        }),
      "CONSENT_NOT_FOUND",
    );
    expect(dependencies.audit.records.at(-1)?.outcome).toBe("denied");
  });
});

describe("idempotency and optimistic concurrency", () => {
  it("reuses an identical command result without duplicate state or audit", () => {
    const { dependencies, service } = createHarness();
    const command = {
      idempotencyKey: "create-user-1",
      actorUserId: "user-1",
      actorAgent: "identity-agent" as const,
      fields: { preferredLanguage: "zh-CN" },
    };

    const first = service.createProfile(command);
    const replay = service.createProfile({
      fields: { preferredLanguage: "zh-CN" },
      actorAgent: "identity-agent",
      actorUserId: "user-1",
      idempotencyKey: "create-user-1",
    });

    expect(replay).toEqual(first);
    expect(dependencies.profiles.saveCount).toBe(1);
    expect(dependencies.audit.records).toHaveLength(1);
  });

  it("rejects reuse of an idempotency key with a different payload", () => {
    const { service } = createHarness();
    createProfile(service);

    expectCode(
      () =>
        service.createProfile({
          idempotencyKey: "create-user-1",
          actorUserId: "user-2",
          actorAgent: "identity-agent",
          fields: { preferredLanguage: "ko-KR" },
        }),
      "IDEMPOTENCY_CONFLICT",
    );
  });

  it("deduplicates preference updates, grants, and revocations", () => {
    const { dependencies, service } = createHarness();
    const profile = createProfile(service);
    const update = {
      idempotencyKey: "update-language",
      profileId: profile.profileId,
      actorUserId: "user-1",
      actorAgent: "identity-agent" as const,
      expectedVersion: 1,
      changes: { preferredLanguage: "ko-KR" },
    };
    expect(service.updatePreferences(update)).toEqual(
      service.updatePreferences(update),
    );

    const grant = {
      idempotencyKey: "grant-creative",
      profileId: profile.profileId,
      actorUserId: "user-1",
      actorAgent: "identity-agent" as const,
      targetContext: "creative" as const,
      purpose: "localize-content",
      fields: ["preferredLanguage"] as const,
    };
    const consent = service.grantConsent(grant);
    expect(service.grantConsent(grant)).toEqual(consent);

    const revoke = {
      idempotencyKey: "revoke-creative",
      consentId: consent.consentId,
      actorUserId: "user-1",
      actorAgent: "identity-agent" as const,
    };
    expect(service.revokeConsent(revoke)).toEqual(
      service.revokeConsent(revoke),
    );

    expect(dependencies.profiles.saveCount).toBe(2);
    expect(dependencies.consents.saveCount).toBe(2);
    expect(dependencies.audit.records).toHaveLength(4);
  });

  it("rejects stale preference updates without modifying the profile", () => {
    const { dependencies, service } = createHarness();
    const profile = createProfile(service);

    expectCode(
      () =>
        service.updatePreferences({
          idempotencyKey: "stale-update",
          profileId: profile.profileId,
          actorUserId: "user-1",
          actorAgent: "identity-agent",
          expectedVersion: 0,
          changes: { homeCity: "Seoul" },
        }),
      "VERSION_CONFLICT",
    );
    expect(dependencies.profiles.profiles.get(profile.profileId)?.version).toBe(
      1,
    );
  });
});
