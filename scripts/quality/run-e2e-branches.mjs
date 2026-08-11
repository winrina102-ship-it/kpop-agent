import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "../..");
const reportDirectory =
  process.env.QUALITY_REPORT_DIR ?? path.join(root, ".reports/quality");
const pnpm = process.env.QUALITY_PNPM_BINARY ?? "pnpm";
const continueAfterFailure = true;
const matrix = [
  ["codex/contracts-domain-baseline", "contracts-domain-baseline.e2e.test.ts"],
  [
    "codex/identity-fan-profile-domain",
    "identity-fan-profile-domain.e2e.test.ts",
  ],
  [
    "codex/information-acquisition-domain",
    "information-acquisition-domain.e2e.test.ts",
  ],
  ["codex/agent-workspace-domain", "agent-workspace-domain.e2e.test.ts"],
  ["codex/fan-discovery-domain", "fan-discovery-domain.e2e.test.ts"],
  ["codex/creative-studio-domain", "creative-studio-domain.e2e.test.ts"],
  ["codex/agent-gateway-baseline", "agent-gateway-baseline.e2e.test.ts"],
  ["codex/trip-planning-domain", "trip-planning-domain.e2e.test.ts"],
  ["codex/web-workspace-shell", "web-workspace-shell.e2e.test.tsx"],
  ["codex/telegram-connector", "telegram-connector.e2e.test.ts"],
  ["codex/browser-connector", "browser-connector.e2e.test.ts"],
];
const integratedSuites = [
  "tests/e2e/travel-creative.e2e.test.ts",
  "tests/e2e/web-gateway.e2e.test.tsx",
];

let active;
let interrupted;
const interrupt = (signal) => {
  interrupted = signal;
  active?.kill(signal);
};
process.on("SIGINT", () => interrupt("SIGINT"));
process.on("SIGTERM", () => interrupt("SIGTERM"));

const report = {
  schemaVersion: "1.0",
  status: "running",
  continueAfterFailure,
  branches: [],
  integratedSuites: [],
};
await mkdir(reportDirectory, { recursive: true });
const writeReport = () =>
  writeFile(
    path.join(reportDirectory, "e2e-branches.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );

for (const [branch, file] of matrix) {
  if (interrupted !== undefined) break;
  const startedAt = new Date().toISOString();
  const relativeFile = `tests/e2e/branches/${file}`;
  const args = [
    "exec",
    "vitest",
    "run",
    "--config",
    "tests/e2e/vitest.config.ts",
    relativeFile,
  ];
  const exitCode = await new Promise((resolve) => {
    active = spawn(pnpm, args, {
      cwd: root,
      env: process.env,
      stdio: "inherit",
    });
    active.once("error", () => resolve(1));
    active.once("exit", (code, signal) =>
      resolve(code ?? (signal === "SIGINT" ? 130 : 1)),
    );
  });
  active = undefined;
  report.branches.push({
    branch,
    testFile: relativeFile,
    status: exitCode === 0 ? "passed" : "failed",
    exitCode,
    startedAt,
    finishedAt: new Date().toISOString(),
  });
}

for (const testFile of integratedSuites) {
  if (interrupted !== undefined) break;
  const startedAt = new Date().toISOString();
  const args = [
    "exec",
    "vitest",
    "run",
    "--config",
    "tests/e2e/vitest.config.ts",
    testFile,
  ];
  const exitCode = await new Promise((resolve) => {
    active = spawn(pnpm, args, {
      cwd: root,
      env: process.env,
      stdio: "inherit",
    });
    active.once("error", () => resolve(1));
    active.once("exit", (code, signal) =>
      resolve(code ?? (signal === "SIGINT" ? 130 : 1)),
    );
  });
  active = undefined;
  report.integratedSuites.push({
    testFile,
    status: exitCode === 0 ? "passed" : "failed",
    exitCode,
    startedAt,
    finishedAt: new Date().toISOString(),
  });
}

report.status =
  interrupted === undefined &&
  report.branches.length === matrix.length &&
  report.branches.every(({ status }) => status === "passed") &&
  report.integratedSuites.length === integratedSuites.length &&
  report.integratedSuites.every(({ status }) => status === "passed")
    ? "passed"
    : "failed";
await writeReport();
if (report.status !== "passed") {
  process.exit(interrupted === "SIGINT" ? 130 : 1);
}
