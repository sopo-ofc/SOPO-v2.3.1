import {
  createRankingPage,
  getInactivityCutoff,
  getPlayerPosition,
  INITIAL_PLAYER_MMR,
  PlayerError,
  RANKING_PAGE_SIZE,
} from "./domain.js";
import { getPlayerRank } from "./rank.js";

/**
 * @typedef {import("./domain.js").RankablePlayer} RankablePlayer
 * @typedef {{
 *   createProfile(input: Record<string, unknown>): Promise<RankablePlayer>,
 *   changePosition(input: Record<string, unknown>): Promise<RankablePlayer>,
 *   findActiveByDiscordUserId(discordUserId: string): Promise<RankablePlayer | null>,
 *   listVisiblePlayers(): Promise<RankablePlayer[]>,
 *   refreshInactivity(input: { cutoff: Date, now: Date }): Promise<unknown>,
 *   anonymizeByDiscordUserId(input: Record<string, unknown>): Promise<boolean>,
 *   applyMmrChange(input: Record<string, unknown>): Promise<RankablePlayer>,
 * }} PlayerRepository
 */

/**
 * @param {unknown} value
 * @param {string} field
 * @param {number} [maximumLength]
 */
function requiredText(value, field, maximumLength = 100) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new PlayerError("INVALID_INPUT", `${field} é obrigatório.`);
  }
  return value.trim().slice(0, maximumLength);
}

/**
 * Normaliza a URL do avatar do Discord (item 3a). Aceita apenas https e limita o tamanho; qualquer
 * outra coisa (ou vazio) vira null. O avatar vem do próprio Discord (interaction.user), então é uma
 * URL confiável — a validação é só defensiva.
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizeAvatarUrl(value) {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (url.length === 0 || url.length > 512 || !/^https:\/\/\S+$/i.test(url)) return null;
  return url;
}

/**
 * Monta a visão Steam de um perfil a partir da linha crua (colunas de exibição + cache JSON
 * `steamData`). Sem vínculo → `{ linked: false }`. Puro: não faz rede, só lê o que já foi cacheado.
 * @param {any} profile
 */
function buildSteamView(profile) {
  if (!profile?.steamId) return { linked: false };
  const data = profile.steamData && typeof profile.steamData === "object" ? profile.steamData : {};
  const achievements =
    data.achievements && typeof data.achievements === "object"
      ? {
          unlocked: Number(data.achievements.unlocked ?? 0),
          total: Number(data.achievements.total ?? 0),
        }
      : null;
  return {
    linked: true,
    personaName: profile.steamPersonaName ?? null,
    avatarUrl: profile.steamAvatarUrl ?? null,
    profileUrl: profile.steamProfileUrl ?? null,
    linkedAt: profile.steamLinkedAt ? new Date(profile.steamLinkedAt).toISOString() : null,
    playingThisGame: Boolean(data.playingThisGame),
    playingName: typeof data.playingName === "string" ? data.playingName : null,
    achievements,
    stats: Array.isArray(data.stats)
      ? data.stats
          .filter((/** @type {any} */ stat) => stat && typeof stat.name === "string")
          .slice(0, 12)
          .map((/** @type {any} */ stat) => ({ name: String(stat.name), value: Number(stat.value ?? 0) }))
      : [],
    ownsGame: Boolean(data.ownsGame),
    playtimeMinutes:
      typeof data.playtimeForeverMinutes === "number" ? data.playtimeForeverMinutes : null,
  };
}

/**
 * @param {{ repository: PlayerRepository, clock?: () => Date }} dependencies
 */
export function createPlayerService({ repository, clock = () => new Date() }) {
  async function refreshRankingVisibility() {
    const now = clock();
    await repository.refreshInactivity({ cutoff: getInactivityCutoff(now), now });
    return now;
  }

  return Object.freeze({
    /** @param {{ discordUserId: string, displayName: string, position: string, idempotencyKey: string }} input */
    async createProfile(input) {
      const discordUserId = requiredText(input.discordUserId, "discordUserId", 32);
      const displayName = requiredText(input.displayName, "displayName", 100);
      const idempotencyKey = requiredText(input.idempotencyKey, "idempotencyKey", 120);
      const position = getPlayerPosition(input.position).id;

      return repository.createProfile({
        discordUserId,
        displayName,
        discordAvatarUrl: normalizeAvatarUrl(input.discordAvatarUrl),
        position,
        initialMmr: INITIAL_PLAYER_MMR,
        idempotencyKey,
        now: clock(),
      });
    },

    /**
     * Avatar do Discord do jogador (item 3a, v2.2.1): guarda a foto usada no placar. Chamado de forma
     * oportunista quando o bot vê o usuário. Silencioso se o perfil ainda não existe.
     * @param {{ discordUserId: string, discordAvatarUrl?: string | null }} input
     */
    async setDiscordAvatar(input) {
      const discordUserId = requiredText(input.discordUserId, "discordUserId", 32);
      return repository.setDiscordAvatar({
        discordUserId,
        discordAvatarUrl: normalizeAvatarUrl(input.discordAvatarUrl),
        now: clock(),
      });
    },

    /** Lista crua dos perfis ativos e visíveis (id, discordUserId, discordAvatarUrl…). Usado pelo
     * backfill de avatares do bot para completar quem ainda está sem foto. */
    async listVisiblePlayers() {
      return repository.listVisiblePlayers();
    },

    /** @param {{ discordUserId: string, position: string, idempotencyKey: string }} input */
    async changePosition(input) {
      return repository.changePosition({
        discordUserId: requiredText(input.discordUserId, "discordUserId", 32),
        position: getPlayerPosition(input.position).id,
        idempotencyKey: requiredText(input.idempotencyKey, "idempotencyKey", 120),
        now: clock(),
      });
    },

    /** @param {{ page?: number, pageSize?: number }} [input] */
    async listRanking(input = {}) {
      const now = await refreshRankingVisibility();
      const players = await repository.listVisiblePlayers();
      return createRankingPage(players, {
        page: input.page ?? 1,
        pageSize: input.pageSize ?? RANKING_PAGE_SIZE,
        now,
      });
    },

    /** @param {string} discordUserId */
    async getProfile(discordUserId) {
      const normalizedId = requiredText(discordUserId, "discordUserId", 32);
      await refreshRankingVisibility();
      const profile = await repository.findActiveByDiscordUserId(normalizedId);
      if (!profile) {
        throw new PlayerError("PLAYER_NOT_FOUND", "Perfil de jogador não encontrado.", 404);
      }

      const visiblePlayers = await repository.listVisiblePlayers();
      const ranking = createRankingPage(visiblePlayers, {
        page: 1,
        pageSize: RANKING_PAGE_SIZE,
        now: clock(),
      });
      let rankingPosition = ranking.items.find(
        (candidate) => candidate.discordUserId === normalizedId,
      )?.rankingPosition;

      if (rankingPosition === undefined && ranking.totalItems > RANKING_PAGE_SIZE) {
        for (let page = 2; page <= ranking.totalPages; page += 1) {
          const result = createRankingPage(visiblePlayers, {
            page,
            pageSize: RANKING_PAGE_SIZE,
            now: clock(),
          });
          rankingPosition = result.items.find(
            (candidate) => candidate.discordUserId === normalizedId,
          )?.rankingPosition;
          if (rankingPosition !== undefined) break;
        }
      }

      return Object.freeze({
        id: profile.id,
        discordUserId: profile.discordUserId,
        displayName: profile.displayName,
        discordAvatarUrl: profile.discordAvatarUrl ?? null,
        position: getPlayerPosition(profile.position),
        mmr: profile.mmr,
        rank: getPlayerRank(profile.mmr),
        wins: profile.wins,
        losses: profile.losses,
        winRate:
          profile.wins + profile.losses === 0
            ? 0
            : Math.round((profile.wins / (profile.wins + profile.losses)) * 10_000) / 100,
        rankingPosition: rankingPosition ?? null,
        rankingVisible: profile.rankingVisible,
        lastCompletedMatchAt: profile.lastCompletedMatchAt
          ? new Date(profile.lastCompletedMatchAt).toISOString()
          : null,
        createdAt: new Date(profile.createdAt).toISOString(),
        // Visão Steam (2.0.0): lida tanto pelo cartão do Discord quanto pelo perfil no site. O
        // cache (`steamData`) é atualizado fora daqui; aqui só lemos o que já está gravado.
        steam: buildSteamView(profile),
      });
    },

    /** @param {{ discordUserId: string, idempotencyKey: string }} input */
    async anonymizeProfile(input) {
      return repository.anonymizeByDiscordUserId({
        discordUserId: requiredText(input.discordUserId, "discordUserId", 32),
        idempotencyKey: requiredText(input.idempotencyKey, "idempotencyKey", 120),
        now: clock(),
      });
    },

    /** @param {{ discordUserId: string, amount: number, reason: string, sourceType?: string, sourceId?: string, actorDiscordId?: string, idempotencyKey: string }} input */
    async applyMmrChange(input) {
      if (!Number.isInteger(input.amount)) {
        throw new PlayerError("INVALID_MMR_CHANGE", "A alteração de MMR precisa ser inteira.");
      }
      return repository.applyMmrChange({
        ...input,
        discordUserId: requiredText(input.discordUserId, "discordUserId", 32),
        reason: requiredText(input.reason, "reason", 50),
        idempotencyKey: requiredText(input.idempotencyKey, "idempotencyKey", 120),
        now: clock(),
      });
    },
  });
}
