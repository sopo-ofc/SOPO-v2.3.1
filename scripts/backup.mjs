import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { assertDocker } from "./lib/command.mjs";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
process.chdir(rootDir);

function backupName() {
  const timestamp = new Date().toISOString().replaceAll(":", "-").replace(".000Z", "Z");
  return `backups/sopo-${timestamp}.dump`;
}

let destination;

try {
  assertDocker();
  mkdirSync("backups", { recursive: true });
  destination = backupName();
  const output = createWriteStream(destination, { flags: "wx" });
  const child = spawn(
    "docker",
    ["compose", "exec", "-T", "postgres", "pg_dump", "-U", "sopo", "-d", "sopo", "-Fc"],
    { stdio: ["ignore", "pipe", "inherit"] },
  );

  const exitPromise = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  const [exitResult, transferResult] = await Promise.allSettled([
    exitPromise,
    pipeline(child.stdout, output),
  ]);

  if (exitResult.status === "rejected") throw exitResult.reason;
  if (transferResult.status === "rejected") throw transferResult.reason;

  if (exitResult.value !== 0) {
    throw new Error("O PostgreSQL não conseguiu gerar o backup.");
  }

  console.log(`Backup criado em ${destination}`);
} catch (error) {
  if (destination) {
    await rm(destination, { force: true });
  }
  console.error(`\nFalha no backup: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
