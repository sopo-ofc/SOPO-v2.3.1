import { ChannelType } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { BOOTSTRAP_SETTING_KEY, runDiscordBootstrap } from "./bootstrap.js";

/** Constrói um `guild` falso com o suficiente de `roles`/`channels` para exercitar o bootstrap
 * como se fosse o Discord de verdade: `create` grava o recurso, `fetch(id)` devolve o que já
 * existe e `fetch()` sem argumento lista tudo (para a busca por nome). Cada canal expõe
 * `threads.create`, usado pelos fóruns de ajuda para publicar os posts explicativos. */
function createFakeGuild() {
  let roleSeq = 0;
  let channelSeq = 0;
  let threadSeq = 0;
  const roles = new Map();
  const channels = new Map();
  const threads = new Map();
  const messages = [];

  function makeRole(options) {
    roleSeq += 1;
    const role = {
      id: `role-${roleSeq}`,
      name: options.name,
      hoist: Boolean(options.hoist),
      managed: false,
    };
    roles.set(role.id, role);
    return role;
  }

  function makeChannel(options) {
    channelSeq += 1;
    const channel = {
      id: `channel-${channelSeq}`,
      name: options.name,
      type: options.type,
      parentId: options.parent ?? null,
      permissionOverwrites: { set: vi.fn(async () => undefined) },
      lockPermissions: vi.fn(async () => undefined),
      setParent: vi.fn(async function setParent(parentId) {
        channel.parentId = parentId;
      }),
      send: vi.fn(async (payload) => {
        messages.push({ channelId: channel.id, ...payload });
        return { id: `message-${channelSeq}` };
      }),
      threads: {
        create: vi.fn(async (opts) => {
          threadSeq += 1;
          const thread = { id: `thread-${threadSeq}`, name: opts.name, parentId: channel.id };
          threads.set(thread.id, thread);
          return thread;
        }),
      },
    };
    channels.set(channel.id, channel);
    return channel;
  }

  return {
    id: "guild-1",
    name: "Strikers Club",
    members: { me: { id: "bot" } },
    roles: {
      everyone: { id: "everyone" },
      fetch: vi.fn(async (id) => (id ? (roles.get(id) ?? null) : Array.from(roles.values()))),
      create: vi.fn(async (options) => makeRole(options)),
    },
    channels: {
      fetch: vi.fn(async (id) =>
        id ? (channels.get(id) ?? null) : Array.from(channels.values()),
      ),
      create: vi.fn(async (options) => makeChannel(options)),
    },
    __roles: roles,
    __channels: channels,
    __threads: threads,
    __messages: messages,
  };
}

/** @param {any} [initial] */
function createFakeSettingsRepository(initial = null) {
  let stored = initial;
  return {
    get: vi.fn(async () => stored),
    set: vi.fn(async (_key, value) => {
      stored = value;
    }),
  };
}

const logger = { info: vi.fn(), warn: vi.fn() };
const client = { user: { id: "bot" } };

// 12 cargos (10 + os reservados ORGANIZADOR e CAMP para o campeonato).
// Canais: 6 de texto avulsos (world-score, club-approval, club-ranking, club-signings, championship,
//     founders) + 1 fórum global (CLUB CREATION)
//   + 2 categorias de idioma × (1 categoria + text-chat + voice-chat + help-chat/ajuda-chat +
//     fórum de ajuda + fórum de contratação + fórum de partida + procurar-time = 8) = 16
//   + 8 categorias compartilhadas de clube (sem filhos) = 8
//   + 1 categoria reservada PARTIDAS EM ANDAMENTO = 1
//   → 6 + 1 + 16 + 8 + 1 = 32 canais.
// Posts de ajuda (threads): 2 fóruns de ajuda × 8 tópicos = 16 (Scores, Ranking de clubes,
//     Campeonato, Clubes, Fundador de clube, Partida Mix, Partida Normal, Contratação).
// Mensagens de apresentação do help-chat/ajuda-chat: 1 por categoria de idioma = 2.
const EXPECTED_ROLE_COUNT = 12;
const EXPECTED_CHANNEL_COUNT = 32;
const EXPECTED_HELP_POST_COUNT = 16;
const EXPECTED_HELP_CHAT_INTRO_COUNT = 2;

describe("provisionamento automático inicial do Discord", () => {
  it("não executa quando o banco de dados está indisponível", async () => {
    const guild = createFakeGuild();
    const result = await runDiscordBootstrap({
      guild,
      client,
      logger,
      settingsRepository: null,
    });
    expect(result).toBeNull();
    expect(guild.roles.create).not.toHaveBeenCalled();
  });

  it("reconcilia quando já concluído: recria recursos que faltam (ex.: fórum apagado à mão)", async () => {
    const guild = createFakeGuild();
    const settingsRepository = createFakeSettingsRepository({ status: "completed" });
    const writeEnvFile = vi.fn(async () => undefined);
    const state = await runDiscordBootstrap({
      guild,
      client,
      logger,
      settingsRepository,
      writeEnvFile,
    });
    // Agora o bootstrap NÃO sai cedo quando já concluído: reconcilia de forma idempotente. Como o
    // servidor (fake) está sem os recursos, a reconciliação recria o que falta e conclui de novo.
    expect(state?.status).toBe("completed");
    expect(guild.roles.create).toHaveBeenCalled();
  });

  it("cria todos os cargos, canais, categorias de idioma e categorias de clube na primeira execução", async () => {
    const guild = createFakeGuild();
    const settingsRepository = createFakeSettingsRepository();
    const writeEnvFile = vi.fn(async () => undefined);

    const state = await runDiscordBootstrap({
      guild,
      client,
      logger,
      settingsRepository,
      writeEnvFile,
    });

    expect(state.status).toBe("completed");
    expect(state.completedAt).toEqual(expect.any(String));

    expect(guild.roles.create).toHaveBeenCalledTimes(EXPECTED_ROLE_COUNT);
    const roleNames = Array.from(guild.__roles.values()).map((role) => role.name);
    expect(roleNames).toEqual(
      expect.arrayContaining([
        "ADMIN",
        "FUNDADOR",
        "DIRETORIA",
        "Goleiro",
        "Defensor",
        "Meio-campista",
        "Atacante",
        "INGLÊS",
        "PORTUGUÊS",
        "ESPANHOL",
        "ORGANIZADOR",
        "CAMP",
      ]),
    );

    const allChannels = Array.from(guild.__channels.values());
    expect(allChannels).toHaveLength(EXPECTED_CHANNEL_COUNT);
    const categories = allChannels.filter((channel) => channel.type === ChannelType.GuildCategory);
    // 2 categorias de idioma (EN e ES - BR) + 8 categorias de clube + PARTIDAS EM ANDAMENTO.
    expect(categories).toHaveLength(11);
    const categoryNames = categories.map((channel) => channel.name);
    expect(categoryNames).toEqual(
      expect.arrayContaining([
        "EN",
        "ES - BR",
        "CLUBS 1",
        "CLUBS 2",
        "CLUBS 3",
        "CLUBS 4",
        "CLUBS 5",
        "CLUBS 6",
        "CLUBS 7",
        "CLUBS 8",
        "PARTIDAS EM ANDAMENTO",
      ]),
    );
    // Fóruns por idioma: ajuda, contratação e partida (o antigo fórum global CLUB CREATION foi removido).
    expect(
      allChannels.filter((channel) => channel.type === ChannelType.GuildForum).map((c) => c.name),
    ).toEqual(
      expect.arrayContaining([
        "help",
        "ajuda-ayuda",
        "join-a-club",
        "entrar-no-clube",
        "start-a-match",
        "organizar-partida",
      ]),
    );
    // Canais reservados de campeonato criados no provisionamento.
    expect(allChannels.filter((c) => c.name === "campeonato")).toHaveLength(1);
    expect(allChannels.filter((c) => c.name === "fundadores")).toHaveLength(1);
    // Cada categoria de idioma tem exatamente um "text-chat", um "voice-chat" e um "procurar time".
    const textChatChannels = allChannels.filter((channel) => channel.name === "text-chat");
    const voiceChatChannels = allChannels.filter((channel) => channel.name === "voice-chat");
    expect(textChatChannels).toHaveLength(2);
    expect(voiceChatChannels).toHaveLength(2);
    expect(allChannels.filter((c) => c.name === "find-a-team")).toHaveLength(1);
    expect(allChannels.filter((c) => c.name === "procurar-time")).toHaveLength(1);
    // Cada categoria de idioma também tem um canal de bate-papo livre logo acima do fórum de
    // ajuda, já que só o bot publica posts no fórum — é lá que os membros conversam de verdade.
    expect(allChannels.filter((c) => c.name === "help-chat")).toHaveLength(1);
    expect(allChannels.filter((c) => c.name === "ajuda-chat")).toHaveLength(1);

    // O bot publicou os 8 posts explicativos em cada um dos 2 fóruns de ajuda.
    expect(guild.__threads.size).toBe(EXPECTED_HELP_POST_COUNT);
    const threadNames = Array.from(guild.__threads.values()).map((t) => t.name);
    expect(threadNames.some((name) => name.includes("Scores"))).toBe(true);
    expect(threadNames.some((name) => name.includes("Contratação"))).toBe(true);
    // O novo post do fundador de clube também é publicado, com as regras de liderança.
    expect(threadNames.some((name) => name.includes("Fundador de clube"))).toBe(true);

    // O bot também publicou a mensagem de apresentação em cada canal help-chat/ajuda-chat.
    expect(guild.__messages).toHaveLength(EXPECTED_HELP_CHAT_INTRO_COUNT);
    const helpChatChannelIds = allChannels
      .filter((c) => c.name === "help-chat" || c.name === "ajuda-chat")
      .map((c) => c.id);
    expect(guild.__messages.every((m) => helpChatChannelIds.includes(m.channelId))).toBe(true);
    const introEmbedTitles = guild.__messages.flatMap((m) => m.embeds.map((e) => e.title));
    expect(introEmbedTitles.some((title) => title.includes("Need help"))).toBe(true);
    expect(introEmbedTitles.some((title) => title.includes("Precisa de ajuda"))).toBe(true);

    // As categorias de clube não têm filhos fixos: nenhum canal tem uma delas como pai ainda.
    for (const categoryPlanName of ["CLUBS 1", "CLUBS 8"]) {
      const category = categories.find((c) => c.name === categoryPlanName);
      expect(allChannels.some((channel) => channel.parentId === category.id)).toBe(false);
    }

    expect(writeEnvFile).toHaveBeenCalledTimes(1);
    const envContent = writeEnvFile.mock.calls[0][0];
    expect(envContent).toContain("DISCORD_GUILD_ID=guild-1");
    expect(envContent).toContain("DISCORD_CLUB_CREATION_FORUM_ID=");
    expect(envContent).toContain("DISCORD_CLUB_RANKING_CHANNEL_ID=");
    expect(envContent).toContain("DISCORD_CLUB_SIGNINGS_CHANNEL_ID=");
    expect(envContent).toContain("DISCORD_CLUB_CANDIDACY_FORUM_EN_ID=");
    expect(envContent).toContain("DISCORD_CLUB_CANDIDACY_FORUM_ES_BR_ID=");
    expect(envContent).toContain("DISCORD_CLUB_CATEGORY_1_ID=");
    expect(envContent).toContain("DISCORD_CLUB_CATEGORY_8_ID=");
    // IDs reservados de partidas/campeonato também gravados.
    expect(envContent).toContain("DISCORD_ROLE_ORGANIZER_ID=");
    expect(envContent).toContain("DISCORD_ROLE_CAMP_ID=");
    expect(envContent).toContain("DISCORD_MATCH_FORUM_EN_ID=");
    expect(envContent).toContain("DISCORD_MATCH_FORUM_ES_BR_ID=");
    expect(envContent).toContain("DISCORD_MATCHES_CATEGORY_ID=");
    expect(envContent).toContain("DISCORD_CHAMPIONSHIP_CHANNEL_ID=");
    expect(envContent).toContain("DISCORD_FOUNDERS_CHANNEL_ID=");
  });

  it("reconhece cargos e canais já criados manualmente pelo nome, em vez de duplicar", async () => {
    const guild = createFakeGuild();
    // Simula um servidor já configurado manualmente: o cargo ADMIN e o canal privado
    // "aprovar-clubes" já existem, mas sem as permissões corretas.
    await guild.roles.create({ name: "ADMIN", hoist: true });
    const preexistingAdminChannel = await guild.channels.create({
      name: "aprovar-clubes",
      type: ChannelType.GuildText,
    });
    const settingsRepository = createFakeSettingsRepository();
    const writeEnvFile = vi.fn(async () => undefined);

    await runDiscordBootstrap({ guild, client, logger, settingsRepository, writeEnvFile });

    // 9 novos cargos (todos menos ADMIN, que já existia e foi reaproveitado).
    expect(guild.roles.create).toHaveBeenCalledTimes(EXPECTED_ROLE_COUNT); // 1 do teste + 9 do bootstrap
    const adminRoles = Array.from(guild.__roles.values()).filter((role) => role.name === "ADMIN");
    expect(adminRoles).toHaveLength(1);

    const adminChannels = Array.from(guild.__channels.values()).filter(
      (channel) => channel.name === "aprovar-clubes",
    );
    expect(adminChannels).toHaveLength(1);
    expect(adminChannels[0].id).toBe(preexistingAdminChannel.id);
    // Reaproveitado por nome: as permissões corretas são aplicadas mesmo assim.
    expect(preexistingAdminChannel.permissionOverwrites.set).toHaveBeenCalled();
  });

  it("reconhece um recurso já configurado no .env atual mesmo com nome diferente do esperado", async () => {
    const guild = createFakeGuild();
    // Simula um servidor de uma versão anterior: o fórum de criação já existe com o nome antigo em
    // português ("CRIAÇÃO"), diferente do nome novo em inglês ("CLUB CREATION").
    const legacyForum = await guild.channels.create({ name: "CRIAÇÃO", type: ChannelType.GuildForum });
    const settingsRepository = createFakeSettingsRepository();
    const writeEnvFile = vi.fn(async () => undefined);

    await runDiscordBootstrap({
      guild,
      client,
      logger,
      settingsRepository,
      writeEnvFile,
      discordConfig: { clubs: { creationForumId: legacyForum.id } },
    });

    const forums = Array.from(guild.__channels.values()).filter(
      (channel) => channel.type === ChannelType.GuildForum,
    );
    // Nenhum fórum novo de criação foi criado — o já configurado no .env foi reaproveitado, mesmo
    // com nome diferente do que o bootstrap usaria para um servidor novo. Os demais fóruns são
    // novos: ajuda, contratação e partida de EN e ES - BR (3 por idioma): 1 reaproveitado + 2×3.
    expect(forums).toHaveLength(7);
    const reusedForum = forums.find((forum) => forum.id === legacyForum.id);
    expect(reusedForum?.name).toBe("CRIAÇÃO");
    expect(forums.some((forum) => forum.name === "join-a-club")).toBe(true);
    expect(forums.some((forum) => forum.name === "entrar-no-clube")).toBe(true);
    expect(forums.some((forum) => forum.name === "start-a-match")).toBe(true);
    expect(forums.some((forum) => forum.name === "organizar-partida")).toBe(true);
  });

  it("retoma de onde parou depois de uma queda no meio do processo, sem duplicar", async () => {
    const guild = createFakeGuild();
    const settingsRepository = createFakeSettingsRepository();
    const writeEnvFile = vi.fn(async () => undefined);

    // Primeira "queda": só os cargos são criados porque a criação de canais falha em seguida.
    let allowChannelCreation = true;
    const originalCreate = guild.channels.create;
    guild.channels.create = vi.fn(async (options) => {
      if (!allowChannelCreation) throw new Error("queda simulada");
      return originalCreate(options);
    });
    allowChannelCreation = false;

    await expect(
      runDiscordBootstrap({ guild, client, logger, settingsRepository, writeEnvFile }),
    ).rejects.toThrow("queda simulada");

    expect(guild.roles.create).toHaveBeenCalledTimes(EXPECTED_ROLE_COUNT);
    const rolesAfterCrash = guild.roles.create.mock.calls.length;

    // Reinício: os cargos já existem e não devem ser recriados.
    allowChannelCreation = true;
    const state = await runDiscordBootstrap({
      guild,
      client,
      logger,
      settingsRepository,
      writeEnvFile,
    });

    expect(guild.roles.create).toHaveBeenCalledTimes(rolesAfterCrash);
    expect(state.status).toBe("completed");
    expect(writeEnvFile).toHaveBeenCalledTimes(1);
    // Os posts de ajuda foram criados uma única vez, mesmo com a retomada.
    expect(guild.__threads.size).toBe(EXPECTED_HELP_POST_COUNT);
  });
});
