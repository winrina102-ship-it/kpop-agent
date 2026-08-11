export type CreativeStudioErrorCode =
  | "INVALID_STORYBOARD"
  | "STORYBOARD_DURATION_MISMATCH"
  | "ASSET_REFERENCE_NOT_ALLOWED"
  | "LOCALIZATION_LANGUAGE_COVERAGE"
  | "LOCALIZATION_TERM_LOCK_VIOLATION"
  | "INVALID_VIDEO_JOB_TRANSITION"
  | "PERMISSION_DENIED"
  | "CONFIRMATION_REQUIRED"
  | "IDEMPOTENCY_CONFLICT"
  | "VIDEO_JOB_NOT_FOUND";

export class CreativeStudioError extends Error {
  public constructor(
    public readonly code: CreativeStudioErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CreativeStudioError";
  }
}
