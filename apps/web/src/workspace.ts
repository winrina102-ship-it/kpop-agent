import type {
  GatewayAgentType,
  GatewayEventV1,
  StartRunRequestV1,
  StartRunResponseV1,
} from "@kpop-workspace/gateway-contracts";

export interface GatewayClient {
  startRun(request: StartRunRequestV1): Promise<StartRunResponseV1>;
  readEvents(
    runId: string,
    afterCursor: number,
  ): Promise<readonly GatewayEventV1[]>;
  cancelRun(runId: string): Promise<void>;
}

export interface ArtifactSummary {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

export interface WorkspaceShellProps {
  readonly gateway: GatewayClient;
  readonly createIdempotencyKey?: (agent: GatewayAgentType) => string;
}
