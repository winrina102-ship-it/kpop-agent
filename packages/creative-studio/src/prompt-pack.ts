export interface ProviderCapability {
  provider: string;
  version: string;
  maxDurationMs: number;
  aspectRatios: readonly string[];
  supportsNegativePrompt: boolean;
  supportsAudio: boolean;
}

export interface PromptCapabilityRequest {
  durationMs: number;
  aspectRatio: string;
  negativePrompt?: string;
  requiresAudio: boolean;
}

export type UnsupportedCapability =
  "duration" | "aspect-ratio" | "negative-prompt" | "audio";

export interface PromptPack {
  provider: string;
  providerVersion: string;
  parameters: PromptCapabilityRequest;
  prompts: readonly string[];
  unsupportedCapabilities: readonly UnsupportedCapability[];
}

export const preparePromptPack = (
  capability: ProviderCapability,
  request: PromptCapabilityRequest,
  prompts: readonly string[],
): PromptPack => {
  const unsupportedCapabilities: UnsupportedCapability[] = [];
  if (request.durationMs > capability.maxDurationMs) {
    unsupportedCapabilities.push("duration");
  }
  if (!capability.aspectRatios.includes(request.aspectRatio)) {
    unsupportedCapabilities.push("aspect-ratio");
  }
  if (
    request.negativePrompt !== undefined &&
    !capability.supportsNegativePrompt
  ) {
    unsupportedCapabilities.push("negative-prompt");
  }
  if (request.requiresAudio && !capability.supportsAudio) {
    unsupportedCapabilities.push("audio");
  }
  return {
    provider: capability.provider,
    providerVersion: capability.version,
    parameters: { ...request },
    prompts: [...prompts],
    unsupportedCapabilities,
  };
};
