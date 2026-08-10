import type {
  FxQuote,
  FxRatePort,
  OptionSearchPort,
  OptionSearchQuery,
  RoundingPort,
} from "./application.js";
import type { TripOptionCandidate } from "./domain.js";

export class HalfUpRoundingFake implements RoundingPort {
  round(numerator: bigint, denominator: bigint): bigint {
    return (numerator * 2n + denominator) / (denominator * 2n);
  }
}

export class FixedFxRateFake implements FxRatePort {
  constructor(private readonly quotes: readonly FxQuote[]) {}

  quote(from: string, to: string, at: string): Promise<FxQuote> {
    const quote = this.quotes.find(
      (item) => item.from === from && item.to === to && item.quotedAt <= at,
    );
    if (quote === undefined)
      throw new Error(`No FX quote for ${from}/${to} at ${at}`);
    return Promise.resolve(quote);
  }
}

export class FixedOptionSearchFake implements OptionSearchPort {
  readonly queries: OptionSearchQuery[] = [];

  constructor(public candidates: readonly TripOptionCandidate[]) {}

  search(query: OptionSearchQuery): Promise<readonly TripOptionCandidate[]> {
    this.queries.push(query);
    return Promise.resolve(this.candidates);
  }
}
