import { getPlayerRank } from "./rank.js";

export const INITIAL_PLAYER_MMR = 500;
export const INACTIVITY_DAYS = 30;
export const RANKING_PAGE_SIZE = 10;

/**
 * @typedef {"GOALKEEPER" | "DEFENDER" | "MIDFIELDER" | "FORWARD"} PlayerPositionId
 * @typedef {{ id: PlayerPositionId, namePt: string, nameEs: string, nameEn: string, nameRu: string, nameDe: string, nameIt: string, nameFr: string, nameJa: string }} PlayerPosition
 * @typedef {{
 *   id: string,
 *   discordUserId: string | null,
 *   displayName: string | null,
 *   status: "ACTIVE" | "ANONYMIZED",
 *   position: PlayerPositionId,
 *   mmr: number,
 *   wins: number,
 *   losses: number,
 *   rankingVisible: boolean,
 *   lastCompletedMatchAt: Date | string | null,
 *   createdAt: Date | string,
 * }} RankablePlayer
 */

/** @type {readonly PlayerPosition[]} */
export const PLAYER_POSITIONS = Object.freeze([
  Object.freeze({
    id: "GOALKEEPER",
    namePt: "Goleiro",
    nameEs: "Portero",
    nameEn: "Goalkeeper",
    nameRu: "Вратарь",
    nameDe: "Torwart",
    nameIt: "Portiere",
    nameFr: "Gardien de but",
    nameJa: "ゴールキーパー",
  }),
  Object.freeze({
    id: "DEFENDER",
    namePt: "Defensor",
    nameEs: "Defensor",
    nameEn: "Defender",
    nameRu: "Защитник",
    nameDe: "Verteidiger",
    nameIt: "Difensore",
    nameFr: "Défenseur",
    nameJa: "ディフェンダー",
  }),
  Object.freeze({
    id: "MIDFIELDER",
    namePt: "Meio-campista",
    nameEs: "Centrocampista",
    nameEn: "Midfielder",
    nameRu: "Полузащитник",
    nameDe: "Mittelfeldspieler",
    nameIt: "Centrocampista",
    nameFr: "Milieu de terrain",
    nameJa: "ミッドフィールダー",
  }),
  Object.freeze({
    id: "FORWARD",
    namePt: "Atacante",
    nameEs: "Delantero",
    nameEn: "Forward",
    nameRu: "Нападающий",
    nameDe: "Stürmer",
    nameIt: "Attaccante",
    nameFr: "Attaquant",
    nameJa: "フォワード",
  }),
]);

export class PlayerError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [statusCode]
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = "PlayerError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * @param {string} positionId
 * @returns {PlayerPosition}
 */
export function getPlayerPosition(positionId) {
  const position = PLAYER_POSITIONS.find((candidate) => candidate.id === positionId);
  if (!position) {
    throw new PlayerError("INVALID_PLAYER_POSITION", "A posição escolhida não é válida.");
  }
  return position;
}

/**
 * @param {number} wins
 * @param {number} losses
 */
export function calculateWinRate(wins, losses) {
  if (![wins, losses].every((value) => Number.isInteger(value) && value >= 0)) {
    throw new RangeError("Vitórias e derrotas precisam ser números inteiros não negativos.");
  }

  const matches = wins + losses;
  return matches === 0 ? 0 : Math.round((wins / matches) * 10_000) / 100;
}

/**
 * Aplica o piso absoluto de zero ao MMR, preservando o valor solicitado para auditoria.
 * @param {number} currentMmr
 * @param {number} requestedAmount
 */
export function calculateAppliedMmrChange(currentMmr, requestedAmount) {
  if (!Number.isInteger(currentMmr) || currentMmr < 0 || !Number.isInteger(requestedAmount)) {
    throw new RangeError("O MMR e sua alteração precisam ser números inteiros válidos.");
  }

  const balanceAfter = Math.max(0, currentMmr + requestedAmount);
  return Object.freeze({
    requestedAmount,
    appliedAmount: balanceAfter - currentMmr,
    balanceBefore: currentMmr,
    balanceAfter,
  });
}

/** @param {Date} now */
export function getInactivityCutoff(now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setUTCDate(cutoff.getUTCDate() - INACTIVITY_DAYS);
  return cutoff;
}

/**
 * A atividade inicial parte da criação do perfil e, depois, da última partida concluída.
 * @param {Pick<RankablePlayer, "createdAt" | "lastCompletedMatchAt">} player
 * @param {Date} [now]
 */
export function isPlayerInactive(player, now = new Date()) {
  const lastActivity = new Date(player.lastCompletedMatchAt ?? player.createdAt);
  return lastActivity.getTime() <= getInactivityCutoff(now).getTime();
}

/**
 * MMR ↓, vitórias ↓, aproveitamento ↓, derrotas ↑, cadastro ↑.
 * @param {RankablePlayer} first
 * @param {RankablePlayer} second
 */
export function compareRankedPlayers(first, second) {
  const numericComparisons = [
    second.mmr - first.mmr,
    second.wins - first.wins,
    calculateWinRate(second.wins, second.losses) - calculateWinRate(first.wins, first.losses),
    first.losses - second.losses,
    new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime(),
  ];

  return (
    numericComparisons.find((comparison) => comparison !== 0) ?? first.id.localeCompare(second.id)
  );
}

/**
 * @param {RankablePlayer} player
 * @param {number} rankingPosition
 */
function toRankingItem(player, rankingPosition) {
  if (!player.discordUserId || !player.displayName) {
    throw new PlayerError(
      "INVALID_ACTIVE_PROFILE",
      "Um perfil público precisa manter a identidade ativa.",
      500,
    );
  }

  return Object.freeze({
    id: player.id,
    rankingPosition,
    discordUserId: player.discordUserId,
    displayName: player.displayName,
    discordAvatarUrl: player.discordAvatarUrl ?? null,
    position: getPlayerPosition(player.position),
    mmr: player.mmr,
    rank: getPlayerRank(player.mmr),
    wins: player.wins,
    losses: player.losses,
    winRate: calculateWinRate(player.wins, player.losses),
  });
}

/**
 * @param {RankablePlayer[]} players
 * @param {{ page?: number, pageSize?: number, now?: Date }} [options]
 */
export function createRankingPage(players, options = {}) {
  const pageSize = options.pageSize ?? RANKING_PAGE_SIZE;
  const requestedPage = options.page ?? 1;
  const now = options.now ?? new Date();

  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > RANKING_PAGE_SIZE) {
    throw new RangeError(`A página deve conter entre 1 e ${RANKING_PAGE_SIZE} jogadores.`);
  }
  if (!Number.isInteger(requestedPage) || requestedPage < 1) {
    throw new RangeError("O número da página precisa ser um inteiro positivo.");
  }

  const ranked = players
    .filter(
      (player) =>
        player.status === "ACTIVE" && player.rankingVisible && !isPlayerInactive(player, now),
    )
    .toSorted(compareRankedPlayers);
  const totalItems = ranked.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  return Object.freeze({
    page,
    pageSize,
    totalItems,
    totalPages,
    generatedAt: now.toISOString(),
    items: ranked
      .slice(offset, offset + pageSize)
      .map((player, index) => toRankingItem(player, offset + index + 1)),
  });
}
