import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { buildSteamLoginUrl, verifySteamOpenId } from "./steam-client.js";

/**
 * Login pelo Discord (RF-CAM-001) para o app web. SEM dependências novas: o fluxo OAuth2
 * (authorization code) usa o `fetch` nativo do Node, os cookies são serializados/lidos à mão, e a
 * sessão é um cookie httpOnly assinado por HMAC (não guardamos sessão em banco). O papel de
 * `ORGANIZADOR` é resolvido no login consultando o membro do servidor com o token do bot. Tudo isto
 * só liga quando `config.auth.enabled` é verdadeiro; caso contrário o site fica só de leitura pública.
 */

const DISCORD_API = "https://discord.com/api/v10";
const SESSION_COOKIE = "sopo_session";
const STATE_COOKIE = "sopo_oauth_state";
/** Sessão válida por 8 horas — depois disso o organizador refaz o login (pega mudanças de cargo). */
const SESSION_TTL_MS = 8 * 60 * 60 * 1_000;

/** @param {string} input */
function base64url(input) {
  return Buffer.from(input).toString("base64url");
}

/**
 * Assina um payload (objeto) num token `base64url(json).hmac`. @param {Record<string, unknown>} payload @param {string} secret
 */
export function signToken(payload, secret) {
  const body = base64url(JSON.stringify(payload));
  const signature = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

/**
 * Verifica e decodifica um token assinado; devolve o payload ou null (assinatura inválida, formato
 * errado ou expirado por `exp`). @param {string | undefined} token @param {string} secret
 */
export function verifyToken(token, secret) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload && typeof payload.exp === "number" && payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Cookies são tratados à mão (sem `@fastify/cookie`) para não mexer no lockfile do projeto. */
/** @param {string | undefined} header @returns {Record<string, string>} */
function parseCookies(header) {
  /** @type {Record<string, string>} */
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

/** @param {string} name @param {string} value @param {{ maxAgeSeconds?: number, secure: boolean }} options */
function serializeCookie(name, value, options) {
  let cookie = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax`;
  if (options.secure) cookie += "; Secure";
  if (options.maxAgeSeconds != null) cookie += `; Max-Age=${options.maxAgeSeconds}`;
  return cookie;
}

/** Acumula em `Set-Cookie` (pode haver mais de um por resposta). @param {import("fastify").FastifyReply} reply @param {string} serialized */
function appendSetCookie(reply, serialized) {
  const existing = reply.getHeader("set-cookie");
  const list = Array.isArray(existing)
    ? [...existing, serialized]
    : existing
      ? [String(existing), serialized]
      : [serialized];
  reply.header("set-cookie", list);
}

/** @param {import("fastify").FastifyReply} reply @param {string} name @param {string} value @param {{ maxAgeMs?: number, secure: boolean }} options */
function setCookie(reply, name, value, options) {
  appendSetCookie(
    reply,
    serializeCookie(name, value, {
      secure: options.secure,
      maxAgeSeconds: options.maxAgeMs ? Math.floor(options.maxAgeMs / 1000) : undefined,
    }),
  );
}

/** @param {import("fastify").FastifyReply} reply @param {string} name @param {boolean} secure */
function clearCookie(reply, name, secure) {
  appendSetCookie(reply, serializeCookie(name, "", { secure, maxAgeSeconds: 0 }));
}

/**
 * Lê o corpo de erro do Discord (JSON como `{"error":"invalid_client"}` ou
 * `{"message":"401: Unauthorized"}`) para os logs mostrarem a CAUSA real, não só o status HTTP.
 * @param {Response} response
 */
async function readDiscordError(response) {
  try {
    const text = await response.text();
    return text ? ` — ${text.slice(0, 300)}` : "";
  } catch {
    return "";
  }
}

/**
 * Troca o `code` do OAuth pelo access token do Discord. @param {{ code: string, config: any }} input
 * @returns {Promise<string>} access token
 */
async function exchangeCodeForToken({ code, config }) {
  const params = new URLSearchParams({
    client_id: config.auth.clientId,
    client_secret: config.auth.clientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: config.auth.redirectUri,
  });
  const response = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  if (!response.ok)
    throw new Error(`Discord token exchange falhou (${response.status})${await readDiscordError(response)}`);
  const data = /** @type {{ access_token?: string }} */ (await response.json());
  if (!data.access_token) throw new Error("Discord não devolveu access_token.");
  return data.access_token;
}

/** Lê o usuário autenticado do Discord. @param {string} accessToken */
async function fetchDiscordUser(accessToken) {
  const response = await fetch(`${DISCORD_API}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok)
    throw new Error(`Discord /users/@me falhou (${response.status})${await readDiscordError(response)}`);
  return /** @type {{ id: string, username: string, global_name?: string, avatar?: string | null }} */ (
    await response.json()
  );
}

/**
 * Lê o membro do servidor (com os cargos) usando o token do BOT, para decidir se é ORGANIZADOR.
 * Retorna null se o usuário não está no servidor. @param {{ userId: string, config: any }} input
 */
async function fetchGuildMember({ userId, config }) {
  const response = await fetch(`${DISCORD_API}/guilds/${config.auth.guildId}/members/${userId}`, {
    headers: { Authorization: `Bot ${config.auth.botToken}` },
  });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`Discord member lookup falhou (${response.status})${await readDiscordError(response)}`);
  return /** @type {{ roles: string[] }} */ (await response.json());
}

/**
 * Registra as rotas de login/logout e um `preHandler` que injeta `request.session`.
 * @param {import("fastify").FastifyInstance} app
 * @param {{ config: any, logger: import("fastify").FastifyBaseLogger }} deps
 */
/**
 * @param {import("fastify").FastifyInstance} app
 * @param {{ config: any, steamService?: ReturnType<typeof import("./steam-service.js").createSteamService> | null }} deps
 */
export function registerAuthRoutes(app, { config, steamService = null }) {
  const secure = config.auth.webOrigin.startsWith("https://");

  // Injeta a sessão verificada (ou null) em toda requisição.
  app.decorateRequest("session", null);
  app.addHook("preHandler", async (request) => {
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    const payload = verifyToken(token, config.auth.sessionSecret);
    // Só aceita um token do tipo "session" — um token de "state" (mesmo segredo) nunca vira sessão.
    request.session = payload && payload.typ === "session" ? payload : null;
  });

  // Início do login: gera `state` (anti-CSRF) num cookie assinado e manda para o Discord.
  app.get("/api/auth/discord/login", async (request, reply) => {
    const state = randomBytes(16).toString("hex");
    const stateToken = signToken({ typ: "state", state, exp: Date.now() + 10 * 60 * 1_000 }, config.auth.sessionSecret);
    setCookie(reply, STATE_COOKIE, stateToken, { secure, maxAgeMs: 10 * 60 * 1_000 });
    const authorize = new URL(`${DISCORD_API}/oauth2/authorize`);
    authorize.searchParams.set("client_id", config.auth.clientId);
    authorize.searchParams.set("redirect_uri", config.auth.redirectUri);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("scope", "identify");
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("prompt", "none");
    return reply.redirect(authorize.toString());
  });

  // Retorno do Discord: valida o state, troca o code, resolve o cargo e cria a sessão.
  app.get("/api/auth/discord/callback", async (request, reply) => {
    const query = /** @type {{ code?: string, state?: string }} */ (request.query);
    const stateToken = parseCookies(request.headers.cookie)[STATE_COOKIE];
    const statePayload = verifyToken(stateToken, config.auth.sessionSecret);
    clearCookie(reply, STATE_COOKIE, secure);
    if (
      !query.code ||
      !query.state ||
      !statePayload ||
      statePayload.typ !== "state" ||
      statePayload.state !== query.state
    ) {
      return reply.code(400).type("text/html").send(loginResultHtml(config.auth.webOrigin, false));
    }
    try {
      const accessToken = await exchangeCodeForToken({ code: query.code, config });
      const user = await fetchDiscordUser(accessToken);
      // A checagem do cargo de ORGANIZADOR é secundária: se ela falhar (token do bot, permissão do
      // bot para ver membros, guild errada etc.), o login NÃO deve dar 500 — a pessoa entra como
      // público (isOrganizer = false) e o erro fica registrado. Só falha em trocar o code ou ler o
      // usuário barra o login de fato.
      let member = null;
      try {
        member = await fetchGuildMember({ userId: user.id, config });
      } catch (memberError) {
        request.log.warn(
          { err: memberError },
          "Não foi possível verificar o cargo de organizador; entrando como público.",
        );
      }
      const isOrganizer = Boolean(
        member && config.auth.organizerRoleId && member.roles.includes(config.auth.organizerRoleId),
      );
      const isAdmin = Boolean(
        member && config.auth.adminRoleId && member.roles.includes(config.auth.adminRoleId),
      );
      const session = signToken(
        {
          typ: "session",
          userId: user.id,
          username: user.global_name || user.username,
          avatar: user.avatar ?? null,
          isOrganizer,
          isAdmin,
          exp: Date.now() + SESSION_TTL_MS,
        },
        config.auth.sessionSecret,
      );
      setCookie(reply, SESSION_COOKIE, session, { secure, maxAgeMs: SESSION_TTL_MS });
      return reply.type("text/html").send(loginResultHtml(config.auth.webOrigin, true));
    } catch (error) {
      // Diagnóstico SEGURO do `invalid_client`: NÃO registra o segredo, só o tamanho e se ele "parece"
      // o token do bot. Regra prática: o Client Secret do OAuth tem ~32 caracteres e NÃO tem pontos;
      // o token do bot é bem mais longo e tem pontos. Então clientSecretHasDot=true quase sempre quer
      // dizer que colaram o token do bot no lugar do client secret.
      const oauthClientSecret = config.auth.clientSecret ?? "";
      request.log.error(
        {
          err: error,
          oauthClientId: config.auth.clientId,
          oauthClientSecretLength: oauthClientSecret.length,
          oauthClientSecretHasDot: oauthClientSecret.includes("."),
          oauthRedirectUri: config.auth.redirectUri,
        },
        "Falha no login pelo Discord.",
      );
      return reply.code(500).type("text/html").send(loginResultHtml(config.auth.webOrigin, false));
    }
  });

  // Quem sou eu (o front lê isto para mostrar o painel do organizador ou só o público).
  app.get("/api/auth/me", async (request) => {
    const session = request.session;
    if (!session) return { authenticated: false };
    return {
      authenticated: true,
      user: { id: session.userId, username: session.username, avatar: session.avatar ?? null },
      isOrganizer: Boolean(session.isOrganizer),
      isAdmin: Boolean(session.isAdmin),
    };
  });

  app.post("/api/auth/logout", async (request, reply) => {
    clearCookie(reply, SESSION_COOKIE, secure);
    return { ok: true };
  });

  // ---- Steam (2.0.0) ----
  // Só liga com a chave da Steam configurada e o serviço disponível. O vínculo exige uma sessão do
  // Discord antes (para saber a QUEM vincular), reaproveitando o mesmo cookie de sessão.
  if (config.steam?.enabled && steamService) {
    app.get("/api/auth/steam/login", async (request, reply) => {
      // Sem login do Discord: manda logar primeiro; ao voltar, a pessoa clica de novo em vincular.
      if (!request.session) return reply.redirect("/api/auth/discord/login");
      const state = randomBytes(16).toString("hex");
      const stateToken = signToken(
        { typ: "steam-state", state, exp: Date.now() + 10 * 60 * 1_000 },
        config.auth.sessionSecret,
      );
      setCookie(reply, STATE_COOKIE, stateToken, { secure, maxAgeMs: 10 * 60 * 1_000 });
      return reply.redirect(
        buildSteamLoginUrl({ returnUrl: config.steam.returnUrl, realm: config.steam.realm }),
      );
    });

    app.get("/api/auth/steam/callback", async (request, reply) => {
      const query = /** @type {Record<string, string | string[] | undefined>} */ (request.query);
      const stateToken = parseCookies(request.headers.cookie)[STATE_COOKIE];
      const statePayload = verifyToken(stateToken, config.auth.sessionSecret);
      clearCookie(reply, STATE_COOKIE, secure);
      const session = request.session;
      // Precisa da sessão (a quem vincular) e de um state válido do próprio fluxo Steam.
      if (!session || !statePayload || statePayload.typ !== "steam-state") {
        return reply.type("text/html").send(loginResultHtml(config.auth.webOrigin, false));
      }
      try {
        const steamId = await verifySteamOpenId(query, { returnUrl: config.steam.returnUrl });
        if (!steamId) {
          return reply.type("text/html").send(loginResultHtml(config.auth.webOrigin, false));
        }
        const linked = await steamService.link({ discordUserId: session.userId, steamId });
        if (!linked) {
          // Sem perfil de jogador ativo ainda: nada foi gravado. Não diga "vinculada".
          return reply
            .type("text/html")
            .send(
              loginResultHtml(
                config.auth.webOrigin,
                false,
                "Entre no ranque de jogadores pelo Discord primeiro e depois vincule a Steam.",
              ),
            );
        }
        return reply
          .type("text/html")
          .send(loginResultHtml(config.auth.webOrigin, true, "Steam vinculada! Redirecionando…"));
      } catch (error) {
        const alreadyLinked =
          error && typeof error === "object" && "code" in error && error.code === "STEAM_ALREADY_LINKED";
        request.log.warn({ err: error }, "Falha ao vincular a Steam.");
        return reply
          .type("text/html")
          .send(
            loginResultHtml(
              config.auth.webOrigin,
              false,
              alreadyLinked
                ? "Esta conta Steam já está vinculada a outro jogador."
                : "Não foi possível vincular a Steam. Tente de novo.",
            ),
          );
      }
    });

    app.post("/api/steam/unlink", async (request, reply) => {
      if (!request.session) {
        return reply.code(401).send({ error: "UNAUTHENTICATED", message: "Faça login com o Discord." });
      }
      await steamService.unlink({ discordUserId: request.session.userId });
      return { ok: true };
    });
  }
}

/**
 * Um `preHandler` que exige uma sessão de ORGANIZADOR; responde 401/403 caso contrário.
 * @param {import("fastify").FastifyRequest} request @param {import("fastify").FastifyReply} reply
 */
export async function requireOrganizer(request, reply) {
  const session = request.session;
  if (!session) {
    return reply.code(401).send({ error: "UNAUTHENTICATED", message: "Faça login com o Discord." });
  }
  if (!session.isOrganizer) {
    return reply.code(403).send({ error: "FORBIDDEN", message: "Apenas o cargo ORGANIZADOR acessa o painel." });
  }
}

/**
 * Um `preHandler` que exige uma sessão de ADMIN; responde 401/403 caso contrário. Item 17 (2.2.1).
 * @param {import("fastify").FastifyRequest} request @param {import("fastify").FastifyReply} reply
 */
export async function requireAdmin(request, reply) {
  const session = request.session;
  if (!session) {
    return reply.code(401).send({ error: "UNAUTHENTICATED", message: "Faça login com o Discord." });
  }
  if (!session.isAdmin) {
    return reply.code(403).send({ error: "FORBIDDEN", message: "Apenas o cargo ADMIN acessa este recurso." });
  }
}

/** Página curtinha que fecha o fluxo e volta para o app.
 * @param {string} origin @param {boolean} ok @param {string} [customMessage] */
function loginResultHtml(origin, ok, customMessage) {
  const message =
    customMessage ?? (ok ? "Login concluído. Redirecionando…" : "Não foi possível entrar. Tente de novo.");
  const safeOrigin = origin.replace(/"/g, "");
  return `<!doctype html><meta charset="utf-8"><title>SOPO</title><body style="font-family:system-ui;background:#0b1119;color:#e9edf2;display:grid;place-items:center;height:100vh;margin:0"><p>${message}</p><script>setTimeout(function(){location.replace(${JSON.stringify(
    safeOrigin,
  )})},800)</script></body>`;
}
