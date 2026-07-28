import { Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { createAdminController } from "./admin.js";
import {
  ensureCommandChannels,
  recreateDeletedCommandHelp,
  recreateDeletedHelpPost,
  refreshHelpPosts,
  runDiscordBootstrap,
} from "./bootstrap.js";
import { createChampionshipController } from "./championship.js";
import { createChannelJanitor } from "./channel-janitor.js";
import { createClubRankingController } from "./club-ranking.js";
import { createClubController } from "./clubs.js";
import { discordErrorDetails } from "./error-details.js";
import { createFounderChallengeController } from "./founder-challenge.js";
import { createHiringController } from "./hiring.js";
import { createLeagueScheduler } from "./league-scheduler.js";
import { createMatchController } from "./match.js";
import { createPlayerRankingController } from "./player-ranking.js";

/** @typedef {ReturnType<typeof import("@sopo/config").loadConfig>} SopoConfig */
/** @typedef {"disabled" | "starting" | "connected" | "ready" | "error"} ServiceState */

/**
 * @param {{
 *   config: SopoConfig,
 *   logger: import("fastify").FastifyBaseLogger,
 *   runtimeState: { discord: ServiceState },
 *   playerService?: ReturnType<typeof import("@sopo/core").createPlayerService> | null,
 *   playerRepository?: import("./player-ranking.js").RankingPanelRepository | null,
 *   clubService?: ReturnType<typeof import("@sopo/core").createClubService> | null,
 *   hiringService?: ReturnType<typeof import("@sopo/core").createHiringService> | null,
 *   leagueService?: ReturnType<typeof import("@sopo/core").createLeagueService> | null,
 *   matchService?: ReturnType<typeof import("@sopo/core").createMatchService> | null,
 *   championshipService?: ReturnType<typeof import("@sopo/core").createChampionshipService> | null,
 *   championshipBridge?: Record<string, ((...args: any[]) => Promise<any>) | undefined>,
 *   matchBridge?: Record<string, ((...args: any[]) => Promise<any>) | undefined>,
 *   settingsRepository?: ReturnType<typeof import("@sopo/database").createSettingsRepository> | null,
 *   steamService?: ReturnType<typeof import("../steam-service.js").createSteamService> | null,
 *   challengeService?: ReturnType<typeof import("@sopo/core").createChallengeService> | null,
 * }} options
 */
export async function startDiscord({
  config,
  logger,
  runtimeState,
  playerService = null,
  playerRepository = null,
  clubService = null,
  hiringService = null,
  leagueService = null,
  matchService = null,
  championshipService = null,
  championshipBridge = {},
  matchBridge = {},
  settingsRepository = null,
  steamService = null,
  challengeService = null,
}) {
  if (!config.discord.enabled) {
    runtimeState.discord = "disabled";
    logger.info("Conexão com o Discord desativada por configuração.");
    return async () => {};
  }

  runtimeState.discord = "starting";
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.DirectMessages,
    ],
    partials: [Partials.Channel, Partials.Message],
  });
  let stopPlayerRanking = () => {};
  let stopClubs = () => {};
  let stopHiring = () => {};
  let stopClubRanking = () => {};
  let stopLeagueScheduler = () => {};
  let stopMatches = () => {};
  let stopChampionship = () => {};
  let stopFounderChallenge = () => {};
  let stopAdmin = () => {};
  let stopChannelJanitor = () => {};
  /** @type {((thread: any) => void) | null} */
  let onHelpThreadDelete = null;
  /** @type {((message: any) => void) | null} */
  let onCommandHelpMessageDelete = null;
  // Canais dos comandos `/criar-clube` (1.15.19) e `/partida` (1.15.20), garantidos no boot por
  // ensureCommandChannels e repassados aos controladores. Null quando não há servidor/banco.
  /** @type {string | null} */
  let clubCreationChannelId = null;
  /** @type {string | null} */
  let matchCommandChannelId = null;

  client.on(Events.Error, (error) => {
    if (!client.isReady()) runtimeState.discord = "error";
    logger.error({ discordError: discordErrorDetails(error) }, "Erro no cliente do Discord.");
  });

  client.on(Events.ShardDisconnect, () => {
    if (runtimeState.discord === "ready") runtimeState.discord = "starting";
  });

  client.on(Events.ShardReady, () => {
    if (runtimeState.discord !== "disabled") runtimeState.discord = "ready";
  });

  client.on(Events.ShardResume, () => {
    if (runtimeState.discord !== "disabled") runtimeState.discord = "ready";
  });

  try {
    await client.login(config.discord.token);
    // `login()` resolve não garante que o evento `ClientReady` já disparou — em servidores
    // maiores, o carregamento inicial de membros (exigido pelo intent GuildMembers) pode demorar
    // mais que a validação do token. Sem esperar aqui, o SOPO derrubava a própria conexão
    // achando que o Discord nunca ficou pronto, mesmo quando ele ficaria pronto poucos instantes
    // depois.
    if (!client.isReady()) {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          client.off(Events.ClientReady, onReady);
          reject(
            new Error("O Discord não confirmou que a sessão do SOPO está pronta a tempo (30s)."),
          );
        }, 30_000);
        function onReady() {
          clearTimeout(timeout);
          resolve(undefined);
        }
        client.once(Events.ClientReady, onReady);
      });
    }
    if (!client.user || !client.isReady()) {
      throw new Error("O Discord não confirmou que a sessão do SOPO está pronta.");
    }

    runtimeState.discord = "connected";
    logger.info({ discordUser: client.user.tag }, "SOPO conectado ao Discord.");

    const guild = config.discord.guildId ? await client.guilds.fetch(config.discord.guildId) : null;

    // O provisionamento automático roda antes de qualquer outro módulo: ele cria os cargos e
    // canais que os módulos de clubes e ranking de jogadores exigem para ligar. A partir da 2.0.0
    // ele RECONCILIA em todo boot (idempotente): recria com segurança qualquer canal/fórum apagado
    // à mão (ex.: o fórum de ajuda), sem duplicar nada. Best-effort: uma falha aqui é registrada,
    // mas NÃO derruba a inicialização — os recursos já existentes continuam de pé (igual às
    // reconciliações de posts de ajuda e canais de comando logo abaixo).
    if (guild) {
      await runDiscordBootstrap({
        guild,
        client,
        logger,
        settingsRepository,
        discordConfig: config.discord,
      }).catch((error) => {
        logger.warn(
          { discordError: discordErrorDetails(error) },
          "Falha no provisionamento/reconciliação automática do servidor Discord na inicialização.",
        );
      });
      // Posts de ajuda: a cada inicialização do bot, ATUALIZA o conteúdo no lugar (2.0.0) — edita o
      // post rastreado em vez de apagar+recriar, para não gerar enxurrada de posts a cada reinício.
      // Best-effort: nunca derruba a inicialização.
      await refreshHelpPosts({ guild, client, settingsRepository, logger }).catch((error) => {
        logger.warn(
          { discordError: discordErrorDetails(error) },
          "Falha ao atualizar os posts de ajuda na inicialização.",
        );
      });
      // Canais dos comandos `/criar-clube` e `/entrar-clube` (1.15.19): garante o canal club-creation
      // (criando-o se faltar, mesmo em servidores já provisionados) e fixa a ajuda nele e no
      // club-signings. Roda todo boot e nunca derruba a inicialização.
      const commandChannels = await ensureCommandChannels({
        guild,
        client,
        settingsRepository,
        discordConfig: config.discord,
        logger,
      }).catch((error) => {
        logger.warn(
          { discordError: discordErrorDetails(error) },
          "Falha ao garantir os canais de comando de clube/contratação/partida.",
        );
        return { clubCreationChannelId: null, matchCommandChannelId: null };
      });
      clubCreationChannelId = commandChannels.clubCreationChannelId;
      matchCommandChannelId = commandChannels.matchCommandChannelId;
      // Autocuidado dos posts de ajuda: se um post for apagado com o bot já rodando, ele é recriado
      // sozinho — o mesmo comportamento do painel de score mundial via MessageDelete. Como os posts
      // de ajuda são threads de fórum, o gatilho é `ThreadDelete`. Registrado só depois do
      // refreshHelpPosts acima, e com trava anti-laço (throttle) para nunca virar apaga-recria em série.
      onHelpThreadDelete = (thread) => {
        void recreateDeletedHelpPost({
          client,
          deletedThreadId: thread?.id,
          settingsRepository,
          logger,
        }).catch((error) =>
          logger.warn(
            { discordError: discordErrorDetails(error) },
            "Falha ao recriar post de ajuda apagado.",
          ),
        );
      };
      client.on(Events.ThreadDelete, onHelpThreadDelete);

      // Autocura das mensagens FIXADAS de ajuda dos canais de comando (`criar-clube`,
      // `contratacoes` e `partidas`): se alguém apagar a mensagem com o bot rodando, ela é
      // republicada e refixada na hora — antes só voltava no próximo boot. Filtra por canal para
      // não fazer uma leitura de settings a cada exclusão de mensagem do servidor.
      const signingsChannelId = config.discord.clubs.clubSigningsChannelId;
      onCommandHelpMessageDelete = (message) => {
        const channelId = message?.channelId;
        if (!channelId) return;
        if (
          channelId !== clubCreationChannelId &&
          channelId !== signingsChannelId &&
          channelId !== matchCommandChannelId
        )
          return;
        void recreateDeletedCommandHelp({
          client,
          deletedMessageId: message?.id,
          settingsRepository,
          logger,
        }).catch((error) =>
          logger.warn(
            { discordError: discordErrorDetails(error) },
            "Falha ao recriar a ajuda fixada de canal de comando apagada.",
          ),
        );
      };
      client.on(Events.MessageDelete, onCommandHelpMessageDelete);
    }

    // Clubes é registrado ANTES do ranking de jogadores de propósito: ambos ouvem
    // `GuildMemberRemove` de forma independente, e o ranking anonimiza o perfil (zerando
    // `discordUserId`) nesse mesmo evento. Registrar clubes primeiro garante que seu
    // processamento de saída (que já é por `profileId`, não por `discordUserId`) rode antes
    // da anonimização na mesma volta de eventos, reduzindo — sem eliminar — a janela de
    // corrida. A rede de segurança definitiva é a varredura de órfãos no loop de recuperação
    // do módulo de clubes.
    if (config.discord.clubs.enabled) {
      if (!clubService || !guild) {
        throw new Error("O módulo de clubes foi ativado sem banco ou servidor configurado.");
      }
      const controller = createClubController({
        client,
        guild,
        config: { ...config.discord.clubs, creationChannelId: clubCreationChannelId ?? undefined },
        clubService,
        logger,
      });
      stopClubs = await controller.start();

      // Liga + contratação (RF-CLB / RF-CON) reaproveitam a mesma chave de ativação do módulo de
      // clubes: quem já ligou DISCORD_CLUBS_ENABLED ganha os dois de uma vez, sem precisar de mais
      // uma variável de ambiente nova só para isso. A contratação liga com o canal CONTRATAÇÃO
      // (club-signings), onde `/entrar-clube` roda (1.15.19); os fóruns por idioma seguem como
      // reserva de entrada. Sem o canal e sem fóruns, fica de fora sem derrubar o resto.
      // O canal CONTRATAÇÃO (club-signings) é obrigatório para a contratação: além de ser onde
      // `/entrar-clube` roda (1.15.19), é onde nasce a thread privada de votação dos diretores —
      // sem ele nem o fluxo por fórum funciona. Os fóruns por idioma são só uma reserva de entrada.
      const candidacyForumIds = config.discord.clubs.candidacyForumIds ?? [];
      const clubSigningsChannelId = config.discord.clubs.clubSigningsChannelId;
      if (hiringService && clubSigningsChannelId) {
        const hiringController = createHiringController({
          client,
          guild,
          config: {
            candidacyForumIds,
            hiringChannelId: clubSigningsChannelId,
            boardRoleId: config.discord.clubs.boardRoleId,
          },
          clubService,
          hiringService,
          logger,
        });
        stopHiring = await hiringController.start();
      } else if (hiringService) {
        logger.warn(
          "Contratação (RF-CON) não iniciada: canal de contratação " +
            "(DISCORD_CLUB_SIGNINGS_CHANNEL_ID) ausente.",
        );
      }

      if (leagueService && config.discord.clubs.clubRankingChannelId) {
        const clubRankingController = createClubRankingController({
          client,
          guild,
          config: { channelId: config.discord.clubs.clubRankingChannelId },
          leagueService,
          logger,
        });
        stopClubRanking = await clubRankingController.start();
      }

      // Manutenção de ligas (1.13.0): reorganização semanal (1º sobe, último desce) e reset de
      // pontos a cada 2 meses. Roda de hora em hora e é idempotente por tempo — o painel de
      // Club Ranking reflete as mudanças na sua própria atualização periódica.
      if (leagueService && guild) {
        const leagueScheduler = createLeagueScheduler({ guildId: guild.id, leagueService, logger });
        stopLeagueScheduler = await leagueScheduler.start();
      }
    }

    if (config.discord.playerRanking.enabled) {
      if (!playerService || !playerRepository || !guild) {
        throw new Error("O módulo de jogadores foi ativado sem banco ou servidor configurado.");
      }
      const controller = createPlayerRankingController({
        client,
        guild,
        config: config.discord.playerRanking,
        playerService,
        playerRepository,
        steamService,
        logger,
      });
      stopPlayerRanking = await controller.start();
    }

    // Partidas comuns 5v5/6v6 (RF-PAR): ligam com o banco disponível e ou o canal do comando
    // `/partida` (1.15.20) ou ao menos um fórum de partida (reserva). Não dependem de
    // DISCORD_CLUBS_ENABLED — usam os perfis de jogador (Score Mundial). Sem nenhum dos dois, ficam
    // de fora sem derrubar o resto.
    const matchForumIds = config.discord.championship.matchForumIds ?? [];
    if (matchService && guild && (matchCommandChannelId || matchForumIds.length > 0)) {
      const matchController = createMatchController({
        client,
        guild,
        config: {
          matchForumIds,
          matchForums: config.discord.championship.matchForums,
          matchesCategoryId: config.discord.championship.matchesCategoryId,
          matchCommandChannelId: matchCommandChannelId ?? undefined,
          organizerRoleId: config.discord.championship.organizerRoleId,
          adminRoleId: config.discord.clubs.adminRoleId,
        },
        matchService,
        bridge: matchBridge,
        logger,
      });
      stopMatches = await matchController.start();
    } else if (matchService && guild) {
      logger.warn(
        "Partidas (RF-PAR) não iniciadas: nenhum fórum de partida configurado " +
          "(DISCORD_MATCH_FORUM_EN_ID / DISCORD_MATCH_FORUM_ES_BR_ID).",
      );
    }

    // Campeonato (RF-CAM): painel do organizador, inscrição de clubes, canal dos fundadores e placar
    // ao vivo. Liga quando há banco (championshipService), servidor, clubes (para resolver o clube do
    // fundador) e o canal de campeonato provisionado.
    if (championshipService && clubService && guild && config.discord.championship.channelId) {
      const championshipController = createChampionshipController({
        client,
        guild,
        config: {
          organizerRoleId: config.discord.championship.organizerRoleId,
          champRoleId: config.discord.championship.champRoleId,
          championshipChannelId: config.discord.championship.channelId,
          foundersChannelId: config.discord.championship.foundersChannelId,
          matchesCategoryId: config.discord.championship.matchesCategoryId,
          founderRoleId: config.discord.clubs.founderRoleId,
          boardRoleId: config.discord.clubs.boardRoleId,
          adminRoleId: config.discord.clubs.adminRoleId,
        },
        championshipService,
        clubService,
        bridge: championshipBridge,
        logger,
      });
      stopChampionship = await championshipController.start();
    } else if (championshipService && guild) {
      logger.warn(
        "Campeonato (RF-CAM) não iniciado: canal de campeonato ou serviço de clubes ausente " +
          "(DISCORD_CHAMPIONSHIP_CHANNEL_ID / DISCORD_CLUBS_ENABLED).",
      );
    }

    // Desafios amistosos entre clubes (RF-DES, 2.0.0): comando `/desafio` no canal dos fundadores.
    // Liga quando há banco (challengeService), servidor, serviço de clubes (para achar o clube do
    // fundador) e o canal dos fundadores provisionado. Sem o canal, o controlador só avisa e sai.
    if (challengeService && clubService && guild && config.discord.championship.foundersChannelId) {
      const founderChallengeController = createFounderChallengeController({
        client,
        guild,
        config: {
          foundersChannelId: config.discord.championship.foundersChannelId,
          founderRoleId: config.discord.clubs.founderRoleId,
        },
        clubService,
        challengeService,
        logger,
      });
      stopFounderChallenge = await founderChallengeController.start();
    } else if (challengeService && guild) {
      logger.warn(
        "Desafios entre clubes (RF-DES) não iniciados: canal dos fundadores ausente " +
          "(DISCORD_FOUNDERS_CHANNEL_ID) ou módulo de clubes desligado.",
      );
    }

    // Painel de administração (item 17, 2.2.1): comando /admin restrito ao cargo ADMIN, com ferramentas
    // de moderação (ajuste de MMR + aprovações pendentes). Só liga se houver cargo ADMIN configurado.
    if (guild && playerService && clubService && config.discord.clubs.adminRoleId) {
      const adminController = createAdminController({
        client,
        guild,
        config: {
          adminChannelId: config.discord.clubs.adminChannelId,
          adminRoleId: config.discord.clubs.adminRoleId,
        },
        playerService,
        clubService,
        logger,
      });
      stopAdmin = await adminController.start();
    }

    // Zelador de canais: mantém somente o painel fixo no World Score e no Club Ranking, apagando
    // o resto a cada 60s (pedido explícito do projeto, para não acumular mensagens do bot nesses
    // dois canais). Registrado por último e de forma independente de cada módulo estar ativo —
    // vigia qualquer um dos dois painéis que já estiver rodando.
    if (playerRepository || leagueService) {
      const channelJanitor = createChannelJanitor({ client, logger });
      if (config.discord.playerRanking.enabled && config.discord.playerRanking.channelId) {
        channelJanitor.watch({
          channelId: config.discord.playerRanking.channelId,
          getPanelMessageId: async () =>
            (await playerRepository.getRankingPanel(guild.id))?.messageId ?? null,
        });
      }
      if (config.discord.clubs.enabled && config.discord.clubs.clubRankingChannelId && leagueService) {
        channelJanitor.watch({
          channelId: config.discord.clubs.clubRankingChannelId,
          getPanelMessageId: async () =>
            (await leagueService.getRankingPanel(guild.id))?.messageId ?? null,
        });
      }
      stopChannelJanitor = await channelJanitor.start();
    }

    runtimeState.discord = "ready";
  } catch (error) {
    runtimeState.discord = "error";
    logger.error(
      { discordError: discordErrorDetails(error) },
      "Falha ao preparar os recursos do Discord.",
    );
    stopPlayerRanking();
    stopClubs();
    stopHiring();
    stopClubRanking();
    stopLeagueScheduler();
    stopMatches();
    stopChampionship();
    stopFounderChallenge();
    stopAdmin();
    stopChannelJanitor();
    await client.destroy().catch(() => undefined);
    throw error;
  }

  return async () => {
    stopPlayerRanking();
    stopClubs();
    stopHiring();
    stopClubRanking();
    stopLeagueScheduler();
    stopMatches();
    stopChampionship();
    stopFounderChallenge();
    stopAdmin();
    stopChannelJanitor();
    if (onHelpThreadDelete) client.off(Events.ThreadDelete, onHelpThreadDelete);
    if (onCommandHelpMessageDelete) client.off(Events.MessageDelete, onCommandHelpMessageDelete);
    await client.destroy();
    runtimeState.discord = "disabled";
  };
}
