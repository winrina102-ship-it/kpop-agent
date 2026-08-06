import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative } from "node:path";

const packageRoot = new URL("../", import.meta.url);
const sourceRoot = new URL("src/", packageRoot);
const forbidden = [
  /(?:^|[-/@])(?:pi|mcp)(?:$|[-/])/iu,
  /(?:^|[-/@])(?:prisma|drizzle|kysely|postgres|redis|bullmq)(?:$|[-/])/iu,
  /(?:^|[-/@])(?:fastify|express|next|react)(?:$|[-/])/iu,
  /(?:^|[-/@])(?:telegram|playwright|puppeteer)(?:$|[-/])/iu,
  /(?:^|[-/@])(?:aws-sdk|s3)(?:$|[-/])/iu,
];
const violations = [];

const manifest = JSON.parse(
  await readFile(new URL("package.json", packageRoot), "utf8"),
);
const dependencies = {
  ...manifest.dependencies,
  ...manifest.devDependencies,
  ...manifest.peerDependencies,
};

for (const dependency of Object.keys(dependencies)) {
  if (
    dependency !== "@kpop-workspace/domain-contracts" &&
    forbidden.some((pattern) => pattern.test(dependency))
  ) {
    violations.push(`forbidden package dependency: ${dependency}`);
  }
}

const visit = async (directory) => {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await visit(path);
      continue;
    }
    if (extname(entry.name) !== ".ts") {
      continue;
    }
    const source = await readFile(path, "utf8");
    for (const match of source.matchAll(
      /(?:from\s+|import\s*\()?['"]([^'"]+)['"]/gu,
    )) {
      const specifier = match[1];
      if (
        specifier !== undefined &&
        specifier !== "@kpop-workspace/domain-contracts" &&
        forbidden.some((pattern) => pattern.test(specifier))
      ) {
        violations.push(
          `${relative(sourceRoot.pathname, path)} imports ${specifier}`,
        );
      }
    }
  }
};

await visit(sourceRoot.pathname);

if (violations.length > 0) {
  console.error(JSON.stringify({ status: "failed", violations }, null, 2));
  process.exitCode = 1;
} else {
  console.log(
    JSON.stringify({
      status: "passed",
      checkedPackage: manifest.name,
      violations: [],
    }),
  );
}
