import { describe, expect, expectTypeOf, it } from "vitest";

import {
  gatewaySchemaVersion,
  isGatewayAgentType,
  type GatewayErrorV1,
  type GatewayEventV1,
  type StartRunRequestV1,
  type StartRunResponseV1,
} from "../src/index.js";

describe("Web and connector public contract", () => {
  it("exposes versioned request, response, error, and event types", () => {
    expect(gatewaySchemaVersion).toBe("1.0");
    expect(isGatewayAgentType("travel-agent")).toBe(true);
    expect(isGatewayAgentType("workspace-agent")).toBe(false);
    expectTypeOf<StartRunRequestV1>().toBeObject();
    expectTypeOf<StartRunResponseV1>().toBeObject();
    expectTypeOf<GatewayErrorV1>().toBeObject();
    expectTypeOf<GatewayEventV1>().toBeObject();
  });
});
