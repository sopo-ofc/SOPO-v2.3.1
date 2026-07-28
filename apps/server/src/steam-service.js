/**
 * Serviço da Steam (2.0.0): orquestra o vínculo (login OpenID → SteamID no perfil) e a atualização
 * do cache de dados Steam (jogando agora, conquistas, totais de carreira). Fica no app do servidor
 * porque faz HTTP (Web API do Steam). O `getProfile` do core só LÊ o cache já gravado — quem dispara
 * a atualização são os consumidores (rota do site e cartão do Discord) via `refreshIfStale`.
 *
 * @param {{
 *   playerRepository: ReturnType<typeof import("@sopo/database").createPlayerRepository>,
 *   steamClient: ReturnType<typeof import("./steam-client.js").createSteamClient>,
 *   appId: number,
 *   clock?: { now: () => Date },
 * }} deps
 */
export function createSteamService({ playerRepository, steamClient, appId, clock }) {
  const now = () => clock?.now?.() ?? new Date();
  // Cache curto: o "jogando agora" fica no máximo alguns minutos defasado, sem martelar a Steam.
  const REFRESH_TTL_MS = 3 * 60_000;

  /**
   * Monta o objeto de cache a gravar em `steamData`, já com `playingThisGame` resolvido contra o
   * appId do jogo (assim o core não precisa saber o appId).
   * @param {any} summary @param {any} game
   */
  function buildSteamData(summary, game) {
    return {
      playingThisGame: Boolean(summary?.playingAppId && String(summary.playingAppId) === String(appId)),
      playingName: summary?.playingName ?? null,
      personaState: summary?.personaState ?? 0,
      visibility: summary?.visibility ?? 1,
      achievements: game?.achievements ?? null,
      recentAchievements: game?.recentAchievements ?? [],
      stats: game?.stats ?? [],
      ownsGame: game?.ownsGame ?? false,
      playtimeForeverMinutes: game?.playtimeForeverMinutes ?? null,
    };
  }

  /**
   * Vincula um SteamID64 ao perfil do jogador e já faz a primeira coleta de dados. Repassa o erro
   * `STEAM_ALREADY_LINKED` do repositório quando o Steam já está com outra pessoa.
   * @param {{ discordUserId: string, steamId: string }} input
   * @returns {Promise<boolean>} true se vinculou, false se o jogador não tem perfil ativo
   */
  async function link({ discordUserId, steamId }) {
    const summary = await steamClient.fetchPlayerSummary(steamId).catch(() => null);
    const linked = await playerRepository.linkSteam({
      discordUserId,
      steamId,
      personaName: summary?.personaName ?? null,
      avatarUrl: summary?.avatarUrl ?? null,
      profileUrl: summary?.profileUrl ?? null,
      now: now(),
    });
    if (!linked) return false;
    const game = await steamClient.fetchGameData(steamId).catch(() => null);
    await playerRepository
      .saveSteamData({ discordUserId, steamData: buildSteamData(summary, game), now: now() })
      .catch(() => undefined);
    return true;
  }

  /** @param {{ discordUserId: string }} input */
  async function unlink({ discordUserId }) {
    return playerRepository.unlinkSteam({ discordUserId, now: now() });
  }

  /**
   * Atualiza o cache do jogador (por discordUserId) apenas se ele tiver SteamID e o cache estiver
   * velho (TTL). Lê o perfil sozinho, então os consumidores só passam o id. Best-effort: qualquer
   * falha da Steam (ou a ausência de vínculo) é engolida — o perfil continua exibindo o último cache.
   * @param {string} discordUserId
   */
  async function refreshIfStale(discordUserId) {
    if (!discordUserId) return;
    const profile = await playerRepository.findActiveByDiscordUserId(discordUserId).catch(() => null);
    if (!profile?.steamId) return;
    const fetchedAt = profile.steamFetchedAt ? new Date(profile.steamFetchedAt).getTime() : 0;
    if (now().getTime() - fetchedAt < REFRESH_TTL_MS) return;
    try {
      const summary = await steamClient.fetchPlayerSummary(profile.steamId);
      // Steam inacessível (rate-limit/5xx/rede): NÃO sobrescreve o cache bom com zeros — mantém o
      // último dado. Um perfil privado ainda devolve um summary, então só pulamos quando é null.
      if (!summary) return;
      const game = await steamClient.fetchGameData(profile.steamId);
      await playerRepository.saveSteamData({
        discordUserId,
        steamData: buildSteamData(summary, game),
        personaName: summary?.personaName ?? undefined,
        avatarUrl: summary?.avatarUrl ?? undefined,
        profileUrl: summary?.profileUrl ?? undefined,
        now: now(),
      });
    } catch {
      // silencioso de propósito — nunca derruba a renderização do perfil.
    }
  }

  return { link, unlink, refreshIfStale };
}
