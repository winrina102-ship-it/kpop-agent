import { mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "../..");
const reportDirectory =
  process.env.QUALITY_REPORT_DIR ?? path.join(root, ".reports/quality");
const pnpm = process.env.QUALITY_PNPM_BINARY ?? "pnpm";
const definitions = [
  ["lockfile", ["install", "--frozen-lockfile", "--ignore-scripts"]],
  ["format", ["check:format"]],
  ["lint", ["check:lint"]],
  ["types", ["check:types"]],
  ["unit", ["test:unit"]],
  ["contract", ["test:contract"]],
  ["integration", ["test:integration"]],
  ["coverage-and-changed-coverage", ["test:coverage"]],
  ["deterministic-evals", ["eval:smoke"]],
  ["boundaries", ["check:boundaries"]],
];

let active;
let interrupted;
const interrupt = (signal) => {
  interrupted = signal;
  active?.kill(signal);
};
process.on("SIGINT", () => interrupt("SIGINT"));
process.on("SIGTERM", () => interrupt("SIGTERM"));

const report = { schemaVersion: "1.0", status: "running", stages: [] };
await mkdir(reportDirectory, { recursive: true });
const writeReport = () =>
  writeFile(
    path.join(reportDirectory, "mdd.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );

for (const [name, args] of definitions) {
  const startedAt = new Date().toISOString();
  const code = await new Promise((resolve) => {
    active = spawn(pnpm, args, {
      cwd: root,
      env: process.env,
      stdio: "inherit",
    });
    active.once("error", () => resolve(1));
    active.once("exit", (exitCode, signal) =>
      resolve(exitCode ?? (signal === "SIGINT" ? 130 : 1)),
    );
  });
  active = undefined;
  report.stages.push({
    name,
    status: code === 0 ? "passed" : "failed",
    startedAt,
    finishedAt: new Date().toISOString(),
    command: [pnpm, ...args].join(" "),
    exitCode: code,
  });
  if (code !== 0 || interrupted !== undefined) {
    report.status = "failed";
    await writeReport();
    process.exit(interrupted === "SIGINT" ? 130 : code || 1);
  }
}
report.status = "passed";
await writeReport();
