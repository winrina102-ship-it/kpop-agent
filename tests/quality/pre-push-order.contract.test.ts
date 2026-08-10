import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(import.meta.dirname, "../..");
const prePushScript = path.join(repositoryRoot, "scripts/quality/pre-push.mjs");

const run = async (
  environment: Readonly<Record<string, string>>,
): Promise<{ code: number | null; signal: NodeJS.Signals | null }> => {
  const child = spawn(process.execPath, [prePushScript], {
    cwd: repositoryRoot,
    env: { ...process.env, ...environment },
    stdio: "ignore",
  });
  return new Promise((resolve) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
};

const fixture = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "kpop-pre-push-"));
  const log = path.join(directory, "commands.log");
  const reportDirectory = path.join(directory, "reports");
  const fakePnpm = path.join(directory, "fake-pnpm.mjs");
  await writeFile(
    fakePnpm,
    `#!/usr/bin/env node
import { appendFile } from "node:fs/promises";
await appendFile(process.env.QUALITY_TEST_LOG, process.argv.slice(2).join(" ") + "\\n");
const stage = process.argv[2];
if (process.env.QUALITY_SLEEP_STAGE === stage) {
  await new Promise((resolve) => setTimeout(resolve, 30_000));
}
if (process.env.QUALITY_FAIL_STAGE === stage) {
  process.exit(Number(process.env.QUALITY_FAIL_CODE ?? "1"));
}
`,
    { mode: 0o755 },
  );
  return { directory, log, reportDirectory, fakePnpm };
};

describe("pre-push stage orchestration", () => {
  it("runs MDD before E2E and writes a successful report", async () => {
    const test = await fixture();
    const result = await run({
      QUALITY_PNPM_BINARY: test.fakePnpm,
      QUALITY_REPORT_DIR: test.reportDirectory,
      QUALITY_TEST_LOG: test.log,
    });

    expect(result).toEqual({ code: 0, signal: null });
    expect(await readFile(test.log, "utf8")).toBe("mdd:check\ntest:e2e\n");
    const report = JSON.parse(
      await readFile(path.join(test.reportDirectory, "pre-push.json"), "utf8"),
    ) as { status: string; stages: Array<{ name: string; status: string }> };
    expect(report.status).toBe("passed");
    expect(report.stages).toEqual([
      expect.objectContaining({ name: "mdd", status: "passed" }),
      expect.objectContaining({ name: "e2e", status: "passed" }),
    ]);
  });

  it("does not start E2E when MDD fails", async () => {
    const test = await fixture();
    const result = await run({
      QUALITY_PNPM_BINARY: test.fakePnpm,
      QUALITY_REPORT_DIR: test.reportDirectory,
      QUALITY_TEST_LOG: test.log,
      QUALITY_FAIL_STAGE: "mdd:check",
      QUALITY_FAIL_CODE: "23",
    });

    expect(result.code).toBe(23);
    expect(await readFile(test.log, "utf8")).toBe("mdd:check\n");
  });

  it("fails the push when E2E fails", async () => {
    const test = await fixture();
    const result = await run({
      QUALITY_PNPM_BINARY: test.fakePnpm,
      QUALITY_REPORT_DIR: test.reportDirectory,
      QUALITY_TEST_LOG: test.log,
      QUALITY_FAIL_STAGE: "test:e2e",
      QUALITY_FAIL_CODE: "24",
    });

    expect(result.code).toBe(24);
    expect(await readFile(test.log, "utf8")).toBe("mdd:check\ntest:e2e\n");
  });

  it("fails closed and forwards an interrupt to the active stage", async () => {
    const test = await fixture();
    const child = spawn(process.execPath, [prePushScript], {
      cwd: repositoryRoot,
      env: {
        ...process.env,
        QUALITY_PNPM_BINARY: test.fakePnpm,
        QUALITY_REPORT_DIR: test.reportDirectory,
        QUALITY_TEST_LOG: test.log,
        QUALITY_SLEEP_STAGE: "mdd:check",
      },
      stdio: "ignore",
    });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        if ((await readFile(test.log, "utf8")).includes("mdd:check")) break;
      } catch {
        // The fixture has not written its first line yet.
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    child.kill("SIGINT");
    const result = await new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolve) => {
      child.once("exit", (code, signal) => resolve({ code, signal }));
    });

    expect(result.code === 130 || result.signal === "SIGINT").toBe(true);
    expect(await readFile(test.log, "utf8")).toBe("mdd:check\n");
  });
});
