import {
  assertMatchDurationMinutes,
  assertMatchMode,
  assertMatchTeamSize,
  DEFAULT_MATCH_DURATION_MINUTES,
  MatchError,
} from "./domain.js";

/** @param {unknown} value @param {string} field @param {number} [maximumLength] */
function requiredText(value, field, maximumLength = 500) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new MatchError("INVALID_INPUT", `${field} é obrigatório.`);
  }
  return value.trim().slice(0, maximumLength);
}

/** @param {unknown} value @param {string} field */
function discordId(value, field) {
  const result = requiredText(value, field, 32);
  if (!/^\d{1,32}$/.test(result)) {
    throw new MatchError("INVALID_INPUT", `${field} precisa ser um ID do Discord.`);
  }
  return result;
}

/** @param {unknown} value @param {string} field */
function id(value, field) {
  return requiredText(value, field, 64);
}

/** @param {unknown} value */
function team(value) {
  if (value !== "TEAM_A" && value !== "TEAM_B") {
    throw new MatchError("INVALID_INPUT", "Time inválido.");
  }
  return value;
}

/** @param {unknown} value */
function positiveInt(value) {
  if (!Number.isInteger(value) || /** @type {number} */ (value) <= 0) {
    throw new MatchError("INVALID_INPUT", "Valor inteiro positivo inválido.");
  }
  return /** @type {number} */ (value);
}

/** @param {unknown} value */
function optionalPenalty(value) {
  if (value == null) return null;
  const penalty = /** @type {{ stage?: unknown, amount?: unknown }} */ (value);
  if (
    penalty.stage !== "CHECK_IN" &&
    penalty.stage !== "READY" &&
    penalty.stage !== "ALL"
  ) {
    throw new MatchError("INVALID_INPUT", "Estágio de penalidade inválido.");
  }
  return { stage: penalty.stage, amount: positiveInt(penalty.amount) };
}

/**
 * @typedef {ReturnType<typeof import("@sopo/database").createMatchRepository>} MatchRepository
 */

/**
 * Serviço de partidas comuns (RF-PAR): validação fina e injeção do relógio sobre o repositório.
 * A orquestração (formação de times, apuração de votos, sorteio de MMR) fica no controlador do
 * Discord, usando os utilitários puros de `@sopo/core`.
 * @param {{ repository: MatchRepository, clock?: () => Date }} dependencies
 */
export function createMatchService({ repository, clock = () => new Date() }) {
  return Object.freeze({
    /** @param {{ guildId: string, forumThreadId: string, teamSize: 4 | 5 | 6 | 7 | 11, mode: "MIX" | "NORMAL", creatorDiscordUserId: string, durationMinutes?: 5 | 10 | 15 | 30 }} input */
    createQueue(input) {
      return repository.createQueue({
        guildId: discordId(input.guildId, "guildId"),
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        teamSize: assertMatchTeamSize(input.teamSize),
        mode: assertMatchMode(input.mode),
        durationMinutes: assertMatchDurationMinutes(
          input.durationMinutes ?? DEFAULT_MATCH_DURATION_MINUTES,
        ),
        creatorDiscordUserId: discordId(input.creatorDiscordUserId, "creatorDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ forumThreadId: string, discordUserId: string }} input */
    joinQueue(input) {
      return repository.joinQueue({
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        now: clock(),
      });
    },

    /** @param {{ forumThreadId: string, discordUserId: string }} input */
    leaveQueue(input) {
      return repository.leaveQueue({
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        now: clock(),
      });
    },

    /** @param {{ forumThreadId: string, discordUserId: string, isGoalkeeper: boolean }} input */
    setGoalkeeper(input) {
      return repository.setGoalkeeper({
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        isGoalkeeper: Boolean(input.isGoalkeeper),
        now: clock(),
      });
    },

    /** @param {{ queueId: string }} input */
    beginCheckIn(input) {
      return repository.beginCheckIn({ queueId: id(input.queueId, "queueId"), now: clock() });
    },

    /** @param {{ forumThreadId: string, discordUserId: string }} input */
    confirmCheckIn(input) {
      return repository.confirmCheckIn({
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        now: clock(),
      });
    },

    /** @param {{ queueId: string, assignments?: Array<{ profileId: string, team: "TEAM_A" | "TEAM_B" }> }} input */
    beginTeamFormation(input) {
      return repository.beginTeamFormation({
        queueId: id(input.queueId, "queueId"),
        assignments: input.assignments?.map((assignment) => ({
          profileId: id(assignment.profileId, "profileId"),
          team: team(assignment.team),
        })),
        now: clock(),
      });
    },

    /** @param {{ forumThreadId: string, discordUserId: string, team: "TEAM_A" | "TEAM_B" | null }} input */
    pickTeam(input) {
      return repository.pickTeam({
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        team: input.team === null ? null : team(input.team),
        now: clock(),
      });
    },

    /** @param {{ queueId: string, roomName: string, password: string, teamAChannelId: string | null, teamBChannelId: string | null }} input */
    setRoomReady(input) {
      return repository.setRoomReady({
        queueId: id(input.queueId, "queueId"),
        roomName: requiredText(input.roomName, "roomName", 100),
        password: requiredText(input.password, "password", 8),
        teamAChannelId: input.teamAChannelId ? discordId(input.teamAChannelId, "teamAChannelId") : null,
        teamBChannelId: input.teamBChannelId ? discordId(input.teamBChannelId, "teamBChannelId") : null,
        now: clock(),
      });
    },

    /** @param {{ forumThreadId: string, discordUserId: string }} input */
    confirmReady(input) {
      return repository.confirmReady({
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        now: clock(),
      });
    },

    /** @param {{ queueId: string }} input */
    startMatch(input) {
      return repository.startMatch({ queueId: id(input.queueId, "queueId"), now: clock() });
    },

    /** @param {{ queueId: string }} input */
    openVoting(input) {
      return repository.openVoting({ queueId: id(input.queueId, "queueId"), now: clock() });
    },

    /** @param {{ forumThreadId: string, discordUserId: string, votedTeam: "TEAM_A" | "TEAM_B" }} input */
    castVote(input) {
      return repository.castVote({
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        votedTeam: team(input.votedTeam),
        now: clock(),
      });
    },

    /** @param {{ queueId: string, winningTeam: "TEAM_A" | "TEAM_B", roll: number }} input */
    applyResult(input) {
      return repository.applyResult({
        queueId: id(input.queueId, "queueId"),
        winningTeam: team(input.winningTeam),
        roll: positiveInt(input.roll),
        now: clock(),
      });
    },

    /** @param {{ queueId: string }} input */
    applyNoMajority(input) {
      return repository.applyNoMajority({ queueId: id(input.queueId, "queueId"), now: clock() });
    },

    /** @param {{ queueId: string, reason: string, penalty?: unknown }} input */
    cancelQueueById(input) {
      return repository.cancelQueueById({
        queueId: id(input.queueId, "queueId"),
        reason: requiredText(input.reason, "reason", 64),
        penalty: optionalPenalty(input.penalty),
        now: clock(),
      });
    },

    /** @param {{ queueId: string, penalty?: unknown }} input */
    reopenQueueDroppingNoShows(input) {
      return repository.reopenQueueDroppingNoShows({
        queueId: id(input.queueId, "queueId"),
        penalty: optionalPenalty(input.penalty),
        now: clock(),
      });
    },

    /** @param {{ forumThreadId: string, reason: string, penalty?: unknown }} input */
    cancelQueueByThread(input) {
      return repository.cancelQueueByThread({
        forumThreadId: discordId(input.forumThreadId, "forumThreadId"),
        reason: requiredText(input.reason, "reason", 64),
        penalty: optionalPenalty(input.penalty),
        now: clock(),
      });
    },

    cancelAllActiveQueues() {
      return repository.cancelAllActiveQueues({ now: clock() });
    },

    /** @param {{ queueId: string, winningTeam: "TEAM_A" | "TEAM_B", roll: number, actorDiscordId: string, justification: string, correctionId: string }} input */
    adminCorrectResult(input) {
      return repository.adminCorrectResult({
        queueId: id(input.queueId, "queueId"),
        winningTeam: team(input.winningTeam),
        roll: positiveInt(input.roll),
        actorDiscordId: discordId(input.actorDiscordId, "actorDiscordId"),
        justification: requiredText(input.justification, "justification", 500),
        correctionId: id(input.correctionId, "correctionId"),
        now: clock(),
      });
    },

    /** @param {string} forumThreadId */
    findQueueByThreadId(forumThreadId) {
      return repository.findQueueByThreadId(discordId(forumThreadId, "forumThreadId"));
    },

    /** @param {string} queueId */
    findQueueById(queueId) {
      return repository.findQueueById(id(queueId, "queueId"));
    },

    /** Filas/partidas não terminais (app web). */
    listOpenQueues() {
      return repository.listOpenQueues();
    },
  });
}
