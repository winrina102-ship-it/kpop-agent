/**
 * Stable signal used by TimeoutPort adapters without exposing timer or vendor
 * implementation details to the application service.
 */
export class HostTimeoutError extends Error {
  constructor() {
    super("Agent host operation timed out");
    this.name = "HostTimeoutError";
  }
}
