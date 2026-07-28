import { existsSync } from "node:fs";
import { resolve } from "node:path";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import {
  championshipsResponseSchema,
  discordUserIdParamsSchema,
  healthResponseSchema,
  playerProfileResponseSchema,
  playerRankingQuerySchema,
  playerRankingResponseSchema,
} from "@sopo/contracts";
import {
  CHAMPIONSHIP_ROOM_NAME,
  ChampionshipError,
  calculateWinRate,
  championshipMaxClubs,
  computeLeagueStandings,
  formatClubCountry,
  generateChampionshipRoomPassword,
  isTerminalChampionshipState,
  MatchError,
  PlayerError,
  topClubIdsFromStandings,
  validateChampionshipSchedule,
} from "@sopo/core";
import { translate } from "@sopo/i18n";
import Fastify from "fastify";
import { registerAuthRoutes, requireOrganizer, requireAdmin } from "./auth.js";

/** @typedef {ReturnType<typeof import("@sopo/config").loadConfig>} SopoConfig */
/** @typedef {"disabled" | "starting" | "connected" | "ready" | "error"} ServiceState */

/**
 * @typedef RuntimeState
 * @property {ServiceState} discord
 * @property {ServiceState} database
 * @property {ServiceState} jobs
 */

/**
 * @param {{
 *   config: SopoConfig,
 *   runtimeState: RuntimeState,
 *   playerService?: ReturnType<typeof import("@sopo/core").createPlayerService> | null,
 *   championshipService?: ReturnType<typeof import("@sopo/core").createChampionshipService> | null,
 *   leagueService?: ReturnType<typeof import("@sopo/core").createLeagueService> | null,
 *   clubService?: ReturnType<typeof import("@sopo/core").createClubService> | null,
 *   matchService?: ReturnType<typeof import("@sopo/core").createMatchService> | null,
 *   championshipBridge?: Record<string, ((...args: any[]) => Promise<any>) | undefined>,
 *   matchBridge?: Record<string, ((...args: any[]) => Promise<any>) | undefined>,
 * }} options
 */
export async function createApp({
  config,
  runtimeState,
  playerService = null,
  championshipService = null,
  leagueService = null,
  clubService = null,
  matchService = null,
  championshipBridge = {},
  matchBridge = {},
  steamService = null,
  challengeService = null,
  hiringService = null,
}) {
  const app = Fastify({
    forceCloseConnections: true,
    logger: {
      level: config.logLevel,
      redact: ["req.headers.authorization", "req.headers.cookie"],
    },
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: config.webOrigin, credentials: true });
  await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });

  // Login pelo Discord (opcional): só liga quando `config.auth.enabled`. Sem isto, o site é público
  // de leitura e nenhuma rota de organizador na web existe. Cookies são tratados à mão no auth.js
  // (sem plugin), então nenhuma dependência nova entra no lockfile.
  if (config.auth.enabled) {
    registerAuthRoutes(app, { config, steamService });
  }

  /** @param {import("fastify").FastifyRequest} request */
  const actorId = (request) =>
    /** @type {any} */ (request).session?.userId ?? config.discord.guildId ?? "web";

  app.get("/api", async () => ({
    name: "SOPO",
    fullName: "Sistema De Organização De Partidas Online",
    version: config.version,
  }));

  app.get("/api/health", async () => {
    return healthResponseSchema.parse({
      status: Object.values(runtimeState).includes("error") ? "degraded" : "ok",
      name: "SOPO",
      version: config.version,
      timestamp: new Date().toISOString(),
      services: {
        api: "ready",
        database: runtimeState.database,
        discord: runtimeState.discord,
        jobs: runtimeState.jobs,
      },
    });
  });

  app.get("/api/players/ranking", async (request, reply) => {
    if (!playerService) {
      return reply.code(503).send({
        error: "DATABASE_UNAVAILABLE",
        message: "O ranque estará disponível quando o PostgreSQL estiver ligado.",
      });
    }

    const query = playerRankingQuerySchema.parse(request.query);
    return playerRankingResponseSchema.parse(await playerService.listRanking(query));
  });

  // Diretório simples de jogadores (nome + Discord ID) para os seletores do site — por exemplo, na
  // criação de clube, para escolher os 4 convidados pelo NOME em vez do ID. Só nomes visíveis, que já
  // aparecem no ranking público; exige apenas estar logado.
  app.get("/api/players/directory", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) return;
    if (!playerService) return { players: [] };
    const players = await playerService.listVisiblePlayers();
    return {
      players: players
        .filter((player) => player.discordUserId)
        .map((player) => ({
          discordUserId: player.discordUserId,
          displayName: player.displayName ?? player.discordUserId,
        }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    };
  });

  app.get("/api/players/discord/:discordUserId", async (request, reply) => {
    if (!playerService) {
      return reply.code(503).send({
        error: "DATABASE_UNAVAILABLE",
        message: "O perfil estará disponível quando o PostgreSQL estiver ligado.",
      });
    }

    const { discordUserId } = discordUserIdParamsSchema.parse(request.params);
    // Steam (2.0.0): atualiza o cache (jogando agora, conquistas, totais) se estiver velho, antes de
    // ler o perfil. Best-effort — nunca derruba a resposta; se a Steam falhar, mostra o último cache.
    if (steamService) await steamService.refreshIfStale(discordUserId);
    return playerProfileResponseSchema.parse(await playerService.getProfile(discordUserId));
  });

  // Placar ao vivo do campeonato para o app web (RF-CAM-001, dupla interface: leitura). O painel do
  // organizador (escrita) fica no Discord; a web mostra a chave, os confrontos e o campeão ao vivo.
  // Painel de avisos da página inicial (2.2.1): agrega, numa só chamada pública, o último resultado de
  // campeonato, o líder da classificação, os próximos jogos e o clube em destaque (melhor
  // aproveitamento). Tudo derivado dos dados que já existem — nada é persistido.
  app.get("/api/home/highlights", async () => {
    const highlights = {
      generatedAt: new Date().toISOString(),
      lastResult: null,
      leader: null,
      upcoming: [],
      featuredClub: null,
    };
    const guildId = config.discord.guildId;

    if (championshipService && guildId) {
      const recent = await championshipService.listRecentChampionships({ guildId, limit: 6 });
      const active = recent.filter((championship) => championship.state !== "CANCELLED");
      const clubIds = new Set();
      for (const championship of active) {
        for (const match of championship.matches) {
          if (match.homeClubId) clubIds.add(match.homeClubId);
          if (match.awayClubId) clubIds.add(match.awayClubId);
          if (match.winnerClubId) clubIds.add(match.winnerClubId);
        }
      }
      const clubs = await championshipService.getClubsByIds([...clubIds]);
      const clubBrief = (id) =>
        id ? { name: clubs.get(id)?.name ?? "Clube", crestUrl: clubs.get(id)?.crestUrl ?? null } : null;

      // Último resultado: o jogo COMPLETED/WALKOVER mais recente (por resultAppliedAt).
      let last = null;
      for (const championship of active) {
        for (const match of championship.matches) {
          const decided = match.state === "COMPLETED" || match.state === "WALKOVER";
          if (decided && match.resultAppliedAt) {
            if (!last || new Date(match.resultAppliedAt) > new Date(last.match.resultAppliedAt)) {
              last = { match, championshipName: championship.name ?? null };
            }
          }
        }
      }
      if (last) {
        highlights.lastResult = {
          championshipName: last.championshipName,
          homeClub: clubBrief(last.match.homeClubId),
          awayClub: clubBrief(last.match.awayClubId),
          homeScore: last.match.homeScore,
          awayScore: last.match.awayScore,
          winnerName: last.match.winnerClubId ? clubBrief(last.match.winnerClubId)?.name : null,
          decidedAt: new Date(last.match.resultAppliedAt).toISOString(),
        };
      }

      // Líder: topo da classificação do 1º campeonato de liga/híbrido ainda em andamento.
      for (const championship of active) {
        const format = championship.format ?? "KNOCKOUT";
        const isLeague = format === "ROUND_ROBIN" || format === "HYBRID";
        if (!isLeague || championship.state === "COMPLETED") continue;
        const approvedIds = championship.entries
          .filter((entry) => entry.status === "APPROVED")
          .map((entry) => entry.clubId);
        const standingsMatches =
          format === "HYBRID"
            ? championship.matches.filter((match) => /^R\d+M\d+$/.test(match.slot))
            : championship.matches;
        const standings = computeLeagueStandings(approvedIds, standingsMatches);
        if (standings.length > 0 && standings[0].played > 0) {
          const top = standings[0];
          highlights.leader = {
            championshipName: championship.name ?? null,
            club: clubBrief(top.clubId),
            points: top.points,
            played: top.played,
            wins: top.wins,
            losses: top.losses,
          };
          break;
        }
      }

      // Próximos jogos: agendados no futuro, em ordem crescente (até 3).
      const upcoming = [];
      const now = Date.now();
      for (const championship of active) {
        for (const match of championship.matches) {
          if (match.state === "SCHEDULED" && match.scheduledAt && new Date(match.scheduledAt).getTime() > now) {
            upcoming.push({ match, championshipName: championship.name ?? null });
          }
        }
      }
      upcoming.sort((a, b) => new Date(a.match.scheduledAt) - new Date(b.match.scheduledAt));
      highlights.upcoming = upcoming.slice(0, 3).map(({ match, championshipName }) => ({
        championshipName,
        homeClub: clubBrief(match.homeClubId),
        awayClub: clubBrief(match.awayClubId),
        scheduledAt: new Date(match.scheduledAt).toISOString(),
      }));
    }

    // Destaque de clube (aproveitamento): melhor % de vitórias entre os 5 primeiros do ranking (V×D das
    // partidas de campeonato), com no mínimo 3 jogos; se ninguém tiver 3, cai para o 1º do ranking.
    if (clubService && championshipService) {
      const allClubs = await clubService.listClubs();
      const winRateOf = async (club) => {
        const matches = await championshipService.listTerminalMatchesForClub(club.id);
        let wins = 0;
        let losses = 0;
        for (const match of matches) {
          if (match.winnerClubId === club.id) wins += 1;
          else if (match.winnerClubId) losses += 1;
        }
        return { wins, losses, winRate: calculateWinRate(wins, losses) };
      };
      let best = null;
      for (const club of allClubs.slice(0, 5)) {
        const record = await winRateOf(club);
        if (record.wins + record.losses >= 3 && (!best || record.winRate > best.winRate)) {
          best = { club, ...record };
        }
      }
      if (!best && allClubs.length > 0) {
        best = { club: allClubs[0], ...(await winRateOf(allClubs[0])) };
      }
      if (best) {
        highlights.featuredClub = {
          name: best.club.name ?? "Clube",
          crestUrl: best.club.crestUrl ?? null,
          colorHex: best.club.colorHex ?? null,
          championshipTitles: best.club.championshipTitles ?? 0,
          wins: best.wins,
          losses: best.losses,
          winRate: best.winRate,
        };
      }
    }

    return highlights;
  });

  app.get("/api/championships", async (request, reply) => {
    if (!championshipService) {
      return reply.code(503).send({
        error: "DATABASE_UNAVAILABLE",
        message: "Os campeonatos estarão disponíveis quando o PostgreSQL estiver ligado.",
      });
    }
    const guildId = config.discord.guildId;
    if (!guildId) return { generatedAt: new Date().toISOString(), championships: [] };
    // Inclui os campeonatos ativos E os recém-concluídos (para o campeão aparecer na web); só os
    // cancelados ficam de fora.
    const recent = await championshipService.listRecentChampionships({ guildId, limit: 6 });
    const list = recent.filter((championship) => championship.state !== "CANCELLED");
    const championships = [];
    for (const championship of list) {
      const clubIds = new Set();
      for (const entry of championship.entries) clubIds.add(entry.clubId);
      for (const match of championship.matches) {
        if (match.homeClubId) clubIds.add(match.homeClubId);
        if (match.awayClubId) clubIds.add(match.awayClubId);
        if (match.winnerClubId) clubIds.add(match.winnerClubId);
      }
      if (championship.championClubId) clubIds.add(championship.championClubId);
      const clubs = await championshipService.getClubsByIds([...clubIds]);
      /** @param {string | null | undefined} id */
      const clubDto = (id) =>
        id
          ? { id, name: clubs.get(id)?.name ?? "Clube", crestUrl: clubs.get(id)?.crestUrl ?? null }
          : null;
      const format = championship.format ?? "KNOCKOUT";
      const approvedClubIds = championship.entries
        .filter((entry) => entry.status === "APPROVED")
        .map((entry) => entry.clubId);
      // Liga (2.0.0) e HÍBRIDO (2.2.1): a tabela de classificação já sai calculada aqui, para o site
      // não repetir a regra de desempate. No híbrido, conta SÓ os jogos de liga (slots RxMy) — os do
      // mata-mata que vierem depois não entram na classificação (o campeão sai da grande final).
      const standingsMatches =
        format === "HYBRID"
          ? championship.matches.filter((match) => /^R\d+M\d+$/.test(match.slot))
          : championship.matches;
      const standings =
        format === "ROUND_ROBIN" || format === "HYBRID"
          ? computeLeagueStandings(approvedClubIds, standingsMatches).map((row) => ({
              ...row,
              club: clubDto(row.clubId),
            }))
          : [];
      championships.push({
        id: championship.id,
        name: championship.name ?? null,
        prize: championship.prize ?? null,
        language: championship.language,
        teamSize: championship.teamSize,
        format,
        state: championship.state,
        championClub: clubDto(championship.championClubId),
        approvedClubs: approvedClubIds.map((clubId) => clubDto(clubId)),
        standings,
        matches: [...championship.matches]
          .sort((a, b) => a.slot.localeCompare(b.slot))
          .map((match) => ({
            slot: match.slot,
            day: match.day,
            state: match.state,
            scheduledAt: match.scheduledAt ? new Date(match.scheduledAt).toISOString() : null,
            homeClub: clubDto(match.homeClubId),
            awayClub: clubDto(match.awayClubId),
            winnerClub: clubDto(match.winnerClubId),
            homeScore: match.homeScore,
            awayScore: match.awayScore,
            decisionType: match.decisionType,
            resultAppliedAt: match.resultAppliedAt
              ? new Date(match.resultAppliedAt).toISOString()
              : null,
          })),
      });
    }
    return championshipsResponseSchema.parse({
      generatedAt: new Date().toISOString(),
      championships,
    });
  });

  // Todas as informações públicas dos clubes (pedido do projeto): nome, liga, pontos, títulos
  // acumulados, fundador e diretores. Só leitura, sem login.
  app.get("/api/clubs", async (request, reply) => {
    if (!leagueService) {
      return reply.code(503).send({
        error: "DATABASE_UNAVAILABLE",
        message: "Os clubes estarão disponíveis quando o PostgreSQL estiver ligado.",
      });
    }
    const guildId = config.discord.guildId;
    if (!guildId) return { generatedAt: new Date().toISOString(), clubs: [] };
    const clubs = await leagueService.listActiveClubsForRanking(guildId);
    const clubList = clubs.map((club) => {
      const founder = club.memberships.find((m) => m.isFounder);
      const directors = club.memberships
        .filter((m) => m.isDirector && !m.isFounder)
        .map((m) => m.profile?.displayName ?? "—");
      return {
        id: club.id,
        name: club.name ?? "Clube sem nome",
        league: club.league,
        clubPoints: club.clubPoints,
        championshipTitles: club.championshipTitles ?? 0,
        colorHex: club.colorHex ?? null,
        crestUrl: club.crestUrl ?? null,
        country: formatClubCountry(club.country)?.label ?? null,
        founderName: founder?.profile?.displayName ?? "—",
        directorNames: directors,
      };
    });
    // Item 13: pódio dos 3 primeiros do ranking, com V×D, títulos e aproveitamento. Calcula só para
    // os 3 (não para a lista inteira) para não pesar a cada poll. V×D vem das partidas de campeonato.
    const podium = [];
    for (const club of clubs.slice(0, 3)) {
      let wins = 0;
      let losses = 0;
      if (championshipService) {
        const matches = await championshipService.listTerminalMatchesForClub(club.id);
        for (const match of matches) {
          if (match.winnerClubId === club.id) wins += 1;
          else if (match.winnerClubId) losses += 1;
        }
      }
      podium.push({
        id: club.id,
        name: club.name ?? "Clube sem nome",
        colorHex: club.colorHex ?? null,
        crestUrl: club.crestUrl ?? null,
        championshipTitles: club.championshipTitles ?? 0,
        wins,
        losses,
        winRate: calculateWinRate(wins, losses),
      });
    }
    return { generatedAt: new Date().toISOString(), clubs: clubList, podium };
  });

  // Detalhe de um clube (carregado sob demanda quando o jogador expande o clube no site): todos os
  // membros e as estatísticas de campeonato (aproveitamento, V×D e as 3 últimas partidas). Só leitura,
  // sem login — expõe apenas dados públicos (nome de exibição, posição e cargo), nunca o id do Discord.
  app.get("/api/clubs/:id", async (request, reply) => {
    if (!clubService || !championshipService) {
      return reply.code(503).send({
        error: "DATABASE_UNAVAILABLE",
        message: "Os detalhes do clube estarão disponíveis quando o PostgreSQL estiver ligado.",
      });
    }
    const clubId = String(/** @type {any} */ (request.params).id);
    const club = await clubService.getClub(clubId);
    if (!club) {
      return reply.code(404).send({ error: "CLUB_NOT_FOUND", message: "Clube não encontrado." });
    }
    const roleRank = (m) => (m.isFounder ? 0 : m.isDirector ? 1 : 2);
    const members = club.memberships
      .filter((m) => !m.leftAt)
      .slice()
      .sort((a, b) => roleRank(a) - roleRank(b))
      .map((m) => ({
        id: m.id,
        name: m.profile?.displayName ?? null,
        position: m.profile?.position ?? null,
        isFounder: Boolean(m.isFounder),
        isDirector: Boolean(m.isDirector),
      }));

    const matches = await championshipService.listTerminalMatchesForClub(clubId);
    let wins = 0;
    let losses = 0;
    for (const match of matches) {
      if (match.winnerClubId === clubId) wins += 1;
      else if (match.winnerClubId) losses += 1; // participou e não venceu (W.O. duplo sem vencedor não conta)
    }
    const recent = matches.slice(0, 3);
    const opponentIds = recent
      .map((m) => (m.homeClubId === clubId ? m.awayClubId : m.homeClubId))
      .filter(Boolean);
    const opponents = await championshipService.getClubsByIds(opponentIds);
    const recentMatches = recent.map((match) => {
      const isHome = match.homeClubId === clubId;
      const opponentId = isHome ? match.awayClubId : match.homeClubId;
      const clubScore = isHome ? match.homeScore : match.awayScore;
      const oppScore = isHome ? match.awayScore : match.homeScore;
      const result = match.winnerClubId === clubId ? "WIN" : match.winnerClubId ? "LOSS" : "NONE";
      return {
        id: match.id,
        opponentName: opponentId ? (opponents.get(opponentId)?.name ?? null) : null,
        opponentCrestUrl: opponentId ? (opponents.get(opponentId)?.crestUrl ?? null) : null,
        result,
        clubScore: clubScore ?? null,
        oppScore: oppScore ?? null,
        walkover: match.state === "WALKOVER",
      };
    });

    // Histórico de amistosos entre clubes (RF-DES, 2.0.0): desafios já JOGADOS, do ponto de vista
    // deste clube. Só aparece quando o módulo de desafios está ligado (challengeService presente).
    let recentChallenges = [];
    if (challengeService) {
      const played = await challengeService
        .listHistoryForClub(clubId, { limit: 5 })
        .catch(() => []);
      const oppIds = played
        .map((c) => (c.challengerClubId === clubId ? c.opponentClubId : c.challengerClubId))
        .filter(Boolean);
      const challengeOpponents = await challengeService.resolveClubs(oppIds).catch(() => new Map());
      recentChallenges = played.map((c) => {
        const isChallenger = c.challengerClubId === clubId;
        const opponentId = isChallenger ? c.opponentClubId : c.challengerClubId;
        const clubScore = isChallenger ? c.challengerScore : c.opponentScore;
        const oppScore = isChallenger ? c.opponentScore : c.challengerScore;
        const result = c.winnerClubId === clubId ? "WIN" : c.winnerClubId ? "LOSS" : "DRAW";
        return {
          id: c.id,
          opponentName: opponentId ? (challengeOpponents.get(opponentId)?.name ?? null) : null,
          opponentCrestUrl: opponentId ? (challengeOpponents.get(opponentId)?.crestUrl ?? null) : null,
          result,
          clubScore: clubScore ?? null,
          oppScore: oppScore ?? null,
          playedAt: c.playedAt ? new Date(c.playedAt).toISOString() : null,
        };
      });
    }

    return {
      id: club.id,
      name: club.name ?? "Clube sem nome",
      colorHex: club.colorHex ?? null,
      crestUrl: club.crestUrl ?? null,
      country: formatClubCountry(club.country)?.label ?? null,
      league: club.league,
      members,
      stats: {
        wins,
        losses,
        winRate: calculateWinRate(wins, losses),
        recentMatches,
        recentChallenges,
      },
    };
  });

  // "Meu Clube" para o jogador logado (RF-CAM-001, dupla interface: leitura + inscrição do próprio
  // clube). Mostra o clube que a pessoa integra (sincronizado do Discord pelo mesmo backend) e, se ela
  // for FUNDADORA, os campeonatos com inscrições abertas para inscrever o clube daqui. Não exige o
  // cargo de organizador — é o próprio fundador agindo sobre o seu clube; a aprovação da inscrição
  // continua com o organizador (a entrada nasce PENDING).
  app.get("/api/my-club", async (request) => {
    const session = request.session;
    if (!session) return { authenticated: false, club: null, openChampionships: [] };
    if (!clubService) return { authenticated: true, club: null, openChampionships: [] };
    const club = await clubService.getClubByMemberDiscordUserId(session.userId).catch(() => null);
    if (!club) return { authenticated: true, club: null, openChampionships: [] };
    const membership = club.memberships.find(
      (m) => !m.leftAt && m.profile?.discordUserId === session.userId,
    );
    let openChampionships = [];
    if (championshipService && config.discord.guildId) {
      const active = await championshipService.listActiveChampionships({
        guildId: config.discord.guildId,
      });
      openChampionships = active
        .filter((championship) => championship.state === "ENROLLING")
        .map((championship) => ({
          id: championship.id,
          name: championship.name ?? null,
          language: championship.language,
          teamSize: championship.teamSize,
          entryStatus:
            championship.entries.find((entry) => entry.clubId === club.id)?.status ?? null,
        }));
    }
    return {
      authenticated: true,
      club: {
        id: club.id,
        name: club.name ?? "Clube sem nome",
        league: club.league,
        clubPoints: club.clubPoints,
        championshipTitles: club.championshipTitles ?? 0,
        colorHex: club.colorHex ?? null,
        crestUrl: club.crestUrl ?? null,
        country: formatClubCountry(club.country)?.label ?? null,
        isFounder: Boolean(membership?.isFounder),
        isDirector: Boolean(membership?.isDirector),
      },
      openChampionships,
    };
  });

  // Inscrição do próprio clube pelo FUNDADOR direto pela web. Espelha a regra do Discord: só o fundador
  // inscreve, e o clube precisa ter membros ativos suficientes para a modalidade. A entrada nasce
  // PENDING (o organizador aprova depois). Os efeitos no Discord saem pela `championshipBridge`.
  app.post("/api/my-club/enroll", async (request, reply) => {
    const session = request.session;
    if (!session) {
      return reply
        .code(401)
        .send({ error: "UNAUTHENTICATED", message: "Faça login com o Discord." });
    }
    if (!clubService || !championshipService) {
      return reply.code(503).send({ error: "DATABASE_UNAVAILABLE", message: "Indisponível." });
    }
    const body = /** @type {any} */ (request.body ?? {});
    const championshipId = body.championshipId;
    if (!championshipId) {
      return reply
        .code(400)
        .send({ error: "CHAMPIONSHIP_REQUIRED", message: "Escolha um campeonato." });
    }
    const club = await clubService.getClubByMemberDiscordUserId(session.userId).catch(() => null);
    if (!club) {
      return reply
        .code(404)
        .send({ error: "NO_CLUB", message: "Você não faz parte de um clube ativo." });
    }
    const membership = club.memberships.find(
      (m) => !m.leftAt && m.profile?.discordUserId === session.userId,
    );
    if (!membership?.isFounder) {
      return reply
        .code(403)
        .send({ error: "NOT_FOUNDER", message: "Apenas o fundador pode inscrever o clube." });
    }
    const champ = await championshipService.getChampionshipById(championshipId);
    const activeMembers = club.memberships.filter((m) => !m.leftAt).length;
    if (champ && activeMembers < champ.teamSize) {
      return reply.code(409).send({
        error: "NOT_ENOUGH_MEMBERS",
        message: `O clube precisa de pelo menos ${champ.teamSize} membros ativos para inscrever nesta modalidade.`,
      });
    }
    await championshipService.enrollClub({
      championshipId,
      clubId: club.id,
      enrolledByDiscordUserId: session.userId,
    });
    await championshipBridge.refreshLiveBoard?.(championshipId, {});
    return { ok: true };
  });

  // Escudo do clube por URL (item 3c, v2.2.1): o fundador define/remove a imagem que passa a
  // representar o clube no site. A validação (https, tamanho) e a checagem de fundador ficam no
  // core/repositório; aqui só resolvemos a sessão e mapeamos os erros de domínio para HTTP.
  app.post("/api/my-club/crest", async (request, reply) => {
    const session = request.session;
    if (!session) {
      return reply
        .code(401)
        .send({ error: "UNAUTHENTICATED", message: "Faça login com o Discord." });
    }
    if (!clubService) {
      return reply.code(503).send({ error: "DATABASE_UNAVAILABLE", message: "Indisponível." });
    }
    const body = /** @type {any} */ (request.body ?? {});
    try {
      const club = await clubService.setCrest({
        actorDiscordUserId: session.userId,
        crestUrl: body.crestUrl ?? null,
      });
      return { ok: true, crestUrl: club.crestUrl ?? null };
    } catch (error) {
      const err = /** @type {any} */ (error);
      if (err?.name === "ClubError") {
        return reply
          .code(typeof err.status === "number" ? err.status : 400)
          .send({ error: err.code ?? "CREST_ERROR", message: err.message });
      }
      throw error;
    }
  });

  // Amistosos (RF-DES) no site — paridade total com o `/desafio` do Discord. Site e Discord usam o
  // MESMO challengeService, então tudo fica em sincronia. Só o FUNDADOR do clube age.
  async function resolveFounderClub(discordUserId) {
    if (!clubService) return null;
    const club = await clubService.getClubByMemberDiscordUserId(discordUserId).catch(() => null);
    if (!club) return null;
    const founder = (club.memberships ?? []).find(
      (m) => m.isFounder && !m.leftAt && m.profile?.discordUserId === discordUserId,
    );
    return founder ? club : null;
  }

  /** Resolve sessão + clube do fundador; responde 401/503/403 e devolve null se não puder agir. */
  async function requireFounderContext(request, reply) {
    const session = request.session;
    if (!session) {
      reply.code(401).send({ error: "UNAUTHENTICATED", message: "Faça login com o Discord." });
      return null;
    }
    if (!challengeService || !clubService) {
      reply.code(503).send({ error: "DATABASE_UNAVAILABLE", message: "Indisponível." });
      return null;
    }
    const club = await resolveFounderClub(session.userId);
    if (!club) {
      reply.code(403).send({ error: "NOT_FOUNDER", message: "Apenas o fundador do clube pode fazer isto." });
      return null;
    }
    return { session, club };
  }

  function sendClubError(reply, error, fallbackCode) {
    const err = /** @type {any} */ (error);
    if (err?.name === "ClubError") {
      reply
        .code(typeof err.status === "number" ? err.status : 400)
        .send({ error: err.code ?? fallbackCode, message: err.message });
      return true;
    }
    return false;
  }

  /** Lado (mandante/visitante) do clube num desafio, ou null se não for parte dele. */
  function challengeSideFor(challenge, clubId) {
    if (challenge?.challengerClubId === clubId) return "challenger";
    if (challenge?.opponentClubId === clubId) return "opponent";
    return null;
  }

  // Criar um amistoso (o clube do fundador desafia outro clube).
  app.post("/api/challenges", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    const body = /** @type {any} */ (request.body ?? {});
    try {
      const challenge = await challengeService.createChallenge({
        guildId: config.discord.guildId ?? "web",
        challengerClubId: ctx.club.id,
        opponentClubId: body.opponentClubId ?? null,
        targetLeague: body.targetLeague ?? null,
        note: body.note ?? null,
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
        createdByDiscordUserId: ctx.session.userId,
      });
      return { ok: true, id: challenge.id };
    } catch (error) {
      if (sendClubError(reply, error, "CHALLENGE_ERROR")) return;
      throw error;
    }
  });

  // Listar os amistosos ativos que envolvem o clube do fundador.
  app.get("/api/challenges", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    const all = await challengeService.listActiveForGuild(config.discord.guildId ?? "web");
    const mine = (all ?? []).filter(
      (c) => c.challengerClubId === ctx.club.id || c.opponentClubId === ctx.club.id,
    );
    return { clubId: ctx.club.id, challenges: mine };
  });

  // Ações sobre um amistoso: aceitar, recusar, cancelar, reportar placar, escalação, confirmar,
  // contestar. Cada uma valida que o clube do fundador é parte do desafio.
  app.post("/api/challenges/:id/accept", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    try {
      await challengeService.acceptChallenge({
        id: /** @type {any} */ (request.params).id,
        acceptingClubId: ctx.club.id,
        acceptedByDiscordUserId: ctx.session.userId,
      });
      return { ok: true };
    } catch (error) {
      if (sendClubError(reply, error, "CHALLENGE_ERROR")) return;
      throw error;
    }
  });

  app.post("/api/challenges/:id/decline", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    try {
      await challengeService.declineChallenge({ id: /** @type {any} */ (request.params).id });
      return { ok: true };
    } catch (error) {
      if (sendClubError(reply, error, "CHALLENGE_ERROR")) return;
      throw error;
    }
  });

  app.post("/api/challenges/:id/cancel", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    try {
      await challengeService.cancelChallenge({ id: /** @type {any} */ (request.params).id });
      return { ok: true };
    } catch (error) {
      if (sendClubError(reply, error, "CHALLENGE_ERROR")) return;
      throw error;
    }
  });

  app.post("/api/challenges/:id/report", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    const body = /** @type {any} */ (request.body ?? {});
    try {
      await challengeService.reportResult({
        id: /** @type {any} */ (request.params).id,
        reportedByDiscordUserId: ctx.session.userId,
        reportedByClubId: ctx.club.id,
        challengerScore: Number(body.challengerScore),
        opponentScore: Number(body.opponentScore),
      });
      return { ok: true };
    } catch (error) {
      if (sendClubError(reply, error, "CHALLENGE_ERROR")) return;
      throw error;
    }
  });

  // Escalação: valida que os selecionados são MEMBROS ATIVOS do próprio clube (como no Discord).
  app.post("/api/challenges/:id/lineup", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    const body = /** @type {any} */ (request.body ?? {});
    const challenge = await challengeService.getChallenge(/** @type {any} */ (request.params).id);
    const side = challengeSideFor(challenge, ctx.club.id);
    if (!side) {
      return reply.code(403).send({ error: "NOT_IN_CHALLENGE", message: "Seu clube não faz parte deste amistoso." });
    }
    const memberIds = new Set(
      (ctx.club.memberships ?? [])
        .filter((m) => !m.leftAt)
        .map((m) => m.profile?.discordUserId)
        .filter(Boolean),
    );
    const selected = Array.isArray(body.discordUserIds) ? body.discordUserIds : [];
    if (selected.some((uid) => !memberIds.has(uid))) {
      return reply.code(400).send({ error: "LINEUP_NOT_MEMBER", message: "A escalação só pode conter membros do seu clube." });
    }
    try {
      await challengeService.setLineup({ id: challenge.id, side, discordUserIds: selected });
      return { ok: true };
    } catch (error) {
      if (sendClubError(reply, error, "CHALLENGE_ERROR")) return;
      throw error;
    }
  });

  app.post("/api/challenges/:id/confirm", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    try {
      await challengeService.confirmResult({ id: /** @type {any} */ (request.params).id });
      return { ok: true };
    } catch (error) {
      if (sendClubError(reply, error, "CHALLENGE_ERROR")) return;
      throw error;
    }
  });

  app.post("/api/challenges/:id/contest", async (request, reply) => {
    const ctx = await requireFounderContext(request, reply);
    if (!ctx) return;
    try {
      await challengeService.contestResult({ id: /** @type {any} */ (request.params).id });
      return { ok: true };
    } catch (error) {
      if (sendClubError(reply, error, "CHALLENGE_ERROR")) return;
      throw error;
    }
  });

  // Criação de clube pelo site (item 5 — paridade). O site dirige o pedido até "aguardando
  // consentimento"; daí o CONSENTIMENTO dos convidados, a aprovação do admin e o provisionamento
  // seguem pelo DISCORD (o loop de recuperação do bot entrega os convites por DM e cuida do resto).
  // Sem tópico do Discord, usamos um threadId sintético só de dígitos (a entrega é por DM).
  app.post("/api/my-club/create", async (request, reply) => {
    const session = request.session;
    if (!session) {
      return reply.code(401).send({ error: "UNAUTHENTICATED", message: "Faça login com o Discord." });
    }
    if (!clubService) {
      return reply.code(503).send({ error: "DATABASE_UNAVAILABLE", message: "Indisponível." });
    }
    const guildId = config.discord.guildId;
    if (!guildId) {
      return reply.code(503).send({ error: "GUILD_MISSING", message: "Servidor do Discord não configurado." });
    }
    const existing = await clubService.getClubByMemberDiscordUserId(session.userId).catch(() => null);
    if (existing) {
      return reply.code(409).send({ error: "ALREADY_IN_CLUB", message: "Você já está num clube." });
    }
    const body = /** @type {any} */ (request.body ?? {});
    let requestId = null;
    try {
      const syntheticThreadId = `${Date.now()}${Math.floor(Math.random() * 1e10)}`;
      const draft = await clubService.beginCreation({
        guildId,
        threadId: syntheticThreadId,
        founderDiscordUserId: session.userId,
        idempotencyKey: `web:${session.userId}:${Date.now()}`,
      });
      requestId = draft.id;
      await clubService.setCreationDetails({
        requestId,
        actorDiscordUserId: session.userId,
        name: body.name,
        color: body.color,
      });
      await clubService.setCreationCountry({
        requestId,
        actorDiscordUserId: session.userId,
        country: body.country,
      });
      await clubService.setCreationMembers({
        requestId,
        actorDiscordUserId: session.userId,
        memberDiscordUserIds: Array.isArray(body.memberDiscordUserIds) ? body.memberDiscordUserIds : [],
      });
      await clubService.openCreationConsent({
        requestId,
        actorDiscordUserId: session.userId,
        directorDiscordUserIds: Array.isArray(body.directorDiscordUserIds) ? body.directorDiscordUserIds : [],
      });
      return { ok: true, requestId };
    } catch (error) {
      // Não deixa um rascunho preso bloqueando novas tentativas do fundador.
      if (requestId) {
        await clubService
          .cancelCreation({ requestId, actorDiscordUserId: session.userId })
          .catch(() => undefined);
      }
      if (sendClubError(reply, error, "CLUB_CREATE_ERROR")) return;
      throw error;
    }
  });

  // Partidas (RF-PAR) no site: listar filas abertas (público) e criar/entrar/sair (jogador logado).
  // A fila é aberta e conduzida pelo controlador do Discord via `matchBridge` — site e Discord rodam
  // a MESMA lógica (mesmos temporizadores, mesmo painel do tópico), então tudo fica sincronizado.
  app.get("/api/matches/open", async (request) => {
    if (!matchService) return { generatedAt: new Date().toISOString(), matches: [] };
    // Sessão opcional (rota pública): quando logado, a sala/senha só é exposta para as filas em que o
    // próprio jogador está — nunca vaza a senha para o público, igual ao Discord (RF-PAR-006/007).
    const myId = request.session?.userId ?? null;
    const queues = await matchService.listOpenQueues();
    return {
      generatedAt: new Date().toISOString(),
      matches: queues.map((queue) => {
        const iAmIn = Boolean(myId) && queue.participants.some((p) => p.discordUserId === myId);
        return {
          forumThreadId: queue.forumThreadId,
          queueNumber: queue.queueNumber,
          teamSize: queue.teamSize,
          mode: queue.mode,
          state: queue.state,
          players: queue.participants.length,
          capacity: queue.teamSize * 2,
          goalkeepers: queue.participants.filter((p) => p.isGoalkeeper).length,
          members: queue.participants.map((p) => ({
            discordUserId: p.discordUserId,
            name: p.profile?.displayName ?? null,
            isGoalkeeper: Boolean(p.isGoalkeeper),
            isCreator: Boolean(p.isCreator),
            team: p.team ?? null,
          })),
          room:
            iAmIn && queue.roomName
              ? { name: queue.roomName, password: queue.password ?? null }
              : null,
        };
      }),
    };
  });

  /** @param {any} request @param {any} reply */
  const requireSession = (request, reply) => {
    const session = request.session;
    if (!session) {
      reply.code(401).send({ error: "UNAUTHENTICATED", message: "Faça login com o Discord." });
      return null;
    }
    return session;
  };
  /** @param {any} reply */
  const matchesUnavailable = (reply) =>
    reply.code(503).send({
      error: "MATCHES_UNAVAILABLE",
      message: "As partidas não estão disponíveis no momento.",
    });

  // Consentimento de convite para criar clube PELO SITE: o convidado logado vê seus convites
  // pendentes e aceita/recusa por aqui, espelhando os botões do Discord (mesmo back-end). Quando o
  // último aceite fecha o consentimento, o pedido vira PENDING_ADMIN e a recuperação do bot avisa a
  // administração — sem depender de o convidado abrir o Discord.
  app.get("/api/club-invitations", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) return;
    if (!clubService) return { invitations: [] };
    const requests = await clubService.listAwaitingConsentRequests();
    const invitations = requests
      .map((creationRequest) => {
        const mine = creationRequest.invitations.find(
          (invitation) => invitation.profile?.discordUserId === session.userId,
        );
        if (!mine || mine.status !== "PENDING") return null;
        return {
          requestId: creationRequest.id,
          clubName: creationRequest.name ?? "Novo clube",
          colorHex: creationRequest.colorHex ?? null,
          country: creationRequest.country ?? null,
          founderName: creationRequest.founderProfile?.displayName ?? "—",
          asDirector: mine.isDirector === true,
          acceptedCount: creationRequest.invitations.filter((i) => i.status === "ACCEPTED").length,
          totalCount: creationRequest.invitations.length,
        };
      })
      .filter(Boolean);
    return { invitations };
  });

  /** @param {any} request @param {any} reply @param {boolean} accepted */
  const respondToClubInvitation = async (request, reply, accepted) => {
    const session = requireSession(request, reply);
    if (!session) return;
    if (!clubService) {
      reply.code(503).send({ error: "CLUBS_UNAVAILABLE", message: "Indisponível no momento." });
      return;
    }
    try {
      const updated = await clubService.respondToCreation({
        requestId: request.params.requestId,
        discordUserId: session.userId,
        accepted,
      });
      return { ok: true, status: updated.status };
    } catch (error) {
      if (sendClubError(reply, error, "CONSENT_ERROR")) return;
      throw error;
    }
  };
  app.post("/api/club-invitations/:requestId/accept", (request, reply) =>
    respondToClubInvitation(request, reply, true),
  );
  app.post("/api/club-invitations/:requestId/decline", (request, reply) =>
    respondToClubInvitation(request, reply, false),
  );

  // "Pedir contrato" pelo site: um jogador logado abre uma candidatura para um clube específico. A
  // candidatura é criada aqui já com o clube e a posição do PERFIL do jogador; o painel de votação dos
  // diretores é criado pelo bot na recuperação (o site não cria threads do Discord). Um id sintético
  // (prefixo "web-") identifica a candidatura vinda do site.
  app.post("/api/clubs/:clubId/request-contract", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) return;
    if (!clubService || !hiringService || !playerService) {
      reply.code(503).send({ error: "HIRING_UNAVAILABLE", message: "Indisponível no momento." });
      return;
    }
    try {
      const players = await playerService.listVisiblePlayers();
      const me = players.find((player) => player.discordUserId === session.userId);
      if (!me) {
        reply.code(400).send({
          error: "NO_PROFILE",
          message: "Você precisa de um perfil de jogador — entre no ranking pelo Discord primeiro.",
        });
        return;
      }
      const syntheticId = `web-${Date.now()}${Math.floor(Math.random() * 1_000_000)}`;
      const candidacy = await hiringService.beginCandidacy({
        guildId: config.discord.guildId ?? "web",
        threadId: syntheticId,
        candidateDiscordUserId: session.userId,
        idempotencyKey: syntheticId,
      });
      await hiringService.selectClub({
        candidacyId: candidacy.id,
        destinationClubId: request.params.clubId,
      });
      await hiringService.selectPosition({ candidacyId: candidacy.id, position: me.position });
      return { ok: true };
    } catch (error) {
      reply.code(400).send({
        error: "HIRING_ERROR",
        message: error?.message ?? "Não foi possível pedir contrato agora.",
      });
    }
  });

  app.post("/api/matches", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) return reply;
    if (!matchBridge.createQueue) return matchesUnavailable(reply);
    const body = /** @type {any} */ (request.body ?? {});
    const requestedSize = Number(body.teamSize);
    const teamSize = [4, 5, 6, 7].includes(requestedSize) ? requestedSize : 5;
    const mode = body.mode === "NORMAL" ? "NORMAL" : "MIX";
    const language = body.language === "ES_BR" ? "ES_BR" : "EN";
    const result = await matchBridge.createQueue({
      teamSize,
      mode,
      language,
      creatorDiscordUserId: session.userId,
    });
    return result ?? { ok: true };
  });

  app.post("/api/matches/:forumThreadId/join", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) return reply;
    if (!matchBridge.join) return matchesUnavailable(reply);
    await matchBridge.join({
      forumThreadId: String(/** @type {any} */ (request.params).forumThreadId),
      discordUserId: session.userId,
    });
    return { ok: true };
  });

  app.post("/api/matches/:forumThreadId/leave", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) return reply;
    if (!matchBridge.leave) return matchesUnavailable(reply);
    await matchBridge.leave({
      forumThreadId: String(/** @type {any} */ (request.params).forumThreadId),
      discordUserId: session.userId,
    });
    return { ok: true };
  });

  app.post("/api/matches/:forumThreadId/goalkeeper", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) return reply;
    if (!matchBridge.setGoalkeeper) return matchesUnavailable(reply);
    const body = /** @type {any} */ (request.body ?? {});
    await matchBridge.setGoalkeeper({
      forumThreadId: String(/** @type {any} */ (request.params).forumThreadId),
      discordUserId: session.userId,
      isGoalkeeper: Boolean(body.isGoalkeeper),
    });
    return { ok: true };
  });

  // Escolha de time no modo NORMAL (RF-PAR-005) pelo site: participante escolhe o lado (ou sai do
  // time com team=null). Roda o MESMO núcleo do Discord via ponte, então o painel do tópico e o site
  // ficam sincronizados. `MatchError` propaga para o site responder o status certo.
  app.post("/api/matches/:forumThreadId/pick", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) return reply;
    if (!matchBridge.pickTeam) return matchesUnavailable(reply);
    const body = /** @type {any} */ (request.body ?? {});
    const team = body.team === "TEAM_A" || body.team === "TEAM_B" ? body.team : null;
    await matchBridge.pickTeam({
      forumThreadId: String(/** @type {any} */ (request.params).forumThreadId),
      discordUserId: session.userId,
      team,
    });
    return { ok: true };
  });

  // ─── Painel do organizador na web (RF-CAM-001): escrita autenticada pelo Discord ───
  // As duas interfaces (Discord e web) operam sobre o mesmo backend/serviço. Cada rota exige uma
  // sessão de ORGANIZADOR e dispara os efeitos no Discord (placar ao vivo, canal dos fundadores,
  // anúncios @CAMP, sala) pela `championshipBridge`. Só existe quando o login e o banco existem.
  if (config.auth.enabled && championshipService) {
    /** @param {any} request */
    const paramId = (request) => String(request.params.id);

    // ── Painel de admin no site (item 17, 2.2.1): rotas restritas ao cargo ADMIN ──
    app.post("/api/admin/mmr", { preHandler: requireAdmin }, async (request, reply) => {
      if (!playerService) return reply.code(503).send({ error: "UNAVAILABLE" });
      const body = request.body ?? {};
      const discordUserId = String(body.discordUserId ?? "").replace(/\D/g, "");
      const amount = Number.parseInt(body.amount, 10);
      if (!discordUserId) return reply.code(400).send({ error: "INVALID_PLAYER" });
      if (!Number.isInteger(amount) || amount === 0) return reply.code(400).send({ error: "INVALID_AMOUNT" });
      try {
        const updated = await playerService.applyMmrChange({
          discordUserId,
          amount,
          reason: "ADMIN_ADJUSTMENT",
          sourceType: "admin",
          actorDiscordId: request.session?.userId ?? null,
          idempotencyKey: `admin-web-mmr:${Date.now()}:${discordUserId}`,
          now: new Date(),
        });
        return { ok: true, mmr: updated?.mmr ?? updated?.balanceAfter ?? null };
      } catch {
        return reply.code(400).send({ error: "FAILED", message: "Não foi possível ajustar o MMR (o jogador tem perfil?)." });
      }
    });

    app.post("/api/admin/club-points", { preHandler: requireAdmin }, async (request, reply) => {
      if (!clubService) return reply.code(503).send({ error: "UNAVAILABLE" });
      const body = request.body ?? {};
      const clubId = String(body.clubId ?? "").trim();
      const amount = Number.parseInt(body.amount, 10);
      if (!clubId) return reply.code(400).send({ error: "INVALID_CLUB" });
      if (!Number.isInteger(amount) || amount === 0) return reply.code(400).send({ error: "INVALID_AMOUNT" });
      try {
        const updated = await clubService.adjustClubPoints({
          clubId,
          amount,
          actorDiscordId: request.session?.userId ?? null,
        });
        return { ok: true, clubPoints: updated?.clubPoints ?? null };
      } catch {
        return reply.code(400).send({ error: "FAILED", message: "Não foi possível ajustar os pontos do clube." });
      }
    });

    app.get("/api/admin/pending", { preHandler: requireAdmin }, async () => {
      if (!clubService) return { pending: [] };
      const requests = (await clubService.listPendingAdminRequests().catch(() => [])) ?? [];
      return {
        pending: requests.map((r) => ({
          id: r.id,
          name: r.name ?? r.clubName ?? null,
          threadId: r.threadId ?? null,
        })),
      };
    });

    // Detalhe completo para o painel do organizador (inclui inscrições pendentes e ids de confronto).
    app.get("/api/manage/championships", { preHandler: requireOrganizer }, async () => {
      const guildId = config.discord.guildId;
      if (!guildId) return { championships: [] };
      const list = await championshipService.listActiveChampionships({ guildId });
      // Busca todos os clubes ativos UMA vez por requisição; a lista de "inscrevíveis" é derivada
      // dela para cada campeonato abaixo (sem uma consulta por campeonato).
      const allClubs = clubService ? await clubService.listClubs() : [];
      const championships = [];
      for (const championship of list) {
        const clubIds = new Set();
        for (const entry of championship.entries) clubIds.add(entry.clubId);
        for (const match of championship.matches) {
          if (match.homeClubId) clubIds.add(match.homeClubId);
          if (match.awayClubId) clubIds.add(match.awayClubId);
          if (match.winnerClubId) clubIds.add(match.winnerClubId);
        }
        const clubs = await championshipService.getClubsByIds([...clubIds]);
        /** @param {string | null | undefined} id */
        const cn = (id) => (id ? { id, name: clubs.get(id)?.name ?? "Clube" } : null);
        // Clubes que o organizador pode inscrever direto pela web (espelha a regra do Discord):
        // só durante ENROLLING e com menos de 8 aprovados; o clube precisa estar ativo, regular
        // (sem prazos pendentes) e com membros ativos suficientes para a modalidade.
        const format = championship.format ?? "KNOCKOUT";
        const approvedCount = championship.entries.filter((e) => e.status === "APPROVED").length;
        const blockedClubIds = new Set(
          championship.entries
            .filter(
              (e) => e.status === "PENDING" || e.status === "APPROVED" || e.status === "WITHDRAWN",
            )
            .map((e) => e.clubId),
        );
        const enrollableClubs =
          championship.state === "ENROLLING" && approvedCount < championshipMaxClubs(format)
            ? allClubs
                .filter(
                  (club) =>
                    !blockedClubIds.has(club.id) &&
                    club.status === "ACTIVE" &&
                    !club.memberRegularizationDueAt &&
                    !club.leadershipRegularizationDueAt &&
                    club.memberships.filter((m) => !m.leftAt).length >= championship.teamSize,
                )
                .map((club) => ({ id: club.id, name: club.name }))
            : [];
        championships.push({
          id: championship.id,
          name: championship.name ?? null,
          prize: championship.prize ?? null,
          language: championship.language,
          teamSize: championship.teamSize,
          format,
          state: championship.state,
          enrollableClubs,
          entries: championship.entries.map((entry) => ({
            id: entry.id,
            clubId: entry.clubId,
            club: cn(entry.clubId),
            status: entry.status,
          })),
          matches: [...championship.matches]
            .sort((a, b) => a.slot.localeCompare(b.slot))
            .map((match) => ({
              id: match.id,
              slot: match.slot,
              day: match.day,
              state: match.state,
              scheduledAt: match.scheduledAt ? new Date(match.scheduledAt).toISOString() : null,
              homeClub: cn(match.homeClubId),
              awayClub: cn(match.awayClubId),
              winnerClub: cn(match.winnerClubId),
              homeScore: match.homeScore,
              awayScore: match.awayScore,
              decisionType: match.decisionType,
              resultAppliedAt: match.resultAppliedAt
                ? new Date(match.resultAppliedAt).toISOString()
                : null,
            })),
        });
      }
      return { championships };
    });

    app.post("/api/championships", { preHandler: requireOrganizer }, async (request) => {
      const body = /** @type {any} */ (request.body ?? {});
      const championship = await championshipService.createChampionship({
        guildId: config.discord.guildId,
        language: body.language,
        teamSize: Number(body.teamSize),
        name: body.name ?? null,
        prize: body.prize ?? null,
        // Formato (2.0.0): mata-mata de ida e volta (padrão) ou liga de pontos corridos.
        format: body.format ?? "KNOCKOUT",
        createdByDiscordUserId: actorId(request),
      });
      await championshipBridge.refreshLiveBoard?.(championship.id, {
        ping: true,
        note: "Novo campeonato! Inscrições abertas.",
      });
      return championship;
    });

    app.post(
      "/api/championships/:id/entries/:entryId/decision",
      { preHandler: requireOrganizer },
      async (request) => {
        const body = /** @type {any} */ (request.body ?? {});
        const result = await championshipService.decideEntry({
          entryId: String(/** @type {any} */ (request.params).entryId),
          approve: Boolean(body.approve),
          decidedByDiscordUserId: actorId(request),
          reason: body.reason ?? null,
        });
        await championshipBridge.refreshLiveBoard?.(
          result.championship.id,
          result.frozen ? { ping: true, note: "8 clubes confirmados! Inscrições encerradas." } : {},
        );
        return { frozen: result.frozen };
      },
    );

    // Inscrição direta pelo painel web (organizador): inscreve e já aprova o clube. Espelha o fluxo do
    // Discord — se com isto os 8 clubes forem confirmados, o serviço congela as inscrições (frozen).
    app.post(
      "/api/championships/:id/entries",
      { preHandler: requireOrganizer },
      async (request, reply) => {
        const body = /** @type {any} */ (request.body ?? {});
        if (!body.clubId) {
          return reply.code(400).send({ error: "CLUB_REQUIRED", message: "Selecione um clube." });
        }
        const entry = await championshipService.enrollClub({
          championshipId: paramId(request),
          clubId: String(body.clubId),
          enrolledByDiscordUserId: actorId(request),
        });
        let frozen = false;
        if (entry.status === "PENDING") {
          const decision = await championshipService.decideEntry({
            entryId: entry.id,
            approve: true,
            decidedByDiscordUserId: actorId(request),
          });
          frozen = decision.frozen;
        }
        await championshipBridge.refreshLiveBoard?.(
          paramId(request),
          frozen ? { ping: true, note: "8 clubes confirmados! Inscrições encerradas." } : {},
        );
        return { frozen };
      },
    );

    // Remoção de um clube inscrito ANTES de a chave ser montada. Depois disso não dá para simplesmente
    // tirar um clube — o organizador deve aplicar W.O. no confronto ou cancelar o campeonato.
    app.post(
      "/api/championships/:id/entries/:clubId/withdraw",
      { preHandler: requireOrganizer },
      async (request, reply) => {
        const current = await championshipService.getChampionshipById(paramId(request));
        if (!current) return reply.code(404).send({ error: "NOT_FOUND" });
        if (current.matches.length > 0 || isTerminalChampionshipState(current.state)) {
          return reply.code(409).send({
            error: "BRACKET_ALREADY_BUILT",
            message: "A chave já foi montada; use W.O. no confronto ou cancele o campeonato.",
          });
        }
        await championshipService.withdrawEntry({
          championshipId: paramId(request),
          clubId: String(/** @type {any} */ (request.params).clubId),
          requestedByDiscordUserId: actorId(request),
        });
        await championshipBridge.refreshLiveBoard?.(paramId(request), {});
        return { ok: true };
      },
    );

    app.post(
      "/api/championships/:id/bracket",
      { preHandler: requireOrganizer },
      async (request, reply) => {
        const championship = await championshipService.getChampionshipById(paramId(request));
        if (!championship) return reply.code(404).send({ error: "NOT_FOUND" });
        const approvedIds = championship.entries
          .filter((e) => e.status === "APPROVED")
          .map((e) => e.clubId);
        // Ramifica por formato: liga (ROUND_ROBIN, ou HÍBRIDO com >8 inscritos) gera as rodadas de
        // ida e volta; o mata-mata sorteia a chave de ida e volta (14 partidas), com W.O. natural.
        const format = championship.format ?? "KNOCKOUT";
        const runLeague =
          format === "ROUND_ROBIN" || (format === "HYBRID" && approvedIds.length > 8);
        const updated = runLeague
          ? await championshipService.buildLeagueSchedule({
              championshipId: championship.id,
              clubIds: approvedIds,
            })
          : await championshipService.buildTwoLeggedSchedule({
              championshipId: championship.id,
              seededClubIds: [
                ...approvedIds,
                ...Array(Math.max(0, championshipMaxClubs("KNOCKOUT") - approvedIds.length)).fill(
                  null,
                ),
              ],
            });
        await championshipBridge.ensureFoundersChannel?.(championship.id);
        await championshipBridge.refreshLiveBoard?.(championship.id, {
          ping: true,
          note: "Chave sorteada! Fundadores, combinem os horários.",
        });
        return updated;
      },
    );

    // Item 7 (2.2.1): transição do HÍBRIDO — encerrada a liga, o organizador avança os 8 primeiros da
    // classificação para as quartas de final (ida e volta). Espelha o botão do painel no Discord.
    app.post(
      "/api/championships/:id/advance",
      { preHandler: requireOrganizer },
      async (request, reply) => {
        const championship = await championshipService.getChampionshipById(paramId(request));
        if (!championship) return reply.code(404).send({ error: "NOT_FOUND" });
        if ((championship.format ?? "KNOCKOUT") !== "HYBRID") {
          return reply
            .code(400)
            .send({ error: "INVALID_FORMAT", message: "Só o formato híbrido avança para o mata-mata." });
        }
        const isLeagueSlot = (slot) => /^R\d+M\d+$/.test(slot);
        const leagueMatches = championship.matches.filter((m) => isLeagueSlot(m.slot));
        const knockoutMatches = championship.matches.filter((m) => !isLeagueSlot(m.slot));
        if (leagueMatches.length === 0) {
          return reply.code(409).send({ error: "NO_LEAGUE", message: "A fase de liga ainda não foi montada." });
        }
        if (knockoutMatches.length > 0) {
          return reply.code(409).send({ error: "ALREADY_ADVANCED", message: "O mata-mata já foi montado." });
        }
        if (!leagueMatches.every((m) => m.state === "COMPLETED" || m.state === "WALKOVER")) {
          return reply
            .code(409)
            .send({ error: "LEAGUE_UNFINISHED", message: "Termine todos os jogos da liga primeiro." });
        }
        const approvedIds = championship.entries
          .filter((e) => e.status === "APPROVED")
          .map((e) => e.clubId);
        const top8 = topClubIdsFromStandings(approvedIds, leagueMatches, 8);
        const updated = await championshipService.buildTwoLeggedSchedule({
          championshipId: championship.id,
          seededClubIds: top8,
          seeded: true,
        });
        await championshipBridge.refreshLiveBoard?.(championship.id, {
          ping: true,
          note: "Fase de liga encerrada! Os 8 primeiros avançaram para as quartas de final.",
        });
        return updated;
      },
    );

    app.post("/api/matches/:id/schedule", { preHandler: requireOrganizer }, async (request) => {
      const body = /** @type {any} */ (request.body ?? {});
      return championshipService.scheduleMatch({
        matchId: paramId(request),
        scheduledAt: new Date(body.scheduledAt),
        actorDiscordId: actorId(request),
      });
    });

    app.post(
      "/api/championships/:id/publish",
      { preHandler: requireOrganizer },
      async (request, reply) => {
        const championship = await championshipService.getChampionshipById(paramId(request));
        if (!championship) return reply.code(404).send({ error: "NOT_FOUND" });
        const schedules = championship.matches.map((m) => ({
          slot: m.slot,
          day: m.day,
          scheduledAtMs: m.scheduledAt ? new Date(m.scheduledAt).getTime() : null,
        }));
        const validation = validateChampionshipSchedule(
          championship.format ?? "KNOCKOUT",
          schedules,
        );
        if (!validation.ok) {
          return reply
            .code(409)
            .send({ error: "SCHEDULE_INCOMPLETE", violations: validation.violations });
        }
        const updated = await championshipService.publishBracket({
          championshipId: championship.id,
          actorDiscordId: actorId(request),
        });
        await championshipBridge.refreshLiveBoard?.(championship.id, {
          ping: true,
          note: "Chave publicada! Confira seus confrontos e horários.",
        });
        return updated;
      },
    );

    app.post("/api/matches/:id/checkin", { preHandler: requireOrganizer }, async (request) => {
      const match = await championshipService.openCheckIn({ matchId: paramId(request) });
      await championshipBridge.announceCheckIn?.(match.id);
      return match;
    });

    app.post("/api/matches/:id/room", { preHandler: requireOrganizer }, async (request) => {
      const password = generateChampionshipRoomPassword();
      const match = await championshipService.setRoom({
        matchId: paramId(request),
        roomName: CHAMPIONSHIP_ROOM_NAME,
        roomPassword: password,
        actorDiscordId: actorId(request),
      });
      await championshipBridge.postRoom?.(match.id, password);
      return { roomName: CHAMPIONSHIP_ROOM_NAME, password };
    });

    app.post("/api/matches/:id/result", { preHandler: requireOrganizer }, async (request) => {
      const body = /** @type {any} */ (request.body ?? {});
      const match = await championshipService.resolveDispute({
        matchId: paramId(request),
        winnerClubId: body.winnerClubId,
        homeScore: Number(body.homeScore),
        awayScore: Number(body.awayScore),
        decisionType: body.decisionType,
        actorDiscordId: actorId(request),
        justification: body.justification || "Registro pelo painel web",
      });
      await championshipBridge.refreshLiveBoard?.(match.championshipId, {
        ping: true,
        note: "Resultado registrado! Placar atualizado.",
      });
      return match;
    });

    app.post("/api/matches/:id/walkover", { preHandler: requireOrganizer }, async (request) => {
      const body = /** @type {any} */ (request.body ?? {});
      const match = await championshipService.applyWalkover({
        matchId: paramId(request),
        advancingClubId: body.advancingClubId ?? null,
        actorDiscordId: actorId(request),
        reason: "Aplicado pelo painel web",
      });
      await championshipBridge.refreshLiveBoard?.(match.championshipId, {
        ping: true,
        note: "W.O. aplicado — a chave avançou.",
      });
      return match;
    });

    app.post("/api/championships/:id/cancel", { preHandler: requireOrganizer }, async (request) => {
      const championship = await championshipService.cancelChampionship({
        championshipId: paramId(request),
        reason: "Cancelado pelo painel web",
        actorDiscordId: actorId(request),
      });
      await championshipBridge.refreshLiveBoard?.(paramId(request), {
        ping: false,
        note: "Campeonato cancelado.",
      });
      return championship;
    });
  }

  if (config.webDistDir && existsSync(config.webDistDir)) {
    await app.register(fastifyStatic, { root: resolve(config.webDistDir) });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith("/api/")) {
        return reply.code(404).send({ error: "NOT_FOUND" });
      }
      return reply.sendFile("index.html");
    });
  }

  app.setErrorHandler((error, request, reply) => {
    if (
      error instanceof PlayerError ||
      error instanceof ChampionshipError ||
      error instanceof MatchError
    ) {
      return reply.code(error.statusCode).send({ error: error.code, message: error.message });
    }
    if (error instanceof Error && error.name === "ZodError") {
      return reply.code(400).send({ error: "INVALID_REQUEST", message: "Parâmetros inválidos." });
    }
    request.log.error({ error }, "Erro não tratado na requisição");
    return reply.code(500).send({
      error: "INTERNAL_ERROR",
      message: translate("pt-BR", "system.unexpectedError"),
    });
  });

  return app;
}
