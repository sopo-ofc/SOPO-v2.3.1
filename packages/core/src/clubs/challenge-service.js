import { ClubError } from "./domain.js";

const VALID_LEAGUES = new Set(["LEAGUE_A", "LEAGUE_B", "LEAGUE_C", "LEAGUE_D", "WAITING_LEAGUE_D"]);

/** @param {unknown} value @param {string} field */
function requiredId(value, field) {
  if (typeof value !== "string" || !/^\d{5,32}$/.test(value)) {
    throw new ClubError("INVALID_ID", `${field} inválido.`);
  }
  return value;
}

/** @param {unknown} value @param {string} field */
function requiredClubId(value, field) {
  if (typeof value !== "string" || value.length === 0 || value.length > 64) {
    throw new ClubError("INVALID_CLUB", `${field} inválido.`);
  }
  return value;
}

/** @param {unknown} value */
function validScore(value) {
  const number = typeof value === "number" ? value : Number.parseInt(String(value), 10);
  if (!Number.isInteger(number) || number < 0 || number > 99) {
    throw new ClubError("INVALID_SCORE", "O placar precisa ser um número de 0 a 99.");
  }
  return number;
}

/** @param {unknown} value */
function optionalNote(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new ClubError("INVALID_NOTE", "Observação inválida.");
  return value.trim().slice(0, 300);
}

/**
 * Serviço dos desafios amistosos entre clubes (RF-DES, 2.0.0). Validações finas + injeção de relógio
 * sobre o repositório. AMISTOSO: não mexe em pontos de liga nem MMR — só registra o histórico.
 * @param {{ repository: any, clock?: () => Date }} deps
 */
export function createChallengeService({ repository, clock = () => new Date() }) {
  return Object.freeze({
    /**
     * @param {{ guildId: string, challengerClubId: string, opponentClubId?: string | null, targetLeague?: string | null, note?: string | null, createdByDiscordUserId: string, channelId?: string | null, expiresAt?: Date | null }} input
     */
    createChallenge(input) {
      const opponentClubId = input.opponentClubId
        ? requiredClubId(input.opponentClubId, "opponentClubId")
        : null;
      const targetLeague = input.targetLeague ?? null;
      if (!opponentClubId && !targetLeague) {
        throw new ClubError("CHALLENGE_NO_TARGET", "Escolha um clube ou uma liga para desafiar.");
      }
      if (targetLeague && !VALID_LEAGUES.has(targetLeague)) {
        throw new ClubError("INVALID_LEAGUE", "Liga inválida.");
      }
      return repository.createChallenge({
        guildId: requiredId(input.guildId, "guildId"),
        challengerClubId: requiredClubId(input.challengerClubId, "challengerClubId"),
        opponentClubId,
        targetLeague: opponentClubId ? null : targetLeague,
        note: optionalNote(input.note),
        scheduledAt: input.scheduledAt instanceof Date ? input.scheduledAt : null,
        createdByDiscordUserId: requiredId(input.createdByDiscordUserId, "createdByDiscordUserId"),
        channelId: input.channelId ? requiredId(input.channelId, "channelId") : null,
        expiresAt: input.expiresAt ?? null,
        now: clock(),
      });
    },

    /** @param {{ id: string, messageId: string }} input */
    setMessageId(input) {
      return repository.setMessageId({
        id: requiredClubId(input.id, "id"),
        messageId: requiredId(input.messageId, "messageId"),
      });
    },

    /** @param {string} id */
    getChallenge(id) {
      return repository.findById(requiredClubId(id, "id"));
    },

    /** @param {string} messageId */
    getChallengeByMessageId(messageId) {
      return repository.findByMessageId(requiredId(messageId, "messageId"));
    },

    /** @param {{ id: string, acceptingClubId: string, acceptedByDiscordUserId: string }} input */
    acceptChallenge(input) {
      return repository.acceptChallenge({
        id: requiredClubId(input.id, "id"),
        acceptingClubId: requiredClubId(input.acceptingClubId, "acceptingClubId"),
        acceptedByDiscordUserId: requiredId(input.acceptedByDiscordUserId, "acceptedByDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ id: string }} input */
    declineChallenge(input) {
      return repository.declineChallenge({ id: requiredClubId(input.id, "id"), now: clock() });
    },

    /** @param {{ id: string }} input */
    cancelChallenge(input) {
      return repository.cancelChallenge({ id: requiredClubId(input.id, "id"), now: clock() });
    },

    /** @param {{ id: string, reportedByDiscordUserId: string, reportedByClubId: string, challengerScore: number, opponentScore: number }} input */
    reportResult(input) {
      return repository.reportResult({
        id: requiredClubId(input.id, "id"),
        reportedByDiscordUserId: requiredId(input.reportedByDiscordUserId, "reportedByDiscordUserId"),
        reportedByClubId: requiredClubId(input.reportedByClubId, "reportedByClubId"),
        challengerScore: validScore(input.challengerScore),
        opponentScore: validScore(input.opponentScore),
        now: clock(),
      });
    },

    /** @param {{ id: string, side: "challenger" | "opponent", discordUserIds: string[] }} input */
    setLineup(input) {
      return repository.setLineup({
        id: requiredClubId(input.id, "id"),
        side: input.side === "opponent" ? "opponent" : "challenger",
        discordUserIds: Array.isArray(input.discordUserIds)
          ? input.discordUserIds.filter((v) => typeof v === "string")
          : [],
        now: clock(),
      });
    },

    /** @param {{ id: string }} input */
    confirmResult(input) {
      return repository.confirmResult({ id: requiredClubId(input.id, "id"), now: clock() });
    },

    /** @param {{ id: string }} input */
    contestResult(input) {
      return repository.contestResult({ id: requiredClubId(input.id, "id"), now: clock() });
    },

    /** @param {string} clubId @param {{ limit?: number }} [options] */
    listHistoryForClub(clubId, options = {}) {
      return repository.listTerminalForClub(requiredClubId(clubId, "clubId"), options);
    },

    /** @param {string} guildId */
    listActiveForGuild(guildId) {
      return repository.listActiveForGuild(requiredId(guildId, "guildId"));
    },

    /** @param {string[]} clubIds */
    resolveClubs(clubIds) {
      return repository.getClubsByIds(Array.isArray(clubIds) ? clubIds : []);
    },

    expireOpenChallenges() {
      return repository.expireOpenChallenges({ now: clock() });
    },
  });
}
