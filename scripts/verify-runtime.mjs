import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
process.chdir(rootDir);

async function findAvailablePort() {
  const probe = createServer();

  await new Promise((resolveListen, rejectListen) => {
    probe.once("error", rejectListen);
    probe.listen(0, "127.0.0.1", () => resolveListen(undefined));
  });

  const address = probe.address();
  if (!address || typeof address === "string") {
    probe.close();
    throw new Error("Não foi possível reservar uma porta para a verificação.");
  }

  await new Promise((resolveClose, rejectClose) => {
    probe.close((error) => (error ? rejectClose(error) : resolveClose(undefined)));
  });

  return address.port;
}

const port = await findAvailablePort();
let logs = "";
const child = spawn(process.execPath, ["--enable-source-maps", "apps/server/dist/index.js"], {
  cwd: rootDir,
  env: {
    ...process.env,
    NODE_ENV: "test",
    SOPO_HOST: "127.0.0.1",
    SOPO_PORT: String(port),
    SOPO_LOG_LEVEL: "info",
    SOPO_WEB_ORIGIN: `http://127.0.0.1:${port}`,
    SOPO_WEB_DIST_DIR: resolve("apps/web/dist"),
    SOPO_VERSION: "0.0.0-verification",
    DATABASE_URL: "postgresql://sopo:sopo@127.0.0.1:5432/sopo",
    DATABASE_ENABLED: "false",
    DISCORD_ENABLED: "false",
    JOBS_ENABLED: "false",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

for (const stream of [child.stdout, child.stderr]) {
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    logs += chunk;
  });
}

const exitPromise = new Promise((resolveExit, rejectExit) => {
  child.once("error", rejectExit);
  child.once("exit", (code, signal) => resolveExit({ code, signal }));
});

async function stopChild() {
  if (child.exitCode !== null || child.signalCode !== null) return;

  child.kill("SIGTERM");
  const stopped = await Promise.race([
    exitPromise.then(() => true),
    delay(5_000).then(() => false),
  ]);

  if (!stopped) {
    child.kill("SIGKILL");
    await exitPromise;
    throw new Error(`O servidor não encerrou de forma graciosa.\n${logs}`);
  }
}

try {
  let healthResponse;

  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`O servidor encerrou antes de ficar pronto.\n${logs}`);
    }

    try {
      healthResponse = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (healthResponse.ok) break;
    } catch {
      // O servidor ainda está iniciando.
    }

    await delay(100);
  }

  if (!healthResponse?.ok) {
    throw new Error(`A API não ficou pronta durante a verificação.\n${logs}`);
  }

  const health = await healthResponse.json();
  if (health.status !== "ok" || health.services?.api !== "ready") {
    throw new Error("A rota de saúde retornou um estado inválido.");
  }

  const panelResponse = await fetch(`http://127.0.0.1:${port}/`);
  const panelHtml = await panelResponse.text();
  if (!panelResponse.ok || !panelHtml.includes("SOPO")) {
    throw new Error("O painel compilado não foi servido corretamente.");
  }

  const missingResponse = await fetch(`http://127.0.0.1:${port}/api/inexistente`);
  if (missingResponse.status !== 404) {
    throw new Error("Uma rota de API inexistente não retornou HTTP 404.");
  }

  console.log(`Execução verificada em http://127.0.0.1:${port}`);
} finally {
  await stopChild();
}
