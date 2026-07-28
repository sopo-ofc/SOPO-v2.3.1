import { loadConfig } from "@sopo/config";
import {
  createChallengeService,
  createChampionshipService,
  createClubService,
  createHiringService,
  createLeagueService,
  createMatchService,
  createPlayerService,
} from "@sopo/core";
import {
  checkDatabaseConnection,
  createChallengeRepository,
  createChampionshipRepository,
  createClubRepository,
  createDatabaseClient,
  createHiringRepository,
  createLeagueRepository,
  createMatchRepository,
  createPlayerRepository,
  createSettingsRepository,
} from "@sopo/database";
import { assertCatalogsComplete } from "@sopo/i18n";
import { createApp } from "./app.js";
import { startDiscord } from "./discord/client.js";
import { loadRootEnvironment } from "./environment.js";
import { startJobs } from "./jobs/manager.js";
import { createSteamClient } from "./steam-client.js";
import { createSteamService } from "./steam-service.js";

/** @typedef {"disabled" | "starting" | "connected" | "ready" | "error"} ServiceState */

loadRootEnvironment();
const config = loadConfig();
assertCatalogsComplete();

/** @type {{ database: ServiceState, discord: ServiceState, jobs: ServiceState }} */
const runtimeState = {
  database: config.databaseEnabled ? "starting" : "disabled",
  discord: config.discord.enabled ? "starting" : "disabled",
  jobs: config.jobsEnabled ? "starting" : "disabled",
};

const databaseClient = config.databaseEnabled
  ? createDatabaseClient(config.databaseUrl, config.databaseSsl)
  : null;
const playerRepository = databaseClient ? createPlayerRepository(databaseClient) : null;
const playerService = playerRepository
  ? createPlayerService({ repository: playerRepository })
  : null;
const clubRepository = databaseClient ? createClubRepository(databaseClient) : null;
const clubService = clubRepository ? createClubService({ repository: clubRepository }) : null;
const hiringRepository = databaseClient ? createHiringRepository(databaseClient) : null;
const hiringService = hiringRepository
  ? createHiringService({ repository: hiringRepository })
  : null;
const leagueRepository = databaseClient ? createLeagueRepository(databaseClient) : null;
const leagueService = leagueRepository
  ? createLeagueService({ repository: leagueRepository })
  : null;
const matchRepository = databaseClient ? createMatchRepository(databaseClient) : null;
const matchService = matchRepository ? createMatchService({ repository: matchRepository }) : null;
const championshipRepository = databaseClient ? createChampionshipRepository(databaseClient) : null;
const championshipService = championshipRepository
  ? createChampionshipService({ repository: championshipRepository })
  : null;
// Desafios amistosos entre clubes (RF-DES, 2.0.0): mesmo padrão dos outros — repositório + serviço só
// quando há banco. Usado pelo canal dos fundadores (Discord) e pelo histórico de partidas no site.
const challengeRepository = databaseClient ? createChallengeRepository(databaseClient) : null;
const challengeService = challengeRepository
  ? createChallengeService({ repository: challengeRepository })
  : null;
const settingsRepository = databaseClient ? createSettingsRepository(databaseClient) : null;
// Steam (2.0.0): só liga com a chave configurada e o banco disponível. O cliente faz HTTP na Web
// API do Steam; o serviço vincula/atualiza o cache no perfil. Usado pelo site (rotas) e pelo cartão
// de perfil do Discord.
const steamClient = config.steam.enabled
  ? createSteamClient({ apiKey: config.steam.apiKey, appId: config.steam.appId })
  : null;
const steamService =
  steamClient && playerRepository
    ? createSteamService({ playerRepository, steamClient, appId: config.steam.appId })
    : null;
// Ponte entre o app web e o controlador de campeonato do Discord (mesmo processo): as ações do
// painel do organizador na web disparam os efeitos no Discord (placar ao vivo, canal dos fundadores,
// anúncios @CAMP, sala). O controlador preenche estas funções quando inicia; até lá, são no-ops.
/** @type {Record<string, ((...args: any[]) => Promise<any>) | undefined>} */
const championshipBridge = {};
// Ponte de partidas (RF-PAR): diferente da de campeonato (que só dispara efeitos no Discord), esta
// EXECUTA a criação/entrada na fila dentro do controlador do Discord — porque a fila vive num tópico
// de fórum com temporizadores em memória. O controlador preenche estas funções ao iniciar.
/** @type {Record<string, ((...args: any[]) => Promise<any>) | undefined>} */
const matchBridge = {};
const app = await createApp({
  config,
  runtimeState,
  playerService,
  championshipService,
  leagueService,
  clubService,
  matchService,
  championshipBridge,
  matchBridge,
  steamService,
  challengeService,
  hiringService,
});
let stopDiscord = async () => {};
let stopJobs = async () => {};
let stopping = false;

/** @param {string} signal */
async function stop(signal) {
  if (stopping) return;
  stopping = true;
  app.log.info({ signal }, "Encerrando o SOPO com segurança.");
  await Promise.allSettled([stopDiscord(), stopJobs()]);
  if (databaseClient) await databaseClient.$disconnect();
  await app.close();
  app.log.info("SOPO encerrado com segurança.");
}

try {
  if (databaseClient) {
    await checkDatabaseConnection(databaseClient);
    runtimeState.database = "ready";
    app.log.info("Conexão com o PostgreSQL confirmada.");
  }
  // A API ocupa a porta antes do login no Discord. Assim, uma segunda execução falha sem disputar
  // a mesma sessão do bot com a instância que já está funcionando.
  await app.listen({ host: config.host, port: config.port });
  app.log.info({ port: config.port }, "Servidor SOPO iniciado.");
  stopJobs = await startJobs({ config, logger: app.log, runtimeState });
  stopDiscord = await startDiscord({
    config,
    logger: app.log,
    runtimeState,
    playerService,
    playerRepository,
    clubService,
    hiringService,
    leagueService,
    matchService,
    championshipService,
    championshipBridge,
    matchBridge,
    settingsRepository,
    steamService,
    challengeService,
  });
} catch (error) {
  if (runtimeState.database === "starting") runtimeState.database = "error";
  const errorCode =
    error && typeof error === "object" && "code" in error ? String(error.code) : undefined;
  if (errorCode === "EADDRINUSE") {
    app.log.fatal(
      { port: config.port },
      "Já existe outra execução do SOPO usando esta porta. Encerre a anterior com Ctrl+C antes de iniciar novamente.",
    );
  } else {
    app.log.fatal({ error }, "Não foi possível iniciar o SOPO.");
  }
  await stop("STARTUP_ERROR");
  process.exitCode = 1;
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    try {
      await stop(signal);
      process.exit(0);
    } catch (error) {
      app.log.error({ error }, "Falha durante o encerramento.");
      process.exit(1);
    }
  });
}
