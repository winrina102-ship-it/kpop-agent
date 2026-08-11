import { CreativeStudioError } from "./errors.js";

export type VideoJobState =
  "requested" | "submitted" | "running" | "succeeded" | "failed" | "cancelled";

export interface VideoJobSnapshot {
  jobId: string;
  projectId: string;
  state: VideoJobState;
  providerJobId?: string;
}

export class VideoJob {
  private constructor(private snapshotValue: VideoJobSnapshot) {}

  public static request(jobId: string, projectId: string): VideoJob {
    return new VideoJob({ jobId, projectId, state: "requested" });
  }

  public static restore(snapshot: VideoJobSnapshot): VideoJob {
    return new VideoJob({ ...snapshot });
  }

  public get snapshot(): VideoJobSnapshot {
    return { ...this.snapshotValue };
  }

  public submit(providerJobId: string): void {
    this.move("submitted", ["requested"], providerJobId);
  }

  public start(): void {
    this.move("running", ["submitted"]);
  }

  public succeed(): void {
    this.move("succeeded", ["running"]);
  }

  public fail(): void {
    this.move("failed", ["submitted", "running"]);
  }

  public cancel(): void {
    if (this.snapshotValue.state === "cancelled") {
      return;
    }
    this.move("cancelled", ["requested", "submitted", "running"]);
  }

  private move(
    state: VideoJobState,
    allowedFrom: readonly VideoJobState[],
    providerJobId?: string,
  ): void {
    if (!allowedFrom.includes(this.snapshotValue.state)) {
      throw new CreativeStudioError(
        "INVALID_VIDEO_JOB_TRANSITION",
        `Cannot move video job from ${this.snapshotValue.state} to ${state}`,
      );
    }
    this.snapshotValue = {
      ...this.snapshotValue,
      state,
      ...(providerJobId === undefined ? {} : { providerJobId }),
    };
  }
}
