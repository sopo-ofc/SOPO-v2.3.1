import { ClubError } from "./domain.js";

/** @param {unknown} value @param {string} field @param {number} [maximumLength] */
function requiredText(value, field, maximumLength = 120) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ClubError("INVALID_INPUT", `${field} é obrigatório.`);
  }
  return value.trim().slice(0, maximumLength);
}

/** @param {unknown} value @param {string} field */
function discordId(value, field) {
  const result = requiredText(value, field, 32);
  if (!/^\d{1,32}$/.test(result)) {
    throw new ClubError("INVALID_INPUT", `${field} precisa ser um ID do Discord.`);
  }
  return result;
}

/**
 * @typedef {{
 *   runWeeklyReorganization(input: Record<string, unknown>): Promise<any>,
 *   runPointsReset(input: Record<string, unknown>): Promise<any>,
 *   getLastReorganization(guildId: string): Promise<any>,
 *   getLastPointsReset(guildId: string): Promise<any>,
 *   listMonthlyClosingsForClub(clubId: string): Promise<any>,
 *   getRankingPanel(guildId: string): Promise<any>,
 *   saveRankingPanel(input: Record<string, unknown>): Promise<any>,
 *   listActiveClubsForRanking(guildId: string): Promise<any>,
 * }} LeagueRepository
 */

/**
 * @param {{ repository: LeagueRepository, clock?: () => Date }} dependencies
 */
export function createLeagueService({ repository, clock = () => new Date() }) {
  return Object.freeze({
    /** Reorganização semanal das ligas (1.13.0). @param {{ guildId: string }} input */
    runWeeklyReorganization(input) {
      return repository.runWeeklyReorganization({
        guildId: discordId(input.guildId, "guildId"),
        now: clock(),
      });
    },

    /** Reset de pontos bimestral (1.13.0). @param {{ guildId: string }} input */
    runPointsReset(input) {
      return repository.runPointsReset({
        guildId: discordId(input.guildId, "guildId"),
        now: clock(),
      });
    },

    /** @param {string} guildId */
    getLastReorganization(guildId) {
      return repository.getLastReorganization(discordId(guildId, "guildId"));
    },

    /** @param {string} guildId */
    getLastPointsReset(guildId) {
      return repository.getLastPointsReset(discordId(guildId, "guildId"));
    },

    /** @param {string} clubId */
    listMonthlyClosingsForClub(clubId) {
      return repository.listMonthlyClosingsForClub(requiredText(clubId, "clubId", 64));
    },

    /** @param {string} guildId */
    getRankingPanel(guildId) {
      return repository.getRankingPanel(discordId(guildId, "guildId"));
    },

    /** @param {{ guildId: string, channelId: string, messageId: string, recovered: boolean }} input */
    saveRankingPanel(input) {
      return repository.saveRankingPanel({
        guildId: discordId(input.guildId, "guildId"),
        channelId: discordId(input.channelId, "channelId"),
        messageId: discordId(input.messageId, "messageId"),
        recovered: Boolean(input.recovered),
        now: clock(),
      });
    },

    /** @param {string} guildId */
    listActiveClubsForRanking(guildId) {
      return repository.listActiveClubsForRanking(discordId(guildId, "guildId"));
    },
  });
}
