import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertDocker, assertSupportedNode, pnpmCommand, run } from "./lib/command.mjs";
import { assertEnvironmentFile } from "./lib/environment.mjs";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
process.chdir(rootDir);

try {
  assertSupportedNode();

  if (!existsSync(".env")) {
    throw new Error('Configuração ausente. Execute "pnpm setup" primeiro.');
  }
  assertEnvironmentFile();

  assertDocker();
  run("docker", ["compose", "up", "--detach", "--wait", "postgres"]);
  run(pnpmCommand, ["db:generate"]);
  run(pnpmCommand, ["db:migrate"]);
  run(pnpmCommand, ["dev:app"]);
} catch (error) {
  console.error(
    `\nNão foi possível iniciar: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}
