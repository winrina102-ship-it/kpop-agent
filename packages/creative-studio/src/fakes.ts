import type { ArtifactEnvelopeV1 } from "@kpop-workspace/domain-contracts";

import type {
  ArtifactReaderPort,
  AuditPort,
  AuditRecord,
  ClockPort,
  IdempotencyClaim,
  IdempotencyPort,
  SubmitProviderRequest,
  VideoJobRepositoryPort,
  VideoProviderPort,
} from "./ports.js";
import type { VideoJobSnapshot } from "./video-job.js";

export class FixedClock implements ClockPort {
  public constructor(private readonly instant: string) {}
  public now(): string {
    return this.instant;
  }
}

export class FakeAudit implements AuditPort {
  public readonly records: AuditRecord[] = [];
  public record(record: AuditRecord): Promise<void> {
    this.records.push({ ...record });
    return Promise.resolve();
  }
}

export class FakeVideoProvider implements VideoProviderPort {
  public readonly submitCalls: SubmitProviderRequest[] = [];
  public readonly cancelCalls: string[] = [];
  public submitError: Error | undefined;

  public submit(
    request: SubmitProviderRequest,
  ): Promise<{ providerJobId: string }> {
    this.submitCalls.push(request);
    if (this.submitError !== undefined) {
      return Promise.reject(this.submitError);
    }
    return Promise.resolve({ providerJobId: `provider-${request.jobId}` });
  }

  public cancel(providerJobId: string): Promise<void> {
    this.cancelCalls.push(providerJobId);
    return Promise.resolve();
  }
}

export class InMemoryVideoJobRepository implements VideoJobRepositoryPort {
  private readonly jobs = new Map<string, VideoJobSnapshot>();
  public get(jobId: string): Promise<VideoJobSnapshot | undefined> {
    const job = this.jobs.get(jobId);
    return Promise.resolve(job === undefined ? undefined : { ...job });
  }
  public save(job: VideoJobSnapshot): Promise<void> {
    this.jobs.set(job.jobId, { ...job });
    return Promise.resolve();
  }
}

interface IdempotencyRecord {
  fingerprint: string;
  jobId?: string;
}

export class InMemoryIdempotency implements IdempotencyPort {
  private readonly records = new Map<string, IdempotencyRecord>();

  public claim(key: string, fingerprint: string): Promise<IdempotencyClaim> {
    const record = this.records.get(key);
    if (record === undefined) {
      this.records.set(key, { fingerprint });
      return Promise.resolve({ kind: "claimed" });
    }
    if (record.fingerprint !== fingerprint) {
      return Promise.resolve({ kind: "conflict" });
    }
    return Promise.resolve(
      record.jobId === undefined
        ? { kind: "conflict" }
        : { kind: "existing", jobId: record.jobId },
    );
  }

  public complete(key: string, jobId: string): Promise<void> {
    const record = this.records.get(key);
    if (record !== undefined) {
      this.records.set(key, { ...record, jobId });
    }
    return Promise.resolve();
  }

  public release(key: string, fingerprint: string): Promise<void> {
    const record = this.records.get(key);
    if (record?.fingerprint === fingerprint && record.jobId === undefined) {
      this.records.delete(key);
    }
    return Promise.resolve();
  }
}

export class FakeArtifactReader implements ArtifactReaderPort {
  private readonly artifacts = new Map<string, ArtifactEnvelopeV1>();
  public add(artifactId: string, artifact: ArtifactEnvelopeV1): void {
    this.artifacts.set(artifactId, artifact);
  }
  public getAuthorizedArtifact(
    artifactId: string,
  ): Promise<ArtifactEnvelopeV1 | undefined> {
    return Promise.resolve(this.artifacts.get(artifactId));
  }
}
