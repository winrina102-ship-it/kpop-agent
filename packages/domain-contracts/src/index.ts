import { code as findCurrency } from "currency-codes";
import { z } from "zod";

export const schemaVersionV1 = z.literal("1.0");

export const opaqueIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .brand<"OpaqueId">();
export type OpaqueId = z.infer<typeof opaqueIdSchema>;

export const utcTimestampSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u)
  .refine((value) => !Number.isNaN(Date.parse(value)), "Invalid UTC timestamp");
export type UtcTimestamp = z.infer<typeof utcTimestampSchema>;

export const ianaTimeZoneSchema = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    return value.includes("/") || value === "UTC";
  } catch {
    return false;
  }
}, "Invalid IANA time zone");

export const languageTagSchema = z.string().refine((value) => {
  try {
    return new Intl.Locale(value).toString() === value;
  } catch {
    return false;
  }
}, "Invalid BCP 47 language tag");

export const currencyCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/u)
  .refine(
    (value) => findCurrency(value) !== undefined,
    "Invalid ISO 4217 currency code",
  );

export const moneySchema = z.strictObject({
  currency: currencyCodeSchema,
  minorAmount: z.number().int(),
});
export type MoneyV1 = z.infer<typeof moneySchema>;

export const agentTypeSchema = z.enum([
  "identity-agent",
  "information-acquisition-agent",
  "fan-discovery-agent",
  "travel-agent",
  "creative-agent",
  "workspace-agent",
  "gateway-agent",
  "connector-agent",
]);
export type AgentType = z.infer<typeof agentTypeSchema>;

export const boundedContextSchema = z.enum([
  "identity",
  "information-acquisition",
  "fan-discovery",
  "travel",
  "creative",
  "workspace",
  "gateway",
  "connector",
]);
export type BoundedContext = z.infer<typeof boundedContextSchema>;

export const evidenceSchema = z.strictObject({
  sourceId: opaqueIdSchema,
  sourceUri: z.url(),
  title: z.string().trim().min(1),
  observedAt: utcTimestampSchema,
  claim: z.string().trim().min(1),
});
export type EvidenceV1 = z.infer<typeof evidenceSchema>;

export const profileFieldSchema = z.enum([
  "displayName",
  "preferredLanguage",
  "favoriteArtists",
  "homeCity",
  "accessibilityNeeds",
  "dietaryPreferences",
  "budgetPreferences",
]);
export type ProfileField = z.infer<typeof profileFieldSchema>;

const uniqueOpaqueIds = z
  .array(opaqueIdSchema)
  .refine(
    (values) => new Set(values).size === values.length,
    "IDs must be unique",
  );
const uniqueProfileFields = z
  .array(profileFieldSchema)
  .refine(
    (values) => new Set(values).size === values.length,
    "Profile fields must be unique",
  );

export const consentContextSchema = z.strictObject({
  consentId: opaqueIdSchema,
  grantedBy: opaqueIdSchema,
  grantedAt: utcTimestampSchema,
  sourceContext: boundedContextSchema,
  targetContext: boundedContextSchema,
  artifactIds: uniqueOpaqueIds,
  profileFields: uniqueProfileFields.optional(),
  purpose: z.string().trim().min(1).max(200),
  revokedAt: utcTimestampSchema.optional(),
});
export type ConsentContextV1 = z.infer<typeof consentContextSchema>;

const envelopeMetadataShape = {
  schemaVersion: schemaVersionV1,
  id: opaqueIdSchema,
  producer: agentTypeSchema,
  runId: opaqueIdSchema,
  createdAt: utcTimestampSchema,
  language: languageTagSchema,
  evidence: z.array(evidenceSchema).min(1),
};

const concertFactsArtifactSchema = z.strictObject({
  ...envelopeMetadataShape,
  artifactType: z.literal("concert-facts"),
  payload: z.strictObject({
    concertId: opaqueIdSchema,
    artistName: z.string().trim().min(1),
    venue: z.string().trim().min(1),
    city: z.string().trim().min(1),
    startsAt: utcTimestampSchema,
    timezone: ianaTimeZoneSchema,
    verificationStatus: z.enum([
      "unverified",
      "partially-verified",
      "verified",
      "disputed",
    ]),
  }),
});

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine(
    (value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)),
    "Invalid ISO date",
  );

const tripGuideArtifactSchema = z
  .strictObject({
    ...envelopeMetadataShape,
    artifactType: z.literal("trip-guide"),
    payload: z.strictObject({
      origin: z.string().trim().min(1),
      destination: z.string().trim().min(1),
      startsOn: isoDateSchema,
      endsOn: isoDateSchema,
      timezone: ianaTimeZoneSchema,
      budget: moneySchema,
      summary: z.string().trim().min(1),
    }),
  })
  .refine((value) => value.payload.endsOn >= value.payload.startsOn, {
    message: "Trip end date must not precede start date",
    path: ["payload", "endsOn"],
  });

const storyboardArtifactSchema = z.strictObject({
  ...envelopeMetadataShape,
  artifactType: z.literal("storyboard"),
  payload: z.strictObject({
    title: z.string().trim().min(1),
    scenes: z
      .array(
        z.strictObject({
          sequence: z.number().int().positive(),
          durationMs: z.number().int().positive(),
          visual: z.string().trim().min(1),
          narration: z.string().trim().min(1).optional(),
        }),
      )
      .min(1),
  }),
});

const promptPackArtifactSchema = z.strictObject({
  ...envelopeMetadataShape,
  artifactType: z.literal("prompt-pack"),
  payload: z.strictObject({
    prompts: z
      .array(
        z.strictObject({
          name: z.string().trim().min(1),
          text: z.string().trim().min(1),
          negativePrompt: z.string().trim().min(1).optional(),
        }),
      )
      .min(1),
  }),
});

export const verificationStatusSchema = z.enum([
  "unverified",
  "partially-verified",
  "verified",
  "disputed",
]);
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

const verificationReportArtifactSchema = z.strictObject({
  ...envelopeMetadataShape,
  artifactType: z.literal("verification-report"),
  payload: z.strictObject({
    subject: z.string().trim().min(1),
    status: verificationStatusSchema,
    findings: z
      .array(
        z.strictObject({
          claim: z.string().trim().min(1),
          result: z.enum([
            "supported",
            "unsupported",
            "inconclusive",
            "conflicting",
          ]),
          evidenceSourceIds: uniqueOpaqueIds.min(1),
        }),
      )
      .min(1),
  }),
});

export const artifactEnvelopeSchema = z.union([
  concertFactsArtifactSchema,
  tripGuideArtifactSchema,
  storyboardArtifactSchema,
  promptPackArtifactSchema,
  verificationReportArtifactSchema,
]);
export type ArtifactEnvelopeV1 = z.infer<typeof artifactEnvelopeSchema>;

const activeConsentMatchesHandoff = (
  value: z.infer<typeof handoffEnvelopeBaseSchema>,
  context: z.RefinementCtx,
): void => {
  if (value.consent.revokedAt !== undefined) {
    context.addIssue({
      code: "custom",
      message: "Consent is revoked",
      path: ["consent", "revokedAt"],
    });
  }
  for (const field of ["sourceContext", "targetContext", "purpose"] as const) {
    if (value[field] !== value.consent[field]) {
      context.addIssue({
        code: "custom",
        message: `Consent ${field} does not match`,
        path: ["consent", field],
      });
    }
  }
  const handoffIds = new Set(value.artifactIds);
  const consentIds = new Set(value.consent.artifactIds);
  if (
    handoffIds.size !== consentIds.size ||
    [...handoffIds].some((artifactId) => !consentIds.has(artifactId))
  ) {
    context.addIssue({
      code: "custom",
      message: "Consent artifact scope must exactly match the handoff",
      path: ["consent", "artifactIds"],
    });
  }
};

const handoffEnvelopeBaseSchema = z.strictObject({
  schemaVersion: schemaVersionV1,
  id: opaqueIdSchema,
  producer: agentTypeSchema,
  runId: opaqueIdSchema,
  createdAt: utcTimestampSchema,
  evidence: z.array(evidenceSchema).min(1),
  sourceContext: boundedContextSchema,
  targetContext: boundedContextSchema,
  artifactIds: uniqueOpaqueIds.min(1),
  purpose: z.string().trim().min(1).max(200),
  consent: consentContextSchema,
});

export const handoffEnvelopeSchema = handoffEnvelopeBaseSchema.superRefine(
  activeConsentMatchesHandoff,
);
export type HandoffEnvelopeV1 = z.infer<typeof handoffEnvelopeSchema>;

export const factSubjectRefSchema = z.strictObject({
  subjectType: z.enum([
    "artist",
    "group",
    "member",
    "concert",
    "venue",
    "trip",
    "creative-work",
  ]),
  subjectId: opaqueIdSchema,
  label: z.string().trim().min(1).optional(),
});
export type FactSubjectRef = z.infer<typeof factSubjectRefSchema>;

export const verifiedFactProjectionSchema = z.strictObject({
  schemaVersion: schemaVersionV1,
  projectionId: opaqueIdSchema,
  producer: agentTypeSchema,
  runId: opaqueIdSchema,
  createdAt: utcTimestampSchema,
  subject: factSubjectRefSchema,
  predicate: z.string().trim().min(1),
  value: z.json(),
  verificationStatus: verificationStatusSchema,
  evidence: z.array(evidenceSchema).min(1),
});
export type VerifiedFactProjectionV1 = z.infer<
  typeof verifiedFactProjectionSchema
>;

const fanProfileProjectionBaseSchema = z.strictObject({
  schemaVersion: schemaVersionV1,
  projectionId: opaqueIdSchema,
  subjectUserId: opaqueIdSchema,
  producer: z.literal("identity-agent"),
  runId: opaqueIdSchema,
  createdAt: utcTimestampSchema,
  targetContext: boundedContextSchema,
  fields: z
    .array(z.strictObject({ field: profileFieldSchema, value: z.json() }))
    .min(1)
    .refine(
      (fields) =>
        new Set(fields.map(({ field }) => field)).size === fields.length,
      {
        message: "Projected profile fields must be unique",
      },
    ),
  consent: consentContextSchema,
});

export const fanProfileProjectionSchema =
  fanProfileProjectionBaseSchema.superRefine((value, context) => {
    if (value.consent.revokedAt !== undefined) {
      context.addIssue({
        code: "custom",
        message: "Consent is revoked",
        path: ["consent", "revokedAt"],
      });
    }
    if (
      value.consent.grantedBy !== value.subjectUserId ||
      value.consent.sourceContext !== "identity" ||
      value.consent.targetContext !== value.targetContext
    ) {
      context.addIssue({
        code: "custom",
        message: "Consent does not match profile projection",
        path: ["consent"],
      });
    }
    const allowed = new Set(value.consent.profileFields ?? []);
    for (const { field } of value.fields) {
      if (!allowed.has(field)) {
        context.addIssue({
          code: "custom",
          message: `Profile field ${field} is outside consent scope`,
          path: ["fields"],
        });
      }
    }
  });
export type FanProfileProjectionV1 = z.infer<typeof fanProfileProjectionSchema>;

export const domainEventMetadataSchema = z.strictObject({
  schemaVersion: schemaVersionV1,
  eventId: opaqueIdSchema,
  eventName: z
    .string()
    .regex(/^[A-Z][A-Za-z0-9]*ed$/u, "Domain event names must use past tense"),
  producer: agentTypeSchema,
  runId: opaqueIdSchema,
  occurredAt: utcTimestampSchema,
  correlationId: opaqueIdSchema.optional(),
  causationId: opaqueIdSchema.optional(),
});
export type DomainEventMetadataV1 = z.infer<typeof domainEventMetadataSchema>;

export const contractErrorSchema = z.strictObject({
  schemaVersion: schemaVersionV1,
  code: z.enum([
    "VALIDATION_FAILED",
    "UNSUPPORTED_SCHEMA_VERSION",
    "CONSENT_REQUIRED",
    "CONSENT_REVOKED",
    "HANDOFF_SCOPE_VIOLATION",
  ]),
  category: z.enum([
    "validation",
    "compatibility",
    "authorization",
    "domain",
    "infrastructure",
  ]),
  message: z.string().trim().min(1),
  retryable: z.boolean(),
  details: z.record(z.string(), z.json()).optional(),
});
export type ContractErrorV1 = z.infer<typeof contractErrorSchema>;
