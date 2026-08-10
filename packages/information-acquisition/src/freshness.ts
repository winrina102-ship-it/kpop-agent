import { DomainRuleError, type FactObservation } from "./domain.js";

export interface Clock {
  now(): string;
}

export class FixedClock implements Clock {
  constructor(private readonly timestamp: string) {}

  now(): string {
    return this.timestamp;
  }
}

export interface TtlPolicy {
  ttlMsFor(predicate: string): number;
}

export class PredicateTtlPolicy implements TtlPolicy {
  constructor(
    private readonly ttlByPredicate: Readonly<Record<string, number>>,
    private readonly defaultTtlMs = 72 * 60 * 60 * 1000,
  ) {}

  ttlMsFor(predicate: string): number {
    const ttl = this.ttlByPredicate[predicate] ?? this.defaultTtlMs;
    if (!Number.isFinite(ttl) || ttl < 0) {
      throw new RangeError(
        `TTL for ${predicate} must be a non-negative number`,
      );
    }
    return ttl;
  }
}

export interface Freshness {
  fresh: boolean;
  ageMs: number;
  ttlMs: number;
}

export const evaluateFreshness = (
  observation: FactObservation,
  clock: Clock,
  ttlPolicy: TtlPolicy,
): Freshness => {
  const ageMs = Date.parse(clock.now()) - Date.parse(observation.observedAt);
  if (ageMs < 0) {
    throw new DomainRuleError(
      "FUTURE_OBSERVATION",
      "observedAt cannot be later than the injected clock",
    );
  }
  const ttlMs = ttlPolicy.ttlMsFor(observation.predicate);
  return { fresh: ageMs <= ttlMs, ageMs, ttlMs };
};
