import { readFile, readdir } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const forbidden =
  /(?:pi|mcp|prisma|drizzle|kysely|postgres|redis|bullmq|fastify|express|next|react|telegram|playwright|puppeteer|aws-sdk|s3)/iu;

describe("fan-discovery dependency boundary", () => {
  it("keeps domain and application independent from infrastructure", async () => {
    const sourceDirectory = new URL("../src/", import.meta.url);
    const files = (await readdir(sourceDirectory)).filter((file) =>
      file.endsWith(".ts"),
    );
    const violations: string[] = [];

    for (const file of files) {
      const source = await readFile(new URL(file, sourceDirectory), "utf8");
      for (const match of source.matchAll(/from\s+["']([^"']+)["']/gu)) {
        const specifier = match[1];
        if (specifier !== undefined && forbidden.test(specifier)) {
          violations.push(`${file} imports ${specifier}`);
        }
      }
    }

    const manifest = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    ) as { readonly dependencies?: Readonly<Record<string, string>> };
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      if (forbidden.test(dependency)) {
        violations.push(`package depends on ${dependency}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
