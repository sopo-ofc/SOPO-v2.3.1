import { z } from "zod";

/** @param {"true" | "false"} [defaultValue] */
const booleanText = (defaultValue = "false") =>
  z
    .enum(["true", "false"])
    .default(defaultValue)
    .transform((value) => value === "true");

const optionalText = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    SOPO_HOST: z.string().min(1).default("0.0.0.0"),
    // Sem `SOPO_PORT`, usa a `PORT` (convenção de Render/Railway/Heroku, que injetam a porta), e por
    // fim 3000. Assim o mesmo build sobe tanto no Docker Compose (SOPO_PORT=3000) quanto no Render.
    SOPO_PORT: z.coerce.number().int().min(1).max(65_535).optional(),
    PORT: z.coerce.number().int().min(1).max(65_535).optional(),
    SOPO_LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
    SOPO_WEB_ORIGIN: z.string().url().default("http://localhost:5173"),
    SOPO_WEB_DIST_DIR: optionalText,
    SOPO_VERSION: z.string().min(1).default("2.0.0"),
    // Login pelo Discord no app web (RF-CAM-001): filtra quem acessa o painel do organizador na web
    // e quem só vê as informações públicas. Opcional — se não configurado, o site fica só de leitura
    // pública e o resto do SOPO funciona igual. `SOPO_SESSION_SECRET` assina o cookie de sessão.
    SOPO_SESSION_SECRET: optionalText,
    DISCORD_OAUTH_CLIENT_SECRET: optionalText,
    DISCORD_OAUTH_REDIRECT_URI: optionalText,
    // Integração com a Steam (2.0.0): vincula a conta Steam do jogador (login OpenID) e enriquece o
    // perfil com selo verificado, "jogando agora", conquistas e totais de carreira. Opcional — sem
    // STEAM_API_KEY o recurso fica desligado e o resto do SOPO funciona igual. A chave é um SEGREDO:
    // configure só como variável de ambiente no servidor, nunca no código. STEAM_APP_ID é o appid do
    // jogo (Strikers Club = 1952920).
    STEAM_API_KEY: optionalText,
    STEAM_APP_ID: z.coerce.number().int().positive().default(1_952_920),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(?:ql)?:\/\//, "DATABASE_URL precisa ser uma conexão PostgreSQL."),
    DATABASE_ENABLED: booleanText("true"),
    // TLS do banco. Alguns provedores (ex.: Aiven) usam uma CA PRÓPRIA (self-signed), o que faz o
    // driver recusar com "self-signed certificate in certificate chain". Cole o PEM inteiro da CA em
    // DATABASE_CA_CERT para verificar o certificado com segurança. Em último caso,
    // DATABASE_SSL_NO_VERIFY=true conecta por TLS sem verificar a CA (menos seguro). O Neon não
    // precisa de nenhum dos dois (o certificado dele já é público).
    DATABASE_CA_CERT: optionalText,
    DATABASE_SSL_NO_VERIFY: booleanText("false"),
    DISCORD_ENABLED: booleanText(),
    DISCORD_TOKEN: optionalText,
    DISCORD_CLIENT_ID: optionalText,
    DISCORD_GUILD_ID: optionalText,
    DISCORD_PLAYER_RANKING_ENABLED: booleanText(),
    DISCORD_RANKING_CHANNEL_ID: optionalText,
    DISCORD_ROLE_GOALKEEPER_ID: optionalText,
    DISCORD_ROLE_DEFENDER_ID: optionalText,
    DISCORD_ROLE_MIDFIELDER_ID: optionalText,
    DISCORD_ROLE_FORWARD_ID: optionalText,
    DISCORD_ROLE_PORTUGUESE_ID: optionalText,
    DISCORD_ROLE_SPANISH_ID: optionalText,
    DISCORD_ROLE_ENGLISH_ID: optionalText,
    DISCORD_CLUBS_ENABLED: booleanText(),
    DISCORD_CLUB_ADMIN_CHANNEL_ID: optionalText,
    // As 8 categorias compartilhadas onde os canais de texto/voz de cada clube são criados (veja
    // apps/server/src/discord/bootstrap.js). Cada uma comporta muitos clubes, para não esbarrar
    // no limite de 50 categorias por servidor do Discord mesmo com muitos clubes ativos.
    DISCORD_CLUB_CATEGORY_1_ID: optionalText,
    DISCORD_CLUB_CATEGORY_2_ID: optionalText,
    DISCORD_CLUB_CATEGORY_3_ID: optionalText,
    DISCORD_CLUB_CATEGORY_4_ID: optionalText,
    DISCORD_CLUB_CATEGORY_5_ID: optionalText,
    DISCORD_CLUB_CATEGORY_6_ID: optionalText,
    DISCORD_CLUB_CATEGORY_7_ID: optionalText,
    DISCORD_CLUB_CATEGORY_8_ID: optionalText,
    DISCORD_ROLE_ADMIN_ID: optionalText,
    DISCORD_ROLE_FOUNDER_ID: optionalText,
    DISCORD_ROLE_BOARD_ID: optionalText,
    // Painel público do ranque de clubes (RF-CLB-005) e canal CONTRATAÇÃO com as threads
    // privadas de contratação/transferência (RF-CON).
    DISCORD_CLUB_RANKING_CHANNEL_ID: optionalText,
    DISCORD_CLUB_SIGNINGS_CHANNEL_ID: optionalText,
    // Fóruns onde uma candidatura de contratação/transferência começa (RF-CON-001). A partir da
    // 1.9.0 existe um fórum por idioma (EN e ES - BR); o singular herdado é aceito como reserva
    // para servidores provisionados antes da separação por idioma.
    DISCORD_CLUB_CANDIDACY_FORUM_EN_ID: optionalText,
    DISCORD_CLUB_CANDIDACY_FORUM_ES_BR_ID: optionalText,
    DISCORD_CLUB_CANDIDACY_FORUM_ID: optionalText,
    // Reservados para partidas (RF-PAR) e campeonato (RF-CAM), ainda não construídos. Já são
    // criados pelo provisionamento automático para o servidor nascer completo; nenhum módulo os
    // consome nesta versão.
    DISCORD_ROLE_ORGANIZER_ID: optionalText,
    DISCORD_ROLE_CAMP_ID: optionalText,
    // Fórum onde um post `/partida` abre uma fila (RF-PAR-001). A partir da 1.10.0 existe um
    // fórum por idioma (EN e ES - BR), igual ao fórum de contratação; o singular herdado é aceito
    // como reserva para servidores provisionados antes da separação por idioma.
    DISCORD_MATCH_FORUM_EN_ID: optionalText,
    DISCORD_MATCH_FORUM_ES_BR_ID: optionalText,
    DISCORD_MATCH_FORUM_ID: optionalText,
    DISCORD_MATCHES_CATEGORY_ID: optionalText,
    DISCORD_CHAMPIONSHIP_CHANNEL_ID: optionalText,
    DISCORD_FOUNDERS_CHANNEL_ID: optionalText,
    JOBS_ENABLED: booleanText(),
  })
  .superRefine((environment, context) => {
    if (environment.DISCORD_ENABLED) {
      for (const field of /** @type {const} */ ([
        "DISCORD_TOKEN",
        "DISCORD_CLIENT_ID",
        "DISCORD_GUILD_ID",
      ])) {
        if (!environment[field]) {
          context.addIssue({
            code: "custom",
            path: [field],
            message: `${field} é obrigatório quando DISCORD_ENABLED=true.`,
          });
        }
      }
    }

    if (environment.DISCORD_PLAYER_RANKING_ENABLED) {
      if (!environment.DISCORD_ENABLED) {
        context.addIssue({
          code: "custom",
          path: ["DISCORD_ENABLED"],
          message: "O ranque de jogadores exige DISCORD_ENABLED=true.",
        });
      }
      for (const field of /** @type {const} */ ([
        "DISCORD_RANKING_CHANNEL_ID",
        "DISCORD_ROLE_GOALKEEPER_ID",
        "DISCORD_ROLE_DEFENDER_ID",
        "DISCORD_ROLE_MIDFIELDER_ID",
        "DISCORD_ROLE_FORWARD_ID",
        "DISCORD_ROLE_PORTUGUESE_ID",
        "DISCORD_ROLE_SPANISH_ID",
        "DISCORD_ROLE_ENGLISH_ID",
      ])) {
        if (!environment[field]) {
          context.addIssue({
            code: "custom",
            path: [field],
            message: `${field} é obrigatório quando DISCORD_PLAYER_RANKING_ENABLED=true.`,
          });
        }
      }

      if (!environment.DATABASE_ENABLED) {
        context.addIssue({
          code: "custom",
          path: ["DATABASE_ENABLED"],
          message: "O ranque de jogadores no Discord exige DATABASE_ENABLED=true.",
        });
      }
    }

    if (environment.DISCORD_CLUBS_ENABLED) {
      if (!environment.DISCORD_ENABLED) {
        context.addIssue({
          code: "custom",
          path: ["DISCORD_ENABLED"],
          message: "O módulo de clubes exige DISCORD_ENABLED=true.",
        });
      }
      // O fórum "CLUB CREATION" e o canal ADMIN deixaram de ser obrigatórios (1.15.19): a criação de
      // clube agora é pelo comando `/criar-clube` (tópico privado no canal de texto) e os admins
      // entram no próprio tópico. O fórum virou reserva opcional (avisa e ignora se apagado, 2.0.0) e
      // o canal admin não é lido por nenhum módulo — por isso saíram da lista de obrigatórios. Apagar
      // um deles (ou remover a variável) não pode mais derrubar a leitura da config nem o bot.
      for (const field of /** @type {const} */ ([
        "DISCORD_CLUB_CATEGORY_1_ID",
        "DISCORD_CLUB_CATEGORY_2_ID",
        "DISCORD_CLUB_CATEGORY_3_ID",
        "DISCORD_CLUB_CATEGORY_4_ID",
        "DISCORD_CLUB_CATEGORY_5_ID",
        "DISCORD_CLUB_CATEGORY_6_ID",
        "DISCORD_CLUB_CATEGORY_7_ID",
        "DISCORD_CLUB_CATEGORY_8_ID",
        "DISCORD_ROLE_ADMIN_ID",
        "DISCORD_ROLE_FOUNDER_ID",
        "DISCORD_ROLE_BOARD_ID",
        "DISCORD_ROLE_PORTUGUESE_ID",
        "DISCORD_ROLE_SPANISH_ID",
        "DISCORD_ROLE_ENGLISH_ID",
      ])) {
        if (!environment[field]) {
          context.addIssue({
            code: "custom",
            path: [field],
            message: `${field} é obrigatório quando DISCORD_CLUBS_ENABLED=true.`,
          });
        }
      }
      if (!environment.DATABASE_ENABLED) {
        context.addIssue({
          code: "custom",
          path: ["DATABASE_ENABLED"],
          message: "O módulo de clubes exige DATABASE_ENABLED=true.",
        });
      }
    }

    if (environment.JOBS_ENABLED && !environment.DATABASE_ENABLED) {
      context.addIssue({
        code: "custom",
        path: ["JOBS_ENABLED"],
        message: "As tarefas persistentes exigem DATABASE_ENABLED=true.",
      });
    }
  });

/**
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [source]
 */
export function loadConfig(source = process.env) {
  const environment = environmentSchema.parse(source);

  return Object.freeze({
    nodeEnv: environment.NODE_ENV,
    host: environment.SOPO_HOST,
    port: environment.SOPO_PORT ?? environment.PORT ?? 3000,
    logLevel: environment.SOPO_LOG_LEVEL,
    webOrigin: environment.SOPO_WEB_ORIGIN,
    webDistDir: environment.SOPO_WEB_DIST_DIR,
    version: environment.SOPO_VERSION,
    // Login pelo Discord no app web. `enabled` só é verdadeiro quando tudo que o fluxo OAuth precisa
    // está configurado; caso contrário, o site fica só de leitura pública (sem painel de organizador
    // na web) e o bot funciona normalmente.
    auth: Object.freeze({
      enabled: Boolean(
        environment.DISCORD_CLIENT_ID &&
          environment.DISCORD_OAUTH_CLIENT_SECRET &&
          environment.SOPO_SESSION_SECRET &&
          environment.DISCORD_TOKEN &&
          environment.DISCORD_GUILD_ID &&
          // Sem o cargo de ORGANIZADOR configurado, ninguém seria reconhecido como organizador e o
          // painel web ficaria inacessível — então o login só liga quando ele existe.
          environment.DISCORD_ROLE_ORGANIZER_ID,
      ),
      clientId: environment.DISCORD_CLIENT_ID,
      clientSecret: environment.DISCORD_OAUTH_CLIENT_SECRET,
      sessionSecret: environment.SOPO_SESSION_SECRET,
      botToken: environment.DISCORD_TOKEN,
      guildId: environment.DISCORD_GUILD_ID,
      organizerRoleId: environment.DISCORD_ROLE_ORGANIZER_ID,
      adminRoleId: environment.DISCORD_ROLE_ADMIN_ID,
      redirectUri:
        environment.DISCORD_OAUTH_REDIRECT_URI ??
        `${environment.SOPO_WEB_ORIGIN}/api/auth/discord/callback`,
      webOrigin: environment.SOPO_WEB_ORIGIN,
    }),
    databaseEnabled: environment.DATABASE_ENABLED,
    databaseUrl: environment.DATABASE_URL,
    // TLS do banco: com a CA fornecida, verifica de forma segura (recomendado p/ Aiven); senão,
    // opcionalmente sem verificar; senão, undefined = usa o padrão da connection string (ex.: Neon).
    databaseSsl: environment.DATABASE_CA_CERT
      ? { ca: environment.DATABASE_CA_CERT.replace(/\\n/g, "\n"), rejectUnauthorized: true }
      : environment.DATABASE_SSL_NO_VERIFY
        ? { rejectUnauthorized: false }
        : undefined,
    discord: Object.freeze({
      enabled: environment.DISCORD_ENABLED,
      token: environment.DISCORD_TOKEN,
      clientId: environment.DISCORD_CLIENT_ID,
      guildId: environment.DISCORD_GUILD_ID,
      playerRanking: Object.freeze({
        enabled: environment.DISCORD_PLAYER_RANKING_ENABLED,
        channelId: environment.DISCORD_RANKING_CHANNEL_ID,
        positionRoleIds: Object.freeze({
          GOALKEEPER: environment.DISCORD_ROLE_GOALKEEPER_ID,
          DEFENDER: environment.DISCORD_ROLE_DEFENDER_ID,
          MIDFIELDER: environment.DISCORD_ROLE_MIDFIELDER_ID,
          FORWARD: environment.DISCORD_ROLE_FORWARD_ID,
        }),
        portugueseRoleId: environment.DISCORD_ROLE_PORTUGUESE_ID,
        spanishRoleId: environment.DISCORD_ROLE_SPANISH_ID,
        englishRoleId: environment.DISCORD_ROLE_ENGLISH_ID,
      }),
      clubs: Object.freeze({
        enabled: environment.DISCORD_CLUBS_ENABLED,
        adminChannelId: environment.DISCORD_CLUB_ADMIN_CHANNEL_ID,
        adminRoleId: environment.DISCORD_ROLE_ADMIN_ID,
        founderRoleId: environment.DISCORD_ROLE_FOUNDER_ID,
        boardRoleId: environment.DISCORD_ROLE_BOARD_ID,
        portugueseRoleId: environment.DISCORD_ROLE_PORTUGUESE_ID,
        spanishRoleId: environment.DISCORD_ROLE_SPANISH_ID,
        englishRoleId: environment.DISCORD_ROLE_ENGLISH_ID,
        // As 8 categorias compartilhadas onde os canais de cada clube são criados. Filtra valores
        // vazios para que `categoryIds` fique curto (ou vazio) enquanto o bootstrap ainda não
        // rodou, em vez de conter `undefined`.
        categoryIds: Object.freeze(
          [
            environment.DISCORD_CLUB_CATEGORY_1_ID,
            environment.DISCORD_CLUB_CATEGORY_2_ID,
            environment.DISCORD_CLUB_CATEGORY_3_ID,
            environment.DISCORD_CLUB_CATEGORY_4_ID,
            environment.DISCORD_CLUB_CATEGORY_5_ID,
            environment.DISCORD_CLUB_CATEGORY_6_ID,
            environment.DISCORD_CLUB_CATEGORY_7_ID,
            environment.DISCORD_CLUB_CATEGORY_8_ID,
          ].filter(/** @returns {value is string} */ (value) => Boolean(value)),
        ),
        clubRankingChannelId: environment.DISCORD_CLUB_RANKING_CHANNEL_ID,
        clubSigningsChannelId: environment.DISCORD_CLUB_SIGNINGS_CHANNEL_ID,
        // Um fórum de contratação por idioma (EN e ES - BR), mais o singular herdado como reserva.
        // Sem valores repetidos e sem vazios, para o controlador vigiar cada fórum uma única vez.
        candidacyForumIds: Object.freeze([
          ...new Set(
            [
              environment.DISCORD_CLUB_CANDIDACY_FORUM_EN_ID,
              environment.DISCORD_CLUB_CANDIDACY_FORUM_ES_BR_ID,
              environment.DISCORD_CLUB_CANDIDACY_FORUM_ID,
            ].filter(/** @returns {value is string} */ (value) => Boolean(value)),
          ),
        ]),
      }),
      // Reservado para partidas (RF-PAR) e campeonato (RF-CAM). O provisionamento automático já cria
      // esses recursos e os usa como `configId` (para reconhecer um servidor já provisionado), mas
      // nenhum módulo os lê ainda nesta versão.
      championship: Object.freeze({
        organizerRoleId: environment.DISCORD_ROLE_ORGANIZER_ID,
        champRoleId: environment.DISCORD_ROLE_CAMP_ID,
        // Um fórum de partida por idioma (EN e ES - BR), mais o singular herdado como reserva.
        // Sem valores repetidos e sem vazios, para o controlador vigiar cada fórum uma única vez.
        matchForumIds: Object.freeze([
          ...new Set(
            [
              environment.DISCORD_MATCH_FORUM_EN_ID,
              environment.DISCORD_MATCH_FORUM_ES_BR_ID,
              environment.DISCORD_MATCH_FORUM_ID,
            ].filter(/** @returns {value is string} */ (value) => Boolean(value)),
          ),
        ]),
        // Mapa idioma → fórum de partida, para o app web abrir a fila no fórum certo (o controlador
        // do Discord só recebe a lista achatada; este mapa dá o idioma escolhido no site).
        matchForums: Object.freeze({
          EN: environment.DISCORD_MATCH_FORUM_EN_ID ?? environment.DISCORD_MATCH_FORUM_ID ?? null,
          ES_BR: environment.DISCORD_MATCH_FORUM_ES_BR_ID ?? null,
        }),
        matchesCategoryId: environment.DISCORD_MATCHES_CATEGORY_ID,
        channelId: environment.DISCORD_CHAMPIONSHIP_CHANNEL_ID,
        foundersChannelId: environment.DISCORD_FOUNDERS_CHANNEL_ID,
      }),
    }),
    // Steam (2.0.0). `enabled` só é verdadeiro com a chave configurada; sem ela, o site e o bot
    // funcionam igual, apenas sem o vínculo/enriquecimento Steam. `returnUrl`/`realm` seguem o mesmo
    // padrão do OAuth do Discord (derivados de SOPO_WEB_ORIGIN).
    steam: Object.freeze({
      enabled: Boolean(environment.STEAM_API_KEY),
      apiKey: environment.STEAM_API_KEY,
      appId: environment.STEAM_APP_ID,
      realm: environment.SOPO_WEB_ORIGIN,
      returnUrl: `${environment.SOPO_WEB_ORIGIN}/api/auth/steam/callback`,
    }),
    jobsEnabled: environment.JOBS_ENABLED,
  });
}
