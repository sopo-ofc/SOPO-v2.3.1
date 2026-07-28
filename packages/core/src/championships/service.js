import {
  assertChampionshipFormat,
  assertChampionshipLanguage,
  assertChampionshipTeamSize,
  buildTwoLeggedBracketPlan,
  ChampionshipError,
  generateRoundRobinFixtures,
  seedTwoLeggedInitials,
} from "./domain.js";

/** @param {unknown} value @param {string} field @param {number} [maximumLength] */
function requiredText(value, field, maximumLength = 500) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ChampionshipError("INVALID_INPUT", `${field} é obrigatório.`);
  }
  return value.trim().slice(0, maximumLength);
}

/** @param {unknown} value @param {string} field */
function discordId(value, field) {
  const result = requiredText(value, field, 32);
  if (!/^\d{1,32}$/.test(result)) {
    throw new ChampionshipError("INVALID_INPUT", `${field} precisa ser um ID do Discord.`);
  }
  return result;
}

/** @param {unknown} value @param {string} field */
function id(value, field) {
  return requiredText(value, field, 64);
}

/** @param {unknown} value @param {string} field */
function nonNegativeInt(value, field) {
  if (!Number.isInteger(value) || /** @type {number} */ (value) < 0) {
    throw new ChampionshipError("INVALID_INPUT", `${field} precisa ser um inteiro não negativo.`);
  }
  return /** @type {number} */ (value);
}

/** @param {unknown} value */
function language(value) {
  return assertChampionshipLanguage(value);
}

/** @param {unknown} value @param {boolean} [allowWalkover] */
function decisionType(value, allowWalkover = false) {
  const allowed = allowWalkover
    ? ["REGULATION", "GOLDEN_GOAL", "PENALTIES", "WALKOVER"]
    : ["REGULATION", "GOLDEN_GOAL", "PENALTIES"];
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw new ChampionshipError("INVALID_INPUT", "Forma de decisão inválida.");
  }
  return value;
}

/** @param {unknown} value */
function scheduledAt(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new ChampionshipError("INVALID_INPUT", "Horário inválido.");
  }
  return value;
}

/** @param {unknown} value */
function lineupPlayers(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ChampionshipError("INVALID_INPUT", "A escalação precisa de jogadores.");
  }
  return value.map((raw) => {
    const player = /** @type {{ profileId?: unknown, discordUserId?: unknown, role?: unknown }} */ (
      raw
    );
    if (player.role !== "STARTER" && player.role !== "RESERVE") {
      throw new ChampionshipError("INVALID_INPUT", "Papel de escalação inválido.");
    }
    return {
      profileId: id(player.profileId, "profileId"),
      discordUserId: discordId(player.discordUserId, "discordUserId"),
      role: player.role,
    };
  });
}

/**
 * @typedef {ReturnType<typeof import("@sopo/database").createChampionshipRepository>} ChampionshipRepository
 */

/**
 * Serviço do campeonato (RF-CAM): validação fina e injeção do relógio sobre o repositório. A
 * orquestração (sorteio da chave, validação de agenda, geração de sala, montagem de escalação) fica
 * no controlador do Discord, usando os utilitários puros de `@sopo/core`.
 * @param {{ repository: ChampionshipRepository, clock?: () => Date }} dependencies
 */
export function createChampionshipService({ repository, clock = () => new Date() }) {
  return Object.freeze({
    /** @param {{ guildId: string, language: "EN" | "ES_BR" | "EU", teamSize: 5 | 6, name?: string | null, prize?: string | null, format?: "KNOCKOUT" | "ROUND_ROBIN", createdByDiscordUserId: string }} input */
    createChampionship(input) {
      return repository.createChampionship({
        guildId: discordId(input.guildId, "guildId"),
        language: language(input.language),
        teamSize: assertChampionshipTeamSize(input.teamSize),
        name:
          typeof input.name === "string" && input.name.trim()
            ? requiredText(input.name, "name", 60)
            : null,
        prize:
          typeof input.prize === "string" && input.prize.trim()
            ? requiredText(input.prize, "prize", 120)
            : null,
        // Formato do campeonato (2.0.0). Default KNOCKOUT mantém o comportamento atual; a troca para
        // ROUND_ROBIN (liga ida-e-volta) é feita pelo fluxo do organizador quando ele criar a liga.
        format: assertChampionshipFormat(input.format ?? "KNOCKOUT"),
        createdByDiscordUserId: discordId(input.createdByDiscordUserId, "createdByDiscordUserId"),
        now: clock(),
      });
    },

    /**
     * Gera e grava as rodadas de uma LIGA (ida e volta, todos contra todos) — o formato ROUND_ROBIN.
     * Reaproveita o buildBracket do repositório: na liga todos os confrontos já têm mandante e
     * visitante definidos (não há "a definir" como no mata-mata), então cada rodada vira uma partida
     * gravada direto. `clubIds` são os clubes aprovados (até 16). Domínio já testado.
     * @param {{ championshipId: string, clubIds: string[], homeAndAway?: boolean }} input
     */
    buildLeagueSchedule(input) {
      const fixtures = generateRoundRobinFixtures(input.clubIds, {
        homeAndAway: input.homeAndAway !== false,
      });
      return repository.buildBracket({
        championshipId: id(input.championshipId, "championshipId"),
        plan: fixtures.map((fixture) => ({ slot: fixture.slot, day: fixture.day })),
        seededInitials: fixtures.map((fixture) => ({
          slot: fixture.slot,
          homeClubId: fixture.homeClubId,
          awayClubId: fixture.awayClubId,
        })),
        now: clock(),
      });
    },

    /**
     * Gera e grava a chave do mata-mata de IDA E VOLTA (formato KNOCKOUT, 2.0.0): as 14 partidas
     * (7 confrontos × 2 jogos). Só os quatro confrontos da 1ª rodada são semeados com os 8 clubes
     * sorteados — com o mando INVERTIDO entre ida e volta; AF/BF/GF nascem a definir e recebem os
     * clubes pelo agregado, conforme os confrontos anteriores se resolvem.
     * `seededClubIds` são as 8 posições da chave (id do clube ou `null` para uma vaga de desistente).
     * @param {{ championshipId: string, seededClubIds: ReadonlyArray<string | null>, rng?: () => number }} input
     */
    buildTwoLeggedSchedule(input) {
      const seededInitials = seedTwoLeggedInitials(input.seededClubIds, input.rng, {
        seeded: input.seeded === true,
      });
      return repository.buildBracket({
        championshipId: id(input.championshipId, "championshipId"),
        plan: buildTwoLeggedBracketPlan().map((fixture) => ({
          slot: fixture.slot,
          day: fixture.day,
        })),
        seededInitials: seededInitials.map((seed) => ({ ...seed })),
        now: clock(),
      });
    },

    /** @param {{ championshipId: string, clubId: string, enrolledByDiscordUserId: string }} input */
    enrollClub(input) {
      return repository.enrollClub({
        championshipId: id(input.championshipId, "championshipId"),
        clubId: id(input.clubId, "clubId"),
        enrolledByDiscordUserId: discordId(
          input.enrolledByDiscordUserId,
          "enrolledByDiscordUserId",
        ),
        now: clock(),
      });
    },

    /** @param {{ entryId: string, approve: boolean, decidedByDiscordUserId: string, reason?: string | null }} input */
    decideEntry(input) {
      return repository.decideEntry({
        entryId: id(input.entryId, "entryId"),
        approve: Boolean(input.approve),
        decidedByDiscordUserId: discordId(input.decidedByDiscordUserId, "decidedByDiscordUserId"),
        reason: input.reason ? requiredText(input.reason, "reason", 400) : null,
        now: clock(),
      });
    },

    /** @param {{ championshipId: string, clubId: string, requestedByDiscordUserId: string }} input */
    withdrawEntry(input) {
      return repository.withdrawEntry({
        championshipId: id(input.championshipId, "championshipId"),
        clubId: id(input.clubId, "clubId"),
        requestedByDiscordUserId: discordId(
          input.requestedByDiscordUserId,
          "requestedByDiscordUserId",
        ),
        now: clock(),
      });
    },

    /** @param {{ championshipId: string, plan: Array<{ slot: string, day: number }>, seededInitials: Array<{ slot: string, homeClubId: string | null, awayClubId: string | null }> }} input */
    buildBracket(input) {
      return repository.buildBracket({
        championshipId: id(input.championshipId, "championshipId"),
        plan: input.plan,
        seededInitials: input.seededInitials,
        now: clock(),
      });
    },

    /** @param {{ matchId: string, scheduledAt: Date, actorDiscordId: string }} input */
    scheduleMatch(input) {
      return repository.scheduleMatch({
        matchId: id(input.matchId, "matchId"),
        scheduledAt: scheduledAt(input.scheduledAt),
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        now: clock(),
      });
    },

    /** @param {{ championshipId: string, actorDiscordId: string }} input */
    publishBracket(input) {
      return repository.publishBracket({
        championshipId: id(input.championshipId, "championshipId"),
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        now: clock(),
      });
    },

    /** @param {{ matchId: string, clubId: string, players: Array<{ profileId: string, discordUserId: string, role: "STARTER" | "RESERVE" }>, actorDiscordId: string }} input */
    registerLineup(input) {
      return repository.registerLineup({
        matchId: id(input.matchId, "matchId"),
        clubId: id(input.clubId, "clubId"),
        players: lineupPlayers(input.players),
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        now: clock(),
      });
    },

    /** @param {{ matchId: string }} input */
    openCheckIn(input) {
      return repository.openCheckIn({ matchId: id(input.matchId, "matchId"), now: clock() });
    },

    /** @param {{ matchId: string, discordUserId: string }} input */
    confirmPresence(input) {
      return repository.confirmPresence({
        matchId: id(input.matchId, "matchId"),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        now: clock(),
      });
    },

    /** @param {{ matchId: string, roomName: string, roomPassword: string, actorDiscordId: string }} input */
    setRoom(input) {
      return repository.setRoom({
        matchId: id(input.matchId, "matchId"),
        roomName: requiredText(input.roomName, "roomName", 100),
        roomPassword: requiredText(input.roomPassword, "roomPassword", 8),
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        now: clock(),
      });
    },

    /** @param {{ matchId: string, reportingClubId: string, winnerClubId: string, homeScore: number, awayScore: number, decisionType: string, submittedByDiscordUserId: string }} input */
    submitResult(input) {
      return repository.submitResult({
        matchId: id(input.matchId, "matchId"),
        reportingClubId: id(input.reportingClubId, "reportingClubId"),
        winnerClubId: id(input.winnerClubId, "winnerClubId"),
        homeScore: nonNegativeInt(input.homeScore, "homeScore"),
        awayScore: nonNegativeInt(input.awayScore, "awayScore"),
        decisionType: decisionType(input.decisionType),
        submittedByDiscordUserId: discordId(
          input.submittedByDiscordUserId,
          "submittedByDiscordUserId",
        ),
        now: clock(),
      });
    },

    /** @param {{ matchId: string, winnerClubId: string, homeScore: number, awayScore: number, decisionType: string, actorDiscordId: string, justification: string }} input */
    resolveDispute(input) {
      return repository.resolveDispute({
        matchId: id(input.matchId, "matchId"),
        winnerClubId: id(input.winnerClubId, "winnerClubId"),
        homeScore: nonNegativeInt(input.homeScore, "homeScore"),
        awayScore: nonNegativeInt(input.awayScore, "awayScore"),
        decisionType: decisionType(input.decisionType),
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        justification: requiredText(input.justification, "justification", 500),
        now: clock(),
      });
    },

    /** @param {{ matchId: string, advancingClubId: string | null, actorDiscordId: string, reason: string }} input */
    applyWalkover(input) {
      return repository.applyWalkover({
        matchId: id(input.matchId, "matchId"),
        advancingClubId: input.advancingClubId
          ? id(input.advancingClubId, "advancingClubId")
          : null,
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        reason: requiredText(input.reason, "reason", 200),
        now: clock(),
      });
    },

    /** @param {{ matchId: string, winnerClubId: string, homeScore: number, awayScore: number, decisionType: string, actorDiscordId: string, justification: string, correctionId: string }} input */
    adminCorrectResult(input) {
      return repository.adminCorrectResult({
        matchId: id(input.matchId, "matchId"),
        winnerClubId: id(input.winnerClubId, "winnerClubId"),
        homeScore: nonNegativeInt(input.homeScore, "homeScore"),
        awayScore: nonNegativeInt(input.awayScore, "awayScore"),
        decisionType: decisionType(input.decisionType),
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        justification: requiredText(input.justification, "justification", 500),
        correctionId: id(input.correctionId, "correctionId"),
        now: clock(),
      });
    },

    /** @param {{ championshipId: string, reason: string, actorDiscordId: string }} input */
    cancelChampionship(input) {
      return repository.cancelChampionship({
        championshipId: id(input.championshipId, "championshipId"),
        reason: requiredText(input.reason, "reason", 200),
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        now: clock(),
      });
    },

    recoverActiveMatches() {
      return repository.recoverActiveMatches({ now: clock() });
    },

    /** @param {{ championshipId: string, foundersChannelId: string | null }} input */
    setFoundersChannel(input) {
      return repository.setFoundersChannel({
        championshipId: id(input.championshipId, "championshipId"),
        foundersChannelId: input.foundersChannelId
          ? discordId(input.foundersChannelId, "foundersChannelId")
          : null,
        now: clock(),
      });
    },

    /** @param {string} championshipId */
    getChampionshipById(championshipId) {
      return repository.getChampionshipById(id(championshipId, "championshipId"));
    },

    /** @param {string} matchId */
    getMatchById(matchId) {
      return repository.getMatchById(id(matchId, "matchId"));
    },

    /** @param {{ guildId: string, language: "EN" | "ES_BR" | "EU" }} input */
    getActiveChampionship(input) {
      return repository.getActiveChampionship({
        guildId: discordId(input.guildId, "guildId"),
        language: language(input.language),
      });
    },

    /** @param {{ guildId: string }} input */
    listActiveChampionships(input) {
      return repository.listActiveChampionships({ guildId: discordId(input.guildId, "guildId") });
    },

    /** @param {{ guildId: string, limit?: number }} input */
    listRecentChampionships(input) {
      return repository.listRecentChampionships({
        guildId: discordId(input.guildId, "guildId"),
        limit: input.limit,
      });
    },

    /** @param {string[]} clubIds */
    getClubsByIds(clubIds) {
      return repository.getClubsByIds(clubIds);
    },

    /** @param {string} clubId @param {{ limit?: number }} [options] */
    listTerminalMatchesForClub(clubId, options = {}) {
      return repository.listTerminalMatchesForClub(id(clubId, "clubId"), {
        limit: options.limit,
      });
    },
  });
}
