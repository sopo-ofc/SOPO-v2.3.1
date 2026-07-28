import { spawn } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { assertDocker } from "./lib/command.mjs";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
process.chdir(rootDir);

const backupPath = process.argv[2];

try {
  assertDocker();

  if (!backupPath || !existsSync(backupPath)) {
    throw new Error("Informe um backup existente: pnpm restore backups/nome-do-arquivo.dump");
  }

  const prompt = createInterface({ input: stdin, output: stdout });
  const confirmation = await prompt.question(
    "A restauração substituirá os dados atuais. Digite RESTAURAR para continuar: ",
  );
  prompt.close();

  if (confirmation !== "RESTAURAR") {
    console.log("Restauração cancelada sem alterar o banco.");
    process.exit(0);
  }

  const child = spawn(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "pg_restore",
      "-U",
      "sopo",
      "-d",
      "sopo",
      "--clean",
      "--if-exists",
      "--no-owner",
      "--exit-on-error",
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );

  const exitPromise = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  const [exitResult, transferResult] = await Promise.allSettled([
    exitPromise,
    pipeline(createReadStream(backupPath), child.stdin),
  ]);

  if (exitResult.status === "rejected") throw exitResult.reason;
  if (transferResult.status === "rejected") throw transferResult.reason;

  if (exitResult.value !== 0) {
    throw new Error("O PostgreSQL não conseguiu restaurar o backup.");
  }

  console.log("Backup restaurado com sucesso.");
} catch (error) {
  console.error(
    `\nFalha na restauração: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}
