import { describe, expect, it } from "vitest";

import {
  approveLocalization,
  preparePromptPack,
  type LocalizationReviewInput,
} from "../src/index.js";

const validLocalization = (): LocalizationReviewInput => ({
  sourceCopy: "BLACKPINK in Seoul",
  localizedCopy: {
    zh: "BLACKPINK 在首尔",
    ko: "BLACKPINK 서울 공연",
    en: "BLACKPINK in Seoul",
  },
  termLocks: [
    {
      key: "artist",
      spellings: { zh: "BLACKPINK", ko: "BLACKPINK", en: "BLACKPINK" },
    },
    {
      key: "place",
      spellings: { zh: "首尔", ko: "서울", en: "Seoul" },
    },
  ],
});

describe("Localization approval", () => {
  it("approves zh, ko, and en copy when all locked terms remain exact", () => {
    expect(approveLocalization(validLocalization()).lockedTermKeys).toEqual([
      "artist",
      "place",
    ]);
  });

  it("rejects missing language coverage", () => {
    const input = validLocalization();
    expect(() =>
      approveLocalization({
        ...input,
        localizedCopy: {
          zh: input.localizedCopy.zh,
          ko: input.localizedCopy.ko,
        },
      }),
    ).toThrowError(
      expect.objectContaining({ code: "LOCALIZATION_LANGUAGE_COVERAGE" }),
    );
  });

  it("rejects a localized spelling that changes a locked term", () => {
    const input = validLocalization();
    expect(() =>
      approveLocalization({
        ...input,
        localizedCopy: { ...input.localizedCopy, en: "Black Pink in Seoul" },
      }),
    ).toThrowError(
      expect.objectContaining({ code: "LOCALIZATION_TERM_LOCK_VIOLATION" }),
    );
  });
});

describe("Provider prompt capabilities", () => {
  it("reports every unsupported capability without dropping requested parameters", () => {
    const pack = preparePromptPack(
      {
        provider: "fake-video",
        version: "2026-08",
        maxDurationMs: 4_000,
        aspectRatios: ["16:9"],
        supportsNegativePrompt: false,
        supportsAudio: false,
      },
      {
        durationMs: 5_000,
        aspectRatio: "9:16",
        negativePrompt: "watermark",
        requiresAudio: true,
      },
      ["A concert lightstick sequence"],
    );

    expect(pack).toMatchObject({
      provider: "fake-video",
      providerVersion: "2026-08",
      parameters: { durationMs: 5_000, aspectRatio: "9:16" },
      unsupportedCapabilities: [
        "duration",
        "aspect-ratio",
        "negative-prompt",
        "audio",
      ],
    });
  });

  it("returns no unsupported capabilities for a compatible request", () => {
    expect(
      preparePromptPack(
        {
          provider: "fake-video",
          version: "v1",
          maxDurationMs: 5_000,
          aspectRatios: ["9:16"],
          supportsNegativePrompt: true,
          supportsAudio: true,
        },
        { durationMs: 5_000, aspectRatio: "9:16", requiresAudio: true },
        ["prompt"],
      ).unsupportedCapabilities,
    ).toEqual([]);
  });
});
