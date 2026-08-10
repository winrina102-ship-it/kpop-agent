import { describe, expect, it } from "vitest";

import { VideoJob } from "../src/index.js";

describe("VideoJob", () => {
  it("moves through the successful provider lifecycle", () => {
    const job = VideoJob.request("job-1", "project-1");
    job.submit("provider-job-1");
    job.start();
    job.succeed();
    expect(job.snapshot).toMatchObject({
      state: "succeeded",
      providerJobId: "provider-job-1",
    });
  });

  it("supports failure after submission", () => {
    const job = VideoJob.request("job-1", "project-1");
    job.submit("provider-job-1");
    job.fail();
    expect(job.snapshot.state).toBe("failed");
  });

  it.each(["succeeded", "failed"] as const)(
    "rejects cancellation from terminal state %s",
    (terminalState) => {
      const job = VideoJob.request("job-1", "project-1");
      job.submit("provider-job-1");
      if (terminalState === "succeeded") {
        job.start();
        job.succeed();
      } else {
        job.fail();
      }
      expect(() => job.cancel()).toThrowError(
        expect.objectContaining({ code: "INVALID_VIDEO_JOB_TRANSITION" }),
      );
    },
  );

  it("treats repeated cancellation as an idempotent state operation", () => {
    const job = VideoJob.request("job-1", "project-1");
    job.cancel();
    job.cancel();
    expect(job.snapshot.state).toBe("cancelled");
  });
});
