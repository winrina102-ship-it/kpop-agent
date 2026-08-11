import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

describe("Agent Gateway dependency direction", () => {
  it("prevents production modules from importing testing fakes", async () => {
    const sourceDirectory = fileURLToPath(new URL("../src", import.meta.url));
    const entries = await readdir(sourceDirectory, { recursive: true });
    const productionFiles = entries.filter(
      (entry) => entry.endsWith(".ts") && !entry.startsWith("testing/"),
    );
    const forbiddenImports: string[] = [];

    for (const entry of productionFiles) {
      const source = await readFile(`${sourceDirectory}/${entry}`, "utf8");
      if (/from\s+["'][^"']*testing\/[^"']*["']/u.test(source)) {
        forbiddenImports.push(entry);
      }
    }

    expect(forbiddenImports).toEqual([]);
  });
});
