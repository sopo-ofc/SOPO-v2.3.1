import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.ts";

export { createChallengeRepository } from "./challenge-repository.js";
export { createChampionshipRepository } from "./championship-repository.js";
export { createClubRepository } from "./club-repository.js";
export { createHiringRepository } from "./hiring-repository.js";
export { createLeagueRepository } from "./league-repository.js";
export { createMatchRepository } from "./match-repository.js";
export { createPlayerRepository } from "./player-repository.js";
export { createSettingsRepository } from "./settings-repository.js";

/**
 * Remove o parâmetro `sslmode` da connection string, preservando o resto. É necessário quando
 * passamos uma config `ssl` explícita (ex.: a CA própria da Aiven): o node-postgres dá PRECEDÊNCIA
 * ao `sslmode` da URL e descartaria o nosso `ssl` (a CA seria ignorada e o erro de certificado
 * self-signed continuaria). Só mexe na parte após o primeiro `?`, então nunca toca em usuário/senha.
 * A migração do Prisma usa a env original (com `sslmode`), então continua com TLS normalmente.
 * @param {string} connectionString
 */
export function withoutSslmode(connectionString) {
  const queryStart = connectionString.indexOf("?");
  if (queryStart === -1) return connectionString;
  const base = connectionString.slice(0, queryStart);
  const params = connectionString
    .slice(queryStart + 1)
    .split("&")
    .filter((part) => part && !/^sslmode=/i.test(part));
  return params.length > 0 ? `${base}?${params.join("&")}` : base;
}

/**
 * Cria um cliente sem abrir conexão até a primeira consulta.
 * @param {string} connectionString
 * @param {import("pg").PoolConfig["ssl"]} [ssl] Config TLS (ex.: { ca, rejectUnauthorized } para a CA
 *   própria de provedores como a Aiven). Se omitido, usa o padrão da connection string (ex.: Neon).
 */
export function createDatabaseClient(connectionString, ssl) {
  const adapter = new PrismaPg({
    connectionString: ssl ? withoutSslmode(connectionString) : connectionString,
    ...(ssl ? { ssl } : {}),
    connectionTimeoutMillis: 5_000,
    query_timeout: 15_000,
    statement_timeout: 15_000,
    idleTimeoutMillis: 30_000,
    max: 10,
  });
  return new PrismaClient({ adapter });
}

/**
 * @param {PrismaClient} client
 */
export async function checkDatabaseConnection(client) {
  await client.$queryRawUnsafe("SELECT 1");
}
