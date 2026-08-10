import { Concert, type ConcertObservation } from "./domain.js";
import type { ConcertRepository } from "./application.js";

export class InMemoryConcertRepository implements ConcertRepository {
  readonly #concerts = new Map<string, Concert>();

  findById(id: string): Promise<Concert | undefined> {
    return Promise.resolve(this.#concerts.get(id));
  }

  list(): Promise<readonly Concert[]> {
    return Promise.resolve([...this.#concerts.values()]);
  }

  save(concert: Concert): Promise<void> {
    this.#concerts.set(concert.id, concert);
    return Promise.resolve();
  }

  seed(observation: ConcertObservation): void {
    const concert = new Concert(observation);
    this.#concerts.set(concert.id, concert);
  }
}
