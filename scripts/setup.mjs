import { copyFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertDocker, assertSupportedNode, pnpmCommand, run } from "./lib/command.mjs";
import { assertEnvironmentFile } from "./lib/environment.mjs";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
process.chdir(rootDir);

try {
  assertSupportedNode();

  if (!existsSync(".env")) {
    copyFileSync(".env.example", ".env");
    console.log("Configuração local criada em .env.");
  } else {
    console.log("O arquivo .env existente foi preservado.");
  }
  assertEnvironmentFile();

  console.log("Instalando as dependências do SOPO...");
  run(pnpmCommand, ["install"]);

  assertDocker();
  console.log("Iniciando o PostgreSQL local...");
  run("docker", ["compose", "up", "--detach", "--wait", "postgres"]);

  console.log("Preparando o acesso ao banco...");
  run(pnpmCommand, ["db:generate"]);
  run(pnpmCommand, ["db:migrate"]);

  console.log("\nSOPO preparado com sucesso.");
  console.log('Use "pnpm dev" para iniciar o servidor e o painel.');
} catch (error) {
  console.error(`\nFalha na preparação: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
