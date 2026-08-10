import { CreativeStudioError } from "./errors.js";

export type AssetId = string;

export interface CreativeBrief {
  projectId: string;
  requestedDurationMs: number;
  aspectRatio: string;
  allowedAssetIds: readonly AssetId[];
}

export interface ShotInput {
  sequence: number;
  durationMs: number;
  visual: string;
  assetIds: readonly AssetId[];
}

export interface StoryboardInput {
  storyboardId: string;
  brief: CreativeBrief;
  declaredTotalDurationMs: number;
  shots: readonly ShotInput[];
}

export interface Storyboard {
  storyboardId: string;
  projectId: string;
  totalDurationMs: number;
  shots: readonly ShotInput[];
}

const invalidStoryboard = (message: string): never => {
  throw new CreativeStudioError("INVALID_STORYBOARD", message);
};

export const createStoryboard = (input: StoryboardInput): Storyboard => {
  if (
    input.storyboardId.trim() === "" ||
    input.brief.projectId.trim() === "" ||
    input.brief.aspectRatio.trim() === ""
  ) {
    invalidStoryboard("Storyboard, project, and aspect ratio are required");
  }
  if (
    !Number.isInteger(input.brief.requestedDurationMs) ||
    input.brief.requestedDurationMs <= 0 ||
    input.shots.length === 0
  ) {
    invalidStoryboard("Storyboard requires a positive duration and shots");
  }

  const allowedAssets = new Set(input.brief.allowedAssetIds);
  let summedDurationMs = 0;
  for (const [index, shot] of input.shots.entries()) {
    if (
      shot.sequence !== index + 1 ||
      !Number.isInteger(shot.durationMs) ||
      shot.durationMs <= 0 ||
      shot.visual.trim() === ""
    ) {
      invalidStoryboard("Shots must be contiguous, positive, and described");
    }
    if (new Set(shot.assetIds).size !== shot.assetIds.length) {
      throw new CreativeStudioError(
        "ASSET_REFERENCE_NOT_ALLOWED",
        `Shot ${String(shot.sequence)} contains duplicate asset references`,
      );
    }
    for (const assetId of shot.assetIds) {
      if (!allowedAssets.has(assetId)) {
        throw new CreativeStudioError(
          "ASSET_REFERENCE_NOT_ALLOWED",
          `Asset ${assetId} is not authorized by the brief`,
        );
      }
    }
    summedDurationMs += shot.durationMs;
  }

  if (
    !Number.isInteger(input.declaredTotalDurationMs) ||
    input.declaredTotalDurationMs !== summedDurationMs ||
    input.declaredTotalDurationMs !== input.brief.requestedDurationMs
  ) {
    throw new CreativeStudioError(
      "STORYBOARD_DURATION_MISMATCH",
      "Declared, requested, and summed shot durations must match",
    );
  }

  return {
    storyboardId: input.storyboardId,
    projectId: input.brief.projectId,
    totalDurationMs: summedDurationMs,
    shots: input.shots.map((shot) => ({
      ...shot,
      assetIds: [...shot.assetIds],
    })),
  };
};
