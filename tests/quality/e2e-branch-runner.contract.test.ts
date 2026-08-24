import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(import.meta.dirname, "../..");

describe("per-branch E2E runner", () => {
  it("runs every branch and integrated suite before reporting an aggregate failure", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "kpop-e2e-runner-"));
    const fakePnpm = path.join(directory, "fake-pnpm.mjs");
    const invocationLog = path.join(directory, "invocations.log");
    const failedFile = "fan-discovery-domain.e2e.test.ts";
    await writeFile(
      fakePnpm,
      `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
const invocation = process.argv.slice(2).join(" ");
appendFileSync(process.env.QUALITY_INVOCATION_LOG, invocation + "\\n");
process.exit(invocation.includes(process.env.QUALITY_FAIL_E2E_FILE) ? 1 : 0);
`,
    );
    await chmod(fakePnpm, 0o755);

    const result = spawnSync(
      process.execPath,
      [path.join(repositoryRoot, "scripts/quality/run-e2e-branches.mjs")],
      {
        cwd: repositoryRoot,
        env: {
          ...process.env,
          QUALITY_PNPM_BINARY: fakePnpm,
          QUALITY_REPORT_DIR: directory,
          QUALITY_INVOCATION_LOG: invocationLog,
          QUALITY_FAIL_E2E_FILE: failedFile,
        },
      },
    );

    expect(result.status).toBe(1);
    const invocations = (await readFile(invocationLog, "utf8"))
      .trim()
      .split("\n");
    expect(invocations).toHaveLength(13);
    expect(invocations.at(-1)).toContain("web-gateway.e2e.test.tsx");

    const report = JSON.parse(
      await readFile(path.join(directory, "e2e-branches.json"), "utf8"),
    ) as {
      status: string;
      branches: Array<{ testFile: string; status: string }>;
      integratedSuites: Array<{ testFile: string; status: string }>;
    };
    expect(report.status).toBe("failed");
    expect(report.branches).toHaveLength(11);
    expect(report.integratedSuites).toHaveLength(2);
    expect(
      report.branches.find(({ testFile }) => testFile.endsWith(failedFile))
        ?.status,
    ).toBe("failed");
  });
});
