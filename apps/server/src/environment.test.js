import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRootEnvironment } from "./environment.js";

describe("loadRootEnvironment", () => {
  it("carrega o arquivo indicado sem depender da pasta atual", async () => {
    const temporaryDirectory = await mkdtemp(join(tmpdir(), "sopo-environment-"));
    const environmentPath = join(temporaryDirectory, ".env");
    /** @type {Record<string, string | undefined>} */
    const target = {};

    try {
      await writeFile(
        environmentPath,
        "DATABASE_URL=postgresql://sopo:sopo@localhost:5432/sopo\n",
        "utf8",
      );
      const result = loadRootEnvironment(environmentPath, target);

      expect(result.error).toBeUndefined();
      expect(target.DATABASE_URL).toBe("postgresql://sopo:sopo@localhost:5432/sopo");
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  });
});
