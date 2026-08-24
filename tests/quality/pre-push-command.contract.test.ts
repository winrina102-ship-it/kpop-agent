import { access, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(import.meta.dirname, "../..");

describe("pre-push command contract", () => {
  it("publishes real MDD, E2E, and pre-push commands", async () => {
    const manifest = JSON.parse(
      await readFile(path.join(repositoryRoot, "package.json"), "utf8"),
    ) as { scripts?: Record<string, string> };

    expect(manifest.scripts?.["mdd:check"]).toBe(
      "node scripts/quality/mdd-check.mjs",
    );
    expect(manifest.scripts?.["test:e2e"]).toBe(
      "node scripts/quality/run-e2e-branches.mjs",
    );
    expect(manifest.scripts?.["quality:pre-push"]).toBe(
      "node scripts/quality/pre-push.mjs",
    );
  });

  it("publishes an independently reported E2E entry for every original branch", async () => {
    const runner = await readFile(
      path.join(repositoryRoot, "scripts/quality/run-e2e-branches.mjs"),
      "utf8",
    );
    const branches = [
      "codex/contracts-domain-baseline",
      "codex/identity-fan-profile-domain",
      "codex/information-acquisition-domain",
      "codex/agent-workspace-domain",
      "codex/fan-discovery-domain",
      "codex/creative-studio-domain",
      "codex/agent-gateway-baseline",
      "codex/trip-planning-domain",
      "codex/web-workspace-shell",
      "codex/telegram-connector",
      "codex/browser-connector",
    ];

    for (const branch of branches) expect(runner).toContain(branch);
    expect(runner).toContain("tests/e2e/travel-creative.e2e.test.ts");
    expect(runner).toContain("tests/e2e/web-gateway.e2e.test.tsx");
    expect(runner).toContain("e2e-branches.json");
    expect(runner).toContain("continueAfterFailure");
  });

  it("provides executable versioned quality entrypoints", async () => {
    for (const relativePath of [
      "scripts/quality/mdd-check.mjs",
      "scripts/quality/pre-push.mjs",
      ".githooks/pre-push",
    ]) {
      await expect(
        access(path.join(repositoryRoot, relativePath), constants.R_OK),
      ).resolves.toBeUndefined();
    }

    const hook = await readFile(
      path.join(repositoryRoot, ".githooks/pre-push"),
      "utf8",
    );
    expect(hook).toContain("pnpm quality:pre-push");
    await expect(
      access(path.join(repositoryRoot, ".githooks/pre-push"), constants.X_OK),
    ).resolves.toBeUndefined();
  });

  it("runs the pre-push pipeline for pull requests", async () => {
    const workflow = await readFile(
      path.join(repositoryRoot, ".github/workflows/quality.yml"),
      "utf8",
    );

    expect(workflow).toContain("pull_request:");
    expect(workflow).toMatch(/jobs:\s+mdd-and-e2e:/);
    expect(workflow).toContain("github.event_name == 'pull_request'");
    expect(workflow).toContain("pnpm quality:pre-push");
  });

  it("runs all integration and E2E tests after changes reach main", async () => {
    const workflow = await readFile(
      path.join(repositoryRoot, ".github/workflows/quality.yml"),
      "utf8",
    );

    expect(workflow).toMatch(/push:\s+branches:\s+- main/);
    expect(workflow).toContain(
      "github.event_name == 'push' && github.ref == 'refs/heads/main'",
    );
    expect(workflow).toContain("pnpm test:integration");
    expect(workflow).toContain("pnpm test:e2e");
  });
});
