import { withoutSslmode } from "@sopo/database";
import { PgBoss } from "pg-boss";

/** @typedef {ReturnType<typeof import("@sopo/config").loadConfig>} SopoConfig */
/** @typedef {"disabled" | "starting" | "connected" | "ready" | "error"} ServiceState */

/**
 * @param {{ config: SopoConfig, logger: import("fastify").FastifyBaseLogger, runtimeState: { jobs: ServiceState } }} options
 */
export async function startJobs({ config, logger, runtimeState }) {
  if (!config.jobsEnabled) {
    runtimeState.jobs = "disabled";
    logger.info("Tarefas persistentes desativadas por configuração.");
    return async () => {};
  }

  runtimeState.jobs = "starting";
  const boss = new PgBoss({
    connectionString: config.databaseSsl ? withoutSslmode(config.databaseUrl) : config.databaseUrl,
    schema: "pgboss",
    // Mesma CA/verificação TLS do cliente principal, para provedores com certificado próprio (Aiven).
    // Removemos o `sslmode` da URL quando há `ssl` explícito (senão o node-postgres o ignoraria).
    ...(config.databaseSsl ? { ssl: config.databaseSsl } : {}),
  });
  boss.on("error", (error) => {
    runtimeState.jobs = "error";
    logger.error({ error }, "Erro no gerenciador de tarefas.");
  });

  await boss.start();
  await boss.createQueue("sopo-outbox");
  runtimeState.jobs = "ready";
  logger.info("Gerenciador de tarefas persistentes iniciado.");

  return async () => {
    await boss.stop({ graceful: true, timeout: 10_000 });
    runtimeState.jobs = "disabled";
  };
}
