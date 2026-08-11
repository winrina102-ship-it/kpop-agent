import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "../..");
const projects = {
  domain: "packages/domain-contracts",
  identity: "packages/identity-fan-profile",
  acquisition: "packages/information-acquisition",
  workspace: "packages/agent-workspace",
  discovery: "packages/fan-discovery",
  trip: "packages/trip-planning",
  creative: "packages/creative-studio",
  gatewayContracts: "packages/gateway-contracts",
  gateway: "apps/agent-gateway",
  web: "apps/web",
  telegram: "apps/telegram-connector",
  browser: "packages/connectors/browser",
};

const suites = {
  unit: [
    "identity",
    "acquisition",
    "workspace",
    "discovery",
    "trip",
    "creative",
  ],
  contract: ["domain", "gatewayContracts", "quality"],
  integration: ["gateway", "web", "telegram", "browser"],
  coverage: Object.keys(projects),
  eval: ["discoveryEval", "tripEval", "browserEval"],
};

const run = (cwd, args) =>
  new Promise((resolve) => {
    const child = spawn("pnpm", args, {
      cwd,
      env: process.env,
      stdio: "inherit",
    });
    child.once("error", () => resolve(1));
    child.once("exit", (code, signal) => {
      resolve(code ?? (signal === "SIGINT" ? 130 : 1));
    });
  });

const mode = process.argv[2];
if (!(mode in suites)) {
  console.error(`Unknown Vitest suite: ${String(mode)}`);
  process.exit(2);
}

for (const name of suites[mode]) {
  let cwd = root;
  let args;
  if (name === "quality") {
    args = ["exec", "vitest", "run", "tests/quality"];
  } else if (name.endsWith("Eval")) {
    const target = {
      discoveryEval: "packages/fan-discovery/test/scenario-eval.test.ts",
      tripEval: "packages/trip-planning/test/scenario-eval.test.ts",
      browserEval:
        "evals/kpop-agent-bench/security/browser/prompt-injection.test.ts",
    }[name];
    args = ["exec", "vitest", "run", target];
  } else {
    cwd = path.join(root, projects[name]);
    args = [
      "exec",
      "vitest",
      "run",
      "--config",
      "vitest.config.ts",
      ...(mode === "coverage" ? ["--coverage"] : []),
    ];
  }
  const code = await run(cwd, args);
  if (code !== 0) process.exit(code);
}
