import { describe, expect, it } from "vitest";

import { createStoryboard, type StoryboardInput } from "../src/index.js";

const validInput = (): StoryboardInput => ({
  storyboardId: "storyboard-1",
  brief: {
    projectId: "project-1",
    requestedDurationMs: 5_000,
    aspectRatio: "9:16",
    allowedAssetIds: ["asset-1", "asset-2"],
  },
  declaredTotalDurationMs: 5_000,
  shots: [
    {
      sequence: 1,
      durationMs: 2_000,
      visual: "Opening shot",
      assetIds: ["asset-1"],
    },
    {
      sequence: 2,
      durationMs: 3_000,
      visual: "Closing shot",
      assetIds: ["asset-2"],
    },
  ],
});

describe("Storyboard", () => {
  it("accepts contiguous shots whose durations and assets match the brief", () => {
    expect(createStoryboard(validInput())).toMatchObject({
      projectId: "project-1",
      totalDurationMs: 5_000,
    });
  });

  it("rejects a declared total that differs from the sum of shot durations", () => {
    const base = validInput();
    const input = {
      ...base,
      shots: [base.shots[0]!, { ...base.shots[1]!, durationMs: 2_500 }],
    };

    expect(() => createStoryboard(input)).toThrowError(
      expect.objectContaining({ code: "STORYBOARD_DURATION_MISMATCH" }),
    );
  });

  it.each([
    ["non-contiguous sequence", { sequence: 3 }],
    ["zero duration", { durationMs: 0 }],
  ])("rejects a shot with %s", (_label, patch) => {
    const base = validInput();
    expect(() =>
      createStoryboard({
        ...base,
        shots: [base.shots[0]!, { ...base.shots[1]!, ...patch }],
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_STORYBOARD" }));
  });

  it.each([
    ["an asset outside the brief", ["asset-3"]],
    ["a duplicate asset", ["asset-2", "asset-2"]],
  ])("rejects %s", (_label, assetIds) => {
    const base = validInput();
    expect(() =>
      createStoryboard({
        ...base,
        shots: [base.shots[0]!, { ...base.shots[1]!, assetIds }],
      }),
    ).toThrowError(
      expect.objectContaining({ code: "ASSET_REFERENCE_NOT_ALLOWED" }),
    );
  });
});
