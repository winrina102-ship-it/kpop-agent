import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "../..");
const checks = [
  [
    "packages/domain-contracts",
    ["exec", "tsc", "-p", "tsconfig.json", "--noEmit", "--composite", "false"],
  ],
  ["packages/identity-fan-profile", ["check:types"]],
  ["packages/information-acquisition", ["check:types"]],
  [
    "packages/agent-workspace",
    ["exec", "tsc", "-p", "tsconfig.json", "--noEmit", "--composite", "false"],
  ],
  ["packages/fan-discovery", ["check:types"]],
  ["packages/trip-planning", ["check:types"]],
  ["packages/creative-studio", ["check:types"]],
  [
    "packages/gateway-contracts",
    ["exec", "tsc", "-p", "tsconfig.json", "--noEmit", "--composite", "false"],
  ],
  [
    "packages/connectors/browser",
    ["exec", "tsc", "-p", "tsconfig.json", "--noEmit", "--composite", "false"],
  ],
  ["apps/agent-gateway", ["exec", "tsc", "-p", "tsconfig.json", "--noEmit"]],
  ["apps/web", ["check:types"]],
  [
    "apps/telegram-connector",
    ["exec", "tsc", "-p", "tsconfig.json", "--noEmit"],
  ],
];

for (const [directory, args] of checks) {
  const code = await new Promise((resolve) => {
    const child = spawn("pnpm", args, {
      cwd: path.join(root, directory),
      env: process.env,
      stdio: "inherit",
    });
    child.once("error", () => resolve(1));
    child.once("exit", (exitCode, signal) =>
      resolve(exitCode ?? (signal === "SIGINT" ? 130 : 1)),
    );
  });
  if (code !== 0) process.exit(code);
}
