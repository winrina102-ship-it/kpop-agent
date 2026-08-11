import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "../..");
const productionRoots = ["apps", "packages"];
const violations = [];

const visit = async (directory) => {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (["node_modules", "coverage", "dist"].includes(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) await visit(absolute);
    else if (/\.(?:ts|tsx|js|mjs)$/u.test(entry.name)) {
      const relative = path.relative(root, absolute);
      if (!relative.includes(`${path.sep}src${path.sep}`)) continue;
      const source = await readFile(absolute, "utf8");
      if (/from\s+["'][^"']*(?:\/test\/|\/testing\/)/u.test(source)) {
        violations.push(`${relative}: production imports test code`);
      }
      if (
        relative.startsWith(`packages${path.sep}trip-planning${path.sep}`) &&
        source.includes("@kpop-workspace/fan-discovery")
      ) {
        violations.push(`${relative}: Trip imports Fan Discovery internals`);
      }
      if (
        (relative.startsWith(`apps${path.sep}web${path.sep}`) ||
          relative.startsWith(
            `apps${path.sep}telegram-connector${path.sep}`,
          )) &&
        /@kpop-workspace\/(?!gateway-contracts)/u.test(source)
      ) {
        violations.push(
          `${relative}: delivery layer bypasses Gateway contracts`,
        );
      }
    }
  }
};

for (const directory of productionRoots)
  await visit(path.join(root, directory));
if (violations.length > 0) {
  console.error(violations.join("\n"));
  process.exit(1);
}
console.log("Integrated boundary check passed");
