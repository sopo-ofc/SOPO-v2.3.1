import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertDocker, run } from "./lib/command.mjs";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
process.chdir(rootDir);

try {
  if (!existsSync(".env")) {
    throw new Error("Crie e revise o arquivo .env antes da publicação.");
  }

  assertDocker();
  run("docker", ["compose", "--profile", "production", "up", "--detach", "--build", "--wait"]);
  console.log('SOPO publicado. Use "pnpm logs" para acompanhar o funcionamento.');
} catch (error) {
  console.error(`\nFalha na publicação: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
