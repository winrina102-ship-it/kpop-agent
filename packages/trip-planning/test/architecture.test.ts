import { readFile, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = new URL("../src/", import.meta.url);
const manifest = new URL("../package.json", import.meta.url);

describe("Trip Planning architecture", () => {
  it("uses only public context contracts and defines no booking or payment port", async () => {
    const files = (await readdir(sourceRoot, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && extname(entry.name) === ".ts")
      .map((entry) => join(sourceRoot.pathname, entry.name));
    const source = (
      await Promise.all(files.map((file) => readFile(file, "utf8")))
    ).join("\n");

    expect(source).not.toMatch(
      /fan-discovery\/src|from ["'][^"']*fan-discovery\/[^"']/u,
    );
    expect(source).not.toMatch(/(?:Booking|Payment)Port/u);
    expect(source).not.toMatch(
      /(?:prisma|postgres|redis|fastify|react|telegram|playwright)/iu,
    );
  });

  it("isolates upstream contexts behind a Trip Planning anti-corruption DTO", async () => {
    const files = (await readdir(sourceRoot, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && extname(entry.name) === ".ts")
      .map((entry) => join(sourceRoot.pathname, entry.name));
    const source = (
      await Promise.all(files.map((file) => readFile(file, "utf8")))
    ).join("\n");
    const packageJson = await readFile(manifest, "utf8");

    expect(source).not.toContain("@kpop-workspace/fan-discovery");
    expect(packageJson).not.toContain("@kpop-workspace/fan-discovery");
  });
});
