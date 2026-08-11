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
      "vitest run --config tests/e2e/vitest.config.ts",
    );
    expect(manifest.scripts?.["quality:pre-push"]).toBe(
      "node scripts/quality/pre-push.mjs",
    );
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

  it("runs the same pre-push pipeline in CI", async () => {
    const workflow = await readFile(
      path.join(repositoryRoot, ".github/workflows/quality.yml"),
      "utf8",
    );

    expect(workflow).toContain("pnpm quality:pre-push");
  });

  it("uses Node 24 for the workflow and every JavaScript action runtime", async () => {
    const workflow = await readFile(
      path.join(repositoryRoot, ".github/workflows/quality.yml"),
      "utf8",
    );

    expect(workflow).toContain("actions/checkout@v7");
    expect(workflow).toContain("pnpm/action-setup@v6");
    expect(workflow).toContain("actions/setup-node@v7");
    expect(workflow).toContain("node-version: 24");
    expect(workflow).toContain("actions/upload-artifact@v7");
    expect(workflow).not.toMatch(/@v4\b|node-version:\s*22\b/);
  });
});
