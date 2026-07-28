/**
 * Cliente da Steam (2.0.0): login por OpenID 2.0 e leitura da Web API do Steam. Tudo via `fetch`
 * global (Node 24), sem dependências novas — mesmo padrão do OAuth do Discord em `auth.js`. Todas
 * as leituras são best-effort e defensivas: perfil privado, jogo sem conquistas, Steam fora do ar
 * ou resposta inesperada devolvem `null`/vazio em vez de lançar, para nunca derrubar o perfil.
 */

const OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const IDENTIFIER_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
// SteamID64 tem 17 dígitos e começa em 7656119…; o claimed_id é sempre esta URL exata.
const CLAIMED_ID_RE = /^https:\/\/steamcommunity\.com\/openid\/id\/(7656119\d{10})$/;

/**
 * Monta a URL de redirecionamento para o jogador entrar com a Steam (OpenID 2.0, modo interativo).
 * @param {{ returnUrl: string, realm: string }} input
 */
export function buildSteamLoginUrl({ returnUrl, realm }) {
  const params = new URLSearchParams({
    "openid.ns": OPENID_NS,
    "openid.mode": "checkid_setup",
    "openid.return_to": returnUrl,
    "openid.realm": realm,
    "openid.identity": IDENTIFIER_SELECT,
    "openid.claimed_id": IDENTIFIER_SELECT,
  });
  return `${OPENID_ENDPOINT}?${params.toString()}`;
}

/**
 * Verifica a resposta do OpenID da Steam e devolve o SteamID64, ou `null` se inválida. Faz as duas
 * checagens obrigatórias: (1) o `claimed_id` bate no formato oficial da Steam e (2) a assinatura é
 * confirmada devolvendo todos os parâmetros à Steam com `mode=check_authentication`.
 * @param {Record<string, string | string[] | undefined>} query parâmetros `openid.*` do callback
 * @param {{ returnUrl?: string }} [options]
 * @returns {Promise<string | null>}
 */
export async function verifySteamOpenId(query, options = {}) {
  const get = (/** @type {string} */ key) => {
    const value = query[key];
    return Array.isArray(value) ? value[0] : value;
  };
  if (get("openid.mode") !== "id_res") return null;
  // Anti-replay: o return_to informado pela Steam precisa ser o nosso callback.
  const returnTo = get("openid.return_to");
  if (options.returnUrl && (!returnTo || !returnTo.startsWith(options.returnUrl))) return null;
  const claimedId = get("openid.claimed_id");
  const match = typeof claimedId === "string" ? claimedId.match(CLAIMED_ID_RE) : null;
  if (!match) return null;
  const steamId = match[1];

  // Devolve TODOS os parâmetros openid.* recebidos, só trocando o mode para check_authentication —
  // é assim que a Steam confirma que a resposta foi realmente assinada por ela (e não forjada).
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (!key.startsWith("openid.")) continue;
    body.append(key, Array.isArray(value) ? (value[0] ?? "") : String(value ?? ""));
  }
  body.set("openid.mode", "check_authentication");

  let text = "";
  try {
    const response = await fetch(OPENID_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!response.ok) return null;
    text = await response.text();
  } catch {
    return null;
  }
  return /is_valid\s*:\s*true/i.test(text) ? steamId : null;
}

/** @param {string} value */
export function isValidSteamId(value) {
  return typeof value === "string" && /^7656119\d{10}$/.test(value);
}

/**
 * Cliente da Web API do Steam para um jogo específico (appId). Cacheia o schema do jogo em memória
 * (é estático). Cada método devolve dados prontos para gravar no cache do perfil.
 * @param {{ apiKey: string, appId: number }} config
 */
export function createSteamClient({ apiKey, appId }) {
  const base = "https://api.steampowered.com";
  /** @type {{ total: number, achievementNames: Record<string, string> } | null} */
  let schemaCache = null;

  /** @param {string} url */
  async function getJson(url) {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }

  /** Resumo do perfil: nome, avatar, "jogando agora". @param {string} steamId */
  async function fetchPlayerSummary(steamId) {
    const url = `${base}/ISteamUser/GetPlayerSummaries/v2/?key=${apiKey}&steamids=${steamId}`;
    const data = await getJson(url);
    const player = data?.response?.players?.[0];
    if (!player) return null;
    return {
      personaName: player.personaname ?? null,
      avatarUrl: player.avatarfull ?? player.avatarmedium ?? player.avatar ?? null,
      profileUrl: player.profileurl ?? null,
      personaState: typeof player.personastate === "number" ? player.personastate : 0,
      visibility: typeof player.communityvisibilitystate === "number" ? player.communityvisibilitystate : 1,
      // gameid presente = está num jogo agora; comparamos com o nosso appId para "jogando agora".
      playingAppId: player.gameid != null ? String(player.gameid) : null,
      playingName: player.gameextrainfo ?? null,
    };
  }

  /** Schema do jogo (total de conquistas + nomes amigáveis), cacheado. */
  async function fetchSchema() {
    if (schemaCache) return schemaCache;
    const url = `${base}/ISteamUserStats/GetSchemaForGame/v2/?key=${apiKey}&appid=${appId}`;
    const data = await getJson(url);
    // Não CACHEIA uma falha: se a Steam não respondeu (data null), devolve um schema vazio SEM gravar
    // no cache, para uma falha transitória não envenenar os nomes de conquista até reiniciar o processo.
    if (!data) return { total: 0, achievementNames: {} };
    const achievements = data?.game?.availableGameStats?.achievements ?? [];
    /** @type {Record<string, string>} */
    const achievementNames = {};
    for (const achievement of achievements) {
      if (achievement?.name) achievementNames[achievement.name] = achievement.displayName ?? achievement.name;
    }
    schemaCache = { total: Array.isArray(achievements) ? achievements.length : 0, achievementNames };
    return schemaCache;
  }

  /** Conquistas + totais de carreira + posse/tempo de jogo do jogo. @param {string} steamId */
  async function fetchGameData(steamId) {
    const schema = await fetchSchema();

    const achievementsData = await getJson(
      `${base}/ISteamUserStats/GetPlayerAchievements/v1/?key=${apiKey}&steamid=${steamId}&appid=${appId}`,
    );
    const achievementList = Array.isArray(achievementsData?.playerstats?.achievements)
      ? achievementsData.playerstats.achievements
      : [];
    const unlocked = achievementList.filter((/** @type {any} */ a) => a?.achieved === 1);

    const statsData = await getJson(
      `${base}/ISteamUserStats/GetUserStatsForGame/v2/?key=${apiKey}&steamid=${steamId}&appid=${appId}`,
    );
    const stats = Array.isArray(statsData?.playerstats?.stats)
      ? statsData.playerstats.stats
          .filter((/** @type {any} */ s) => s && typeof s.name === "string")
          .map((/** @type {any} */ s) => ({ name: s.name, value: s.value }))
      : [];

    const ownedData = await getJson(
      `${base}/IPlayerService/GetOwnedGames/v1/?key=${apiKey}&steamid=${steamId}` +
        `&include_played_free_games=1&appids_filter[0]=${appId}`,
    );
    const ownedGame = Array.isArray(ownedData?.response?.games)
      ? ownedData.response.games.find((/** @type {any} */ g) => String(g?.appid) === String(appId))
      : null;

    const totalAchievements = schema.total > 0 ? schema.total : achievementList.length;
    return {
      achievements:
        totalAchievements > 0 ? { unlocked: unlocked.length, total: totalAchievements } : null,
      recentAchievements: unlocked
        .slice()
        .sort((/** @type {any} */ a, /** @type {any} */ b) => (b?.unlocktime ?? 0) - (a?.unlocktime ?? 0))
        .slice(0, 5)
        .map((/** @type {any} */ a) => ({
          name: schema.achievementNames[a.apiname] ?? a.apiname,
          unlockedAt: a?.unlocktime ? a.unlocktime * 1000 : null,
        })),
      stats,
      ownsGame: Boolean(ownedGame) || achievementList.length > 0 || stats.length > 0,
      playtimeForeverMinutes:
        ownedGame && typeof ownedGame.playtime_forever === "number" ? ownedGame.playtime_forever : null,
    };
  }

  return { fetchPlayerSummary, fetchSchema, fetchGameData };
}
