import { ChannelType, Events } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import {
  buildBoardRemovalPanelPayload,
  buildClubAdminPayload,
  buildClubCreationWelcomePayload,
  buildDissolveConfirmationPayload,
  buildLeadershipInvitePayload,
  buildLeaveConfirmationPayload,
  buildMemberSelectionPayload,
  createClubController,
} from "./clubs.js";

const request = {
  id: "request-1",
  threadId: "123456789",
  name: "Fênix FC",
  colorHex: "#2986CC",
  status: "PENDING_ADMIN",
  createdAt: new Date("2026-07-22T00:00:00.000Z"),
  updatedAt: new Date("2026-07-22T00:15:00.000Z"),
  founderProfile: { displayName: "Nina", discordUserId: "100" },
  invitations: [
    {
      status: "ACCEPTED",
      isDirector: true,
      profile: { displayName: "Ana", discordUserId: "101" },
    },
    {
      status: "ACCEPTED",
      isDirector: true,
      profile: { displayName: "Bia", discordUserId: "102" },
    },
    {
      status: "ACCEPTED",
      isDirector: false,
      profile: { displayName: "Caio", discordUserId: "103" },
    },
    {
      status: "ACCEPTED",
      isDirector: false,
      profile: { displayName: "Dani", discordUserId: "104" },
    },
  ],
};

describe("criação de clubes no Discord", () => {
  it("apresenta o fluxo inicial em inglês, português e espanhol (mensagem compartilhada na thread)", () => {
    const payload = buildClubCreationWelcomePayload(request);
    expect(payload.embeds[0]?.title).toContain("Create club");
    expect(payload.embeds[0]?.title).toContain("Criar clube");
    expect(payload.embeds[0]?.title).toContain("Crear club");
    expect(payload.embeds[0]?.description).toContain("founder");
    expect(payload.embeds[0]?.description).toContain("fundador");
    expect(payload.embeds[0]?.description).toContain("fundador");
    expect(payload.components).toHaveLength(1);
  });

  it("gera uma análise administrativa em inglês, com aceites e botões distintos", () => {
    const payload = buildClubAdminPayload(request);
    expect(payload.embeds[0]?.title).toContain("awaiting review");
    expect(payload.embeds[0]?.fields?.some((field) => field.value === "4/4 accepted")).toBe(true);
    const ids = payload.components[0]?.components.flatMap((component) =>
      "custom_id" in component ? [component.custom_id] : [],
    );
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("serializa o seletor com exatamente quatro jogadores, sempre trilíngue com bandeiras", () => {
    const payload = buildMemberSelectionPayload(request);
    const selector = payload.components[0]?.components[0];
    expect(selector).toMatchObject({ min_values: 4, max_values: 4 });
    expect(payload.embeds[0]?.description).toContain("fundador já entra automaticamente");
    expect(payload.embeds[0]?.description).toContain("founder automatically joins");
    expect(payload.embeds[0]?.description).toContain("fundador ya entra automáticamente");
    expect(payload.embeds[0]?.description).toContain("🇺🇸");
    expect(payload.embeds[0]?.description).toContain("🇧🇷");
    expect(payload.embeds[0]?.description).toContain("🇪🇸");
  });

  it("confirma a seleção dos quatro jogadores antes de consultar o banco", async () => {
    const handlers = /** @type {Map<string, (...args: any[]) => any>} */ (new Map());
    const forum = {
      type: 15,
      permissionsFor: () => ({ has: () => true }),
    };
    const adminChannel = {
      isTextBased: () => true,
      send: vi.fn(),
      messages: { fetch: vi.fn() },
      permissionsFor: () => ({ has: () => true }),
    };
    const client = {
      user: { id: "bot" },
      channels: {
        fetch: vi.fn(async (channelId) => (channelId === "forum" ? forum : adminChannel)),
      },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const memberFetch = vi.fn();
    const guild = {
      id: "guild",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      members: {
        me: { id: "bot", permissions: { has: () => true } },
        fetch: memberFetch,
      },
      roles: {
        everyone: { id: "everyone" },
        fetch: vi.fn(async () => ({ editable: true })),
      },
    };
    const createdRequest = {
      ...request,
      status: "SELECTING_DIRECTORS",
      invitations: request.invitations.map((invitation, index) => ({
        ...invitation,
        id: `invitation-${index}`,
      })),
    };
    const setCreationMembers = vi.fn(async () => createdRequest);
    const clubService = {
      expireCreationRequests: vi.fn(async () => []),
      listAwaitingConsentRequests: vi.fn(async () => []),
      listPendingAdminRequests: vi.fn(async () => []),
      listProvisioningClubs: vi.fn(async () => []),
      listDissolvingClubs: vi.fn(async () => []),
      expireBoardRemovalCases: vi.fn(async () => []),
      listOrphanedDepartedMemberships: vi.fn(async () => []),
      sweepClubRegularization: vi.fn(async () => []),
      setCreationMembers,
    };
    const controller = createClubController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: {
        enabled: true,
        creationForumId: "forum",
        adminChannelId: "admin-channel",
        adminRoleId: "admin-role",
        founderRoleId: "founder-role",
        boardRoleId: "board-role",
        portugueseRoleId: "pt",
        spanishRoleId: "es",
      },
      clubService: /** @type {ReturnType<typeof import("@sopo/core").createClubService>} */ (
        /** @type {unknown} */ (clubService)
      ),
      logger: /** @type {import("fastify").FastifyBaseLogger} */ (
        /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
      ),
    });
    const stop = await controller.start();
    const handler = handlers.get(Events.InteractionCreate);
    if (!handler) throw new Error("Handler de interações não registrado.");

    const deferReply = vi.fn(async () => undefined);
    const editReply = vi.fn(async () => undefined);
    await handler({
      id: "interaction-1",
      customId: "sopo:club:members:request-1",
      isButton: () => false,
      isModalSubmit: () => false,
      isUserSelectMenu: () => true,
      isStringSelectMenu: () => false,
      inGuild: () => true,
      guildId: "guild",
      member: { roles: ["pt"] },
      user: { id: "100" },
      values: ["101", "102", "103", "104"],
      deferReply,
      editReply,
      deferred: false,
      replied: false,
    });

    expect(deferReply).toHaveBeenCalledOnce();
    expect(setCreationMembers).toHaveBeenCalledOnce();
    expect(editReply).toHaveBeenCalledOnce();
    expect(memberFetch).not.toHaveBeenCalled();
    const deferOrder = deferReply.mock.invocationCallOrder[0];
    const databaseOrder = setCreationMembers.mock.invocationCallOrder[0];
    if (deferOrder === undefined || databaseOrder === undefined) {
      throw new Error("A ordem das chamadas não foi registrada.");
    }
    expect(deferOrder).toBeLessThan(databaseOrder);

    const staleEditReply = vi.fn(async () => undefined);
    const staleInteraction = {
      id: "stale-interaction",
      customId: "sopo:club:old-action:request-1",
      isButton: () => true,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      inGuild: () => true,
      guildId: "guild",
      member: { roles: ["pt"] },
      user: { id: "100" },
      editReply: staleEditReply,
      deferred: false,
      replied: false,
      deferReply: vi.fn(async () => {
        staleInteraction.deferred = true;
      }),
    };
    await handler(staleInteraction);
    expect(staleEditReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("versão anterior") }),
    );
    stop();
  });

  it("/criar-clube abre um tópico privado no canal de criação e inicia a criação nele", async () => {
    const handlers = /** @type {Map<string, (...args: any[]) => any>} */ (new Map());
    const forum = { type: ChannelType.GuildForum, permissionsFor: () => ({ has: () => true }) };
    const thread = {
      id: "thread-cmd",
      url: "https://discord.com/channels/guild/thread-cmd",
      members: { add: vi.fn(async () => undefined) },
      send: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
    };
    const createChannel = {
      type: ChannelType.GuildText,
      permissionsFor: () => ({ has: () => true }),
      threads: { create: vi.fn(async () => thread) },
    };
    const client = {
      user: { id: "bot" },
      channels: {
        fetch: vi.fn(async (channelId) =>
          channelId === "forum" ? forum : channelId === "create-channel" ? createChannel : null,
        ),
      },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const guild = {
      id: "guild",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      members: { me: { id: "bot", permissions: { has: () => true } }, fetch: vi.fn() },
      roles: { everyone: { id: "everyone" }, fetch: vi.fn(async () => ({ editable: true })) },
    };
    const beginCreation = vi.fn(async () => ({ id: "req-cmd", createdAt: new Date("2026-07-22T00:00:00.000Z") }));
    const clubService = {
      expireCreationRequests: vi.fn(async () => []),
      listAwaitingConsentRequests: vi.fn(async () => []),
      listPendingAdminRequests: vi.fn(async () => []),
      listProvisioningClubs: vi.fn(async () => []),
      listDissolvingClubs: vi.fn(async () => []),
      expireBoardRemovalCases: vi.fn(async () => []),
      listOrphanedDepartedMemberships: vi.fn(async () => []),
      sweepClubRegularization: vi.fn(async () => []),
      beginCreation,
    };
    const controller = createClubController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: {
        enabled: true,
        creationForumId: "forum",
        creationChannelId: "create-channel",
        adminRoleId: "admin-role",
        founderRoleId: "founder-role",
        boardRoleId: "board-role",
      },
      clubService: /** @type {ReturnType<typeof import("@sopo/core").createClubService>} */ (
        /** @type {unknown} */ (clubService)
      ),
      logger: /** @type {import("fastify").FastifyBaseLogger} */ (
        /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
      ),
    });
    const stop = await controller.start();
    const handler = handlers.get(Events.InteractionCreate);
    if (!handler) throw new Error("Handler de interações não registrado.");

    const editReply = vi.fn(async () => undefined);
    await handler({
      id: "interaction-cmd",
      commandName: "criar-clube",
      channelId: "create-channel",
      isChatInputCommand: () => true,
      isButton: () => false,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      inGuild: () => true,
      guildId: "guild",
      user: { id: "200" },
      deferReply: vi.fn(async () => undefined),
      editReply,
      deferred: false,
      replied: false,
    });

    expect(createChannel.threads.create).toHaveBeenCalledOnce();
    expect(thread.members.add).toHaveBeenCalledWith("200");
    expect(beginCreation).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: "thread-cmd", founderDiscordUserId: "200" }),
    );
    expect(thread.send).toHaveBeenCalledOnce();
    expect(thread.delete).not.toHaveBeenCalled();
    expect(editReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("thread-cmd") }),
    );
    stop();
  });
});

describe("dissolução de clubes no Discord", () => {
  it("monta a confirmação com os botões de dissolver e cancelar", () => {
    const club = { id: "club-1", name: "Fênix FC" };
    const payload = buildDissolveConfirmationPayload(club);
    expect(payload.embeds[0]?.description).toContain("Fênix FC");
    const ids = payload.components[0]?.components.flatMap((component) =>
      "custom_id" in component ? [component.custom_id] : [],
    );
    expect(ids).toEqual(["sopo:club:dissolve-confirm:club-1", "sopo:club:dissolve-cancel:club-1"]);
  });

  it("só o fundador pode confirmar; cancelar não altera nada; confirmar dissolve", async () => {
    const handlers = /** @type {Map<string, (...args: any[]) => any>} */ (new Map());
    const forum = { type: 15, permissionsFor: () => ({ has: () => true }) };
    const adminChannel = {
      isTextBased: () => true,
      send: vi.fn(),
      messages: { fetch: vi.fn() },
      permissionsFor: () => ({ has: () => true }),
    };
    const client = {
      user: { id: "bot" },
      channels: {
        fetch: vi.fn(async (channelId) => (channelId === "forum" ? forum : adminChannel)),
      },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const guild = {
      id: "guild",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      members: { me: { id: "bot", permissions: { has: () => true } }, fetch: vi.fn() },
      roles: { everyone: { id: "everyone" }, fetch: vi.fn(async () => ({ editable: true })) },
    };
    const activeClub = {
      id: "club-1",
      name: "Fênix FC",
      memberships: [
        {
          isFounder: true,
          isDirector: true,
          profile: { discordUserId: "100", displayName: "Nina" },
        },
        {
          isFounder: false,
          isDirector: true,
          profile: { discordUserId: "101", displayName: "Ana" },
        },
      ],
    };
    const getClubByTextChannelId = vi.fn(async () => activeClub);
    const beginDissolution = vi.fn(async () => ({
      id: "club-1",
      name: "Fênix FC",
      discordRoleId: null,
      discordCategoryId: null,
      discordTextChannelId: null,
      discordVoiceChannelId: null,
      memberships: [],
    }));
    const completeDissolution = vi.fn(async (input) => input);
    const clubService = {
      expireCreationRequests: vi.fn(async () => []),
      listAwaitingConsentRequests: vi.fn(async () => []),
      listPendingAdminRequests: vi.fn(async () => []),
      listProvisioningClubs: vi.fn(async () => []),
      listDissolvingClubs: vi.fn(async () => []),
      expireBoardRemovalCases: vi.fn(async () => []),
      listOrphanedDepartedMemberships: vi.fn(async () => []),
      sweepClubRegularization: vi.fn(async () => []),
      getClubByTextChannelId,
      beginDissolution,
      completeDissolution,
    };
    const controller = createClubController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: {
        enabled: true,
        creationForumId: "forum",
        adminChannelId: "admin-channel",
        adminRoleId: "admin-role",
        founderRoleId: "founder-role",
        boardRoleId: "board-role",
        portugueseRoleId: "pt",
        spanishRoleId: "es",
      },
      clubService: /** @type {ReturnType<typeof import("@sopo/core").createClubService>} */ (
        /** @type {unknown} */ (clubService)
      ),
      logger: /** @type {import("fastify").FastifyBaseLogger} */ (
        /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
      ),
    });
    const stop = await controller.start();
    const handler = handlers.get(Events.InteractionCreate);
    if (!handler) throw new Error("Handler de interações não registrado.");

    const forbiddenEditReply = vi.fn(async () => undefined);
    await handler({
      id: "cmd-forbidden",
      isButton: () => false,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: "clube",
      options: { getSubcommand: () => "dissolver" },
      inGuild: () => true,
      guildId: "guild",
      channelId: "club-text-channel",
      member: { roles: ["pt"] },
      user: { id: "101" },
      deferReply: vi.fn(async () => undefined),
      editReply: forbiddenEditReply,
      deferred: false,
      replied: false,
    });
    expect(getClubByTextChannelId).toHaveBeenCalledWith("club-text-channel");
    expect(forbiddenEditReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("fundador") }),
    );
    expect(beginDissolution).not.toHaveBeenCalled();

    const founderEditReply = vi.fn(async () => undefined);
    await handler({
      id: "cmd-founder",
      isButton: () => false,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: "clube",
      options: { getSubcommand: () => "dissolver" },
      inGuild: () => true,
      guildId: "guild",
      channelId: "club-text-channel",
      member: { roles: ["pt"] },
      user: { id: "100" },
      deferReply: vi.fn(async () => undefined),
      editReply: founderEditReply,
      deferred: false,
      replied: false,
    });
    expect(founderEditReply).toHaveBeenCalledWith(
      expect.objectContaining({
        components: [
          expect.objectContaining({
            components: expect.arrayContaining([
              expect.objectContaining({ custom_id: "sopo:club:dissolve-confirm:club-1" }),
              expect.objectContaining({ custom_id: "sopo:club:dissolve-cancel:club-1" }),
            ]),
          }),
        ],
      }),
    );

    const cancelEditReply = vi.fn(async () => undefined);
    await handler({
      id: "cancel-1",
      isButton: () => true,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      customId: "sopo:club:dissolve-cancel:club-1",
      inGuild: () => true,
      guildId: "guild",
      member: { roles: ["pt"] },
      user: { id: "100" },
      deferReply: vi.fn(async () => undefined),
      editReply: cancelEditReply,
      deferred: false,
      replied: false,
    });
    expect(cancelEditReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("cancelada") }),
    );
    expect(beginDissolution).not.toHaveBeenCalled();
    expect(completeDissolution).not.toHaveBeenCalled();

    const confirmEditReply = vi.fn(async () => undefined);
    await handler({
      id: "confirm-1",
      isButton: () => true,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      customId: "sopo:club:dissolve-confirm:club-1",
      inGuild: () => true,
      guildId: "guild",
      member: { roles: ["pt"] },
      user: { id: "100" },
      deferReply: vi.fn(async () => undefined),
      editReply: confirmEditReply,
      deferred: false,
      replied: false,
    });
    expect(beginDissolution).toHaveBeenCalledWith({ clubId: "club-1", actorDiscordUserId: "100" });
    expect(confirmEditReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("iniciada") }),
    );
    await vi.waitFor(() => expect(completeDissolution).toHaveBeenCalledWith({ clubId: "club-1" }));

    stop();
  });

  it("fora do canal do próprio clube, aponta o canal certo em vez de um 'não encontrado' genérico", async () => {
    const handlers = /** @type {Map<string, (...args: any[]) => any>} */ (new Map());
    const forum = { type: 15, permissionsFor: () => ({ has: () => true }) };
    const adminChannel = {
      isTextBased: () => true,
      send: vi.fn(),
      messages: { fetch: vi.fn() },
      permissionsFor: () => ({ has: () => true }),
    };
    const client = {
      user: { id: "bot" },
      channels: {
        fetch: vi.fn(async (channelId) => (channelId === "forum" ? forum : adminChannel)),
      },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const guild = {
      id: "guild",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      members: { me: { id: "bot", permissions: { has: () => true } }, fetch: vi.fn() },
      roles: { everyone: { id: "everyone" }, fetch: vi.fn(async () => ({ editable: true })) },
    };
    // Ninguém está no canal de texto do próprio clube neste teste (`getClubByTextChannelId`
    // sempre devolve `null`); `getClubByMemberDiscordUserId` simula um clube achado pelo vínculo
    // de associação (usuário 100) e nenhum clube para quem não pertence a nenhum (usuário 999).
    const getClubByTextChannelId = vi.fn(async () => null);
    const getClubByMemberDiscordUserId = vi.fn(async (discordUserId) =>
      discordUserId === "100" ? { discordTextChannelId: "my-club-channel" } : null,
    );
    const clubService = {
      expireCreationRequests: vi.fn(async () => []),
      listAwaitingConsentRequests: vi.fn(async () => []),
      listPendingAdminRequests: vi.fn(async () => []),
      listProvisioningClubs: vi.fn(async () => []),
      listDissolvingClubs: vi.fn(async () => []),
      expireBoardRemovalCases: vi.fn(async () => []),
      listOrphanedDepartedMemberships: vi.fn(async () => []),
      sweepClubRegularization: vi.fn(async () => []),
      getClubByTextChannelId,
      getClubByMemberDiscordUserId,
    };
    const controller = createClubController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: {
        enabled: true,
        creationForumId: "forum",
        adminChannelId: "admin-channel",
        adminRoleId: "admin-role",
        founderRoleId: "founder-role",
        boardRoleId: "board-role",
        portugueseRoleId: "pt",
        spanishRoleId: "es",
      },
      clubService: /** @type {ReturnType<typeof import("@sopo/core").createClubService>} */ (
        /** @type {unknown} */ (clubService)
      ),
      logger: /** @type {import("fastify").FastifyBaseLogger} */ (
        /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
      ),
    });
    const stop = await controller.start();
    const handler = handlers.get(Events.InteractionCreate);
    if (!handler) throw new Error("Handler de interações não registrado.");

    const editReplyWithClub = vi.fn(async () => undefined);
    // `deferReply` no Discord real muda `interaction.deferred` para `true`; o mock replica esse
    // efeito colateral (mesmo padrão já usado no teste do botão de versão antiga acima), já que
    // `respondToInteractionSafely` decide entre `editReply`/`reply` checando essa flag.
    const wrongChannelInteraction = {
      id: "cmd-wrong-channel",
      isButton: () => false,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: "clube",
      options: { getSubcommand: () => "dissolver" },
      inGuild: () => true,
      guildId: "guild",
      channelId: "some-other-channel",
      member: { roles: ["pt"] },
      user: { id: "100" },
      deferReply: vi.fn(async () => {
        wrongChannelInteraction.deferred = true;
      }),
      editReply: editReplyWithClub,
      deferred: false,
      replied: false,
    };
    await handler(wrongChannelInteraction);
    expect(getClubByMemberDiscordUserId).toHaveBeenCalledWith("100");
    expect(editReplyWithClub).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("<#my-club-channel>") }),
    );

    const editReplyNoClub = vi.fn(async () => undefined);
    const noClubInteraction = {
      id: "cmd-no-club",
      isButton: () => false,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: "clube",
      options: { getSubcommand: () => "dissolver" },
      inGuild: () => true,
      guildId: "guild",
      channelId: "some-other-channel",
      member: { roles: ["pt"] },
      user: { id: "999" },
      deferReply: vi.fn(async () => {
        noClubInteraction.deferred = true;
      }),
      editReply: editReplyNoClub,
      deferred: false,
      replied: false,
    };
    await handler(noClubInteraction);
    expect(editReplyNoClub).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("don't currently belong") }),
    );

    stop();
  });

  /** @param {{ roleRemovalFails?: boolean }} [options] */
  async function runTeardown({ roleRemovalFails = false } = {}) {
    const handlers = /** @type {Map<string, (...args: any[]) => any>} */ (new Map());
    const forum = { type: 15, permissionsFor: () => ({ has: () => true }) };
    const adminChannel = {
      isTextBased: () => true,
      send: vi.fn(),
      messages: { fetch: vi.fn() },
      permissionsFor: () => ({ has: () => true }),
    };
    const notificationChannel = { isTextBased: () => true, send: vi.fn(async () => undefined) };
    const client = {
      user: { id: "bot" },
      channels: {
        fetch: vi.fn(async (channelId) => {
          if (channelId === "forum") return forum;
          if (channelId === "admin-channel") return adminChannel;
          if (channelId === "text-channel-1") return notificationChannel;
          return null;
        }),
      },
      users: { fetch: vi.fn(async () => ({ send: vi.fn(async () => undefined) })) },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const deletableVoice = { delete: vi.fn(async () => undefined) };
    const deletableText = { delete: vi.fn(async () => undefined) };
    const deletableCategory = { delete: vi.fn(async () => undefined) };
    const deletableRole = { delete: vi.fn(async () => undefined) };
    const removeRoles = vi.fn(async () => {
      if (roleRemovalFails) throw new Error("Discord indisponível.");
    });
    const founderMember = { roles: { remove: removeRoles, cache: { has: () => false } } };
    const guild = {
      id: "guild",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      channels: {
        fetch: vi.fn(async (id) => {
          if (id === "voice-1") return deletableVoice;
          if (id === "text-channel-1") return deletableText;
          if (id === "category-1") return deletableCategory;
          return null;
        }),
      },
      roles: {
        everyone: { id: "everyone" },
        fetch: vi.fn(async (id) => (id === "role-1" ? deletableRole : { editable: true })),
      },
      members: {
        me: { id: "bot", permissions: { has: () => true } },
        fetch: vi.fn(async (discordUserId) => (discordUserId === "100" ? founderMember : null)),
      },
    };
    const dissolvingClub = {
      id: "club-1",
      name: "Fênix FC",
      discordRoleId: "role-1",
      discordCategoryId: "category-1",
      discordTextChannelId: "text-channel-1",
      discordVoiceChannelId: "voice-1",
      memberships: [
        {
          isFounder: true,
          isDirector: true,
          profile: { discordUserId: "100", displayName: "Nina" },
        },
      ],
    };
    const beginDissolution = vi.fn(async () => dissolvingClub);
    const completeDissolution = vi.fn(async (input) => input);
    const logger = /** @type {import("fastify").FastifyBaseLogger} */ (
      /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
    );
    const clubService = {
      expireCreationRequests: vi.fn(async () => []),
      listAwaitingConsentRequests: vi.fn(async () => []),
      listPendingAdminRequests: vi.fn(async () => []),
      listProvisioningClubs: vi.fn(async () => []),
      listDissolvingClubs: vi.fn(async () => []),
      expireBoardRemovalCases: vi.fn(async () => []),
      listOrphanedDepartedMemberships: vi.fn(async () => []),
      sweepClubRegularization: vi.fn(async () => []),
      beginDissolution,
      completeDissolution,
    };
    const controller = createClubController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: {
        enabled: true,
        creationForumId: "forum",
        adminChannelId: "admin-channel",
        adminRoleId: "admin-role",
        founderRoleId: "founder-role",
        boardRoleId: "board-role",
        portugueseRoleId: "pt",
        spanishRoleId: "es",
      },
      clubService: /** @type {ReturnType<typeof import("@sopo/core").createClubService>} */ (
        /** @type {unknown} */ (clubService)
      ),
      logger,
    });
    const stop = await controller.start();
    const handler = handlers.get(Events.InteractionCreate);
    if (!handler) throw new Error("Handler de interações não registrado.");

    await handler({
      id: "confirm-teardown",
      isButton: () => true,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      customId: "sopo:club:dissolve-confirm:club-1",
      inGuild: () => true,
      guildId: "guild",
      member: { roles: ["pt"] },
      user: { id: "100" },
      deferReply: vi.fn(async () => undefined),
      editReply: vi.fn(async () => undefined),
      deferred: false,
      replied: false,
    });

    return {
      deletableVoice,
      deletableText,
      deletableCategory,
      deletableRole,
      removeRoles,
      completeDissolution,
      guild,
      logger,
      stop,
    };
  }

  it("apaga voz, texto e cargo (mas preserva a categoria compartilhada) e retira FUNDADOR/DIRETORIA de cada membro", async () => {
    const {
      deletableVoice,
      deletableText,
      deletableCategory,
      deletableRole,
      removeRoles,
      completeDissolution,
      guild,
      stop,
    } = await runTeardown();

    await vi.waitFor(() => expect(completeDissolution).toHaveBeenCalledWith({ clubId: "club-1" }));
    expect(deletableVoice.delete).toHaveBeenCalledOnce();
    expect(deletableText.delete).toHaveBeenCalledOnce();
    // Desde a versão 1.6.0 a categoria é compartilhada entre vários clubes (`CLUBS 1`..`CLUBS 8`),
    // então a dissolução nunca sequer a busca, e muito menos a apaga — só os dois canais do
    // próprio clube e o cargo colorido.
    expect(guild.channels.fetch).not.toHaveBeenCalledWith("category-1");
    expect(deletableCategory.delete).not.toHaveBeenCalled();
    expect(deletableRole.delete).toHaveBeenCalledOnce();
    expect(removeRoles).toHaveBeenCalledWith(["founder-role", "board-role"], expect.any(String));

    stop();
  });

  it("não conclui a dissolução se a remoção de FUNDADOR/DIRETORIA falhar (fica para o ciclo de recuperação)", async () => {
    const { removeRoles, completeDissolution, logger, stop } = await runTeardown({
      roleRemovalFails: true,
    });

    await vi.waitFor(() => expect(removeRoles).toHaveBeenCalled());
    // Dá tempo para a cadeia de promessas da dissolução malsucedida se resolver antes de afirmar
    // que ela NÃO avançou para a conclusão.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(completeDissolution).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();

    stop();
  });
});

describe("liderança e saída de clubes (RF-DIS-004 a RF-DIS-008)", () => {
  it("monta a confirmação de saída com os botões de sair e cancelar", () => {
    const club = { id: "club-1", name: "Fênix FC" };
    const payload = buildLeaveConfirmationPayload(club);
    expect(payload.embeds[0]?.description).toContain("Fênix FC");
    const ids = payload.components[0]?.components.flatMap((component) =>
      "custom_id" in component ? [component.custom_id] : [],
    );
    expect(ids).toEqual(["sopo:club:leave-confirm:club-1", "sopo:club:leave-cancel:club-1"]);
  });

  it("monta o painel de votação de remoção, sempre trilíngue por ser publicado no canal do clube", () => {
    const removalCase = { id: "case-1", reason: "Inatividade recorrente" };
    const payload = buildBoardRemovalPanelPayload(removalCase, "<@103>");
    expect(payload.embeds[0]?.title).toContain("Board vote");
    expect(payload.embeds[0]?.title).toContain("Votação da Diretoria");
    expect(payload.embeds[0]?.title).toContain("Votación de la Directiva");
    expect(payload.embeds[0]?.description).toContain("<@103>");
    expect(payload.embeds[0]?.description).toContain("Inatividade recorrente");
    const ids = payload.components[0]?.components.flatMap((component) =>
      "custom_id" in component ? [component.custom_id] : [],
    );
    expect(ids).toEqual(["sopo:club:board-vote:REMOVE:case-1", "sopo:club:board-vote:KEEP:case-1"]);
  });

  it("monta o convite de liderança distinguindo substituição de diretor e sucessão de fundador", () => {
    const directorCase = { id: "case-1", type: "DIRECTOR_SUBSTITUTION" };
    const directorPayload = buildLeadershipInvitePayload(directorCase, "Fênix FC");
    expect(directorPayload.embeds[0]?.title).toContain("Diretoria");
    expect(directorPayload.embeds[0]?.description).toContain("Fênix FC");

    const founderCase = { id: "case-2", type: "FOUNDER_SUCCESSION" };
    const founderPayload = buildLeadershipInvitePayload(founderCase, "Fênix FC");
    expect(founderPayload.embeds[0]?.title).toContain("fundador");
    const ids = founderPayload.components[0]?.components.flatMap((component) =>
      "custom_id" in component ? [component.custom_id] : [],
    );
    expect(ids).toEqual(["sopo:club:leadership-accept:case-2", "sopo:club:leadership-decline:case-2"]);
  });
});

describe("transferência voluntária de fundação (/clube transferir-fundacao)", () => {
  it("move FUNDADOR/DIRETORIA no Discord e avisa todo o clube por DM e no canal", async () => {
    const handlers = /** @type {Map<string, (...args: any[]) => any>} */ (new Map());
    const forum = { type: 15, permissionsFor: () => ({ has: () => true }) };
    const adminChannel = {
      isTextBased: () => true,
      send: vi.fn(),
      messages: { fetch: vi.fn() },
      permissionsFor: () => ({ has: () => true }),
    };
    const clubChannel = { isTextBased: () => true, send: vi.fn(async () => undefined) };
    const client = {
      user: { id: "bot" },
      channels: {
        fetch: vi.fn(async (channelId) => {
          if (channelId === "forum") return forum;
          if (channelId === "admin-channel") return adminChannel;
          if (channelId === "text-channel-1") return clubChannel;
          return null;
        }),
      },
      users: { fetch: vi.fn(async (discordUserId) => ({ send: vi.fn(async () => undefined), id: discordUserId })) },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    /** @type {Map<string, { id: string, roles: { add: ReturnType<typeof vi.fn>, remove: ReturnType<typeof vi.fn> } }>} */
    const discordMembers = new Map(
      ["100", "101", "102"].map((id) => [
        id,
        { id, roles: { add: vi.fn(async () => undefined), remove: vi.fn(async () => undefined) } },
      ]),
    );
    const guild = {
      id: "guild",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      members: {
        me: { id: "bot", permissions: { has: () => true } },
        fetch: vi.fn(async (discordUserId) => discordMembers.get(discordUserId) ?? null),
      },
      roles: { everyone: { id: "everyone" }, fetch: vi.fn(async () => ({ editable: true })) },
    };
    // 100 é o fundador atual; 101 já é diretora; 102 é jogador comum — o indicado desta vez.
    // Como 102 ainda não era diretor, a regra é: 100 perde FUNDADOR e DIRETORIA (sai do board),
    // 102 ganha os dois.
    const activeClub = {
      id: "club-1",
      name: "Fênix FC",
      discordTextChannelId: "text-channel-1",
      memberships: [
        { isFounder: true, isDirector: true, profile: { discordUserId: "100", displayName: "Nina" } },
        { isFounder: false, isDirector: true, profile: { discordUserId: "101", displayName: "Ana" } },
        { isFounder: false, isDirector: false, profile: { discordUserId: "102", displayName: "Caio" } },
      ],
    };
    const updatedClub = {
      ...activeClub,
      memberships: [
        { isFounder: false, isDirector: false, profile: { discordUserId: "100", displayName: "Nina" } },
        { isFounder: false, isDirector: true, profile: { discordUserId: "101", displayName: "Ana" } },
        { isFounder: true, isDirector: true, profile: { discordUserId: "102", displayName: "Caio" } },
      ],
    };
    const getClubByTextChannelId = vi.fn(async () => activeClub);
    const transferFounder = vi.fn(async () => updatedClub);
    const clubService = {
      expireCreationRequests: vi.fn(async () => []),
      listAwaitingConsentRequests: vi.fn(async () => []),
      listPendingAdminRequests: vi.fn(async () => []),
      listProvisioningClubs: vi.fn(async () => []),
      listDissolvingClubs: vi.fn(async () => []),
      expireBoardRemovalCases: vi.fn(async () => []),
      listOrphanedDepartedMemberships: vi.fn(async () => []),
      sweepClubRegularization: vi.fn(async () => []),
      getClubByTextChannelId,
      getClub: vi.fn(async () => updatedClub),
      transferFounder,
    };
    const controller = createClubController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: {
        enabled: true,
        creationForumId: "forum",
        adminChannelId: "admin-channel",
        adminRoleId: "admin-role",
        founderRoleId: "founder-role",
        boardRoleId: "board-role",
        englishRoleId: "en",
        portugueseRoleId: "pt",
        spanishRoleId: "es",
      },
      clubService: /** @type {ReturnType<typeof import("@sopo/core").createClubService>} */ (
        /** @type {unknown} */ (clubService)
      ),
      logger: /** @type {import("fastify").FastifyBaseLogger} */ (
        /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
      ),
    });
    const stop = await controller.start();
    const handler = handlers.get(Events.InteractionCreate);
    if (!handler) throw new Error("Handler de interações não registrado.");

    const editReply = vi.fn(async () => undefined);
    await handler({
      id: "transfer-1",
      isButton: () => false,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: "clube",
      options: {
        getSubcommand: () => "transferir-fundacao",
        getUser: (/** @type {string} */ name) => (name === "novo-fundador" ? { id: "102" } : null),
      },
      inGuild: () => true,
      guildId: "guild",
      channelId: "club-text-channel",
      member: { roles: ["pt"] },
      user: { id: "100" },
      deferReply: vi.fn(async () => undefined),
      editReply,
      deferred: false,
      replied: false,
    });

    expect(transferFounder).toHaveBeenCalledWith({
      clubId: "club-1",
      actorDiscordUserId: "100",
      nomineeDiscordUserId: "102",
    });
    expect(editReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("transferida") }),
    );

    // Cargos concedidos ao novo fundador (102): FUNDADOR + DIRETORIA.
    const nomineeMember = discordMembers.get("102");
    expect(nomineeMember?.roles.add).toHaveBeenCalledWith(
      ["founder-role", "board-role"],
      expect.any(String),
    );
    // Cargos retirados do antigo fundador (100): como 102 não era diretor antes, 100 perde os dois.
    const outgoingMember = discordMembers.get("100");
    expect(outgoingMember?.roles.remove).toHaveBeenCalledWith(
      ["founder-role", "board-role"],
      expect.any(String),
    );

    // Aviso publicado no canal do clube.
    expect(clubChannel.send).toHaveBeenCalledOnce();

    // DM para os três integrantes ativos (fundador de saída, diretora e novo fundador).
    expect(client.users.fetch).toHaveBeenCalledWith("100");
    expect(client.users.fetch).toHaveBeenCalledWith("101");
    expect(client.users.fetch).toHaveBeenCalledWith("102");

    stop();
  });

  it("não retira a cadeira de diretor do antigo fundador quando o indicado já era diretor", async () => {
    const handlers = /** @type {Map<string, (...args: any[]) => any>} */ (new Map());
    const forum = { type: 15, permissionsFor: () => ({ has: () => true }) };
    const adminChannel = {
      isTextBased: () => true,
      send: vi.fn(),
      messages: { fetch: vi.fn() },
      permissionsFor: () => ({ has: () => true }),
    };
    const clubChannel = { isTextBased: () => true, send: vi.fn(async () => undefined) };
    const client = {
      user: { id: "bot" },
      channels: {
        fetch: vi.fn(async (channelId) => {
          if (channelId === "forum") return forum;
          if (channelId === "admin-channel") return adminChannel;
          if (channelId === "text-channel-1") return clubChannel;
          return null;
        }),
      },
      users: { fetch: vi.fn(async (discordUserId) => ({ send: vi.fn(async () => undefined), id: discordUserId })) },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const discordMembers = new Map(
      ["100", "101"].map((id) => [
        id,
        { id, roles: { add: vi.fn(async () => undefined), remove: vi.fn(async () => undefined) } },
      ]),
    );
    const guild = {
      id: "guild",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      members: {
        me: { id: "bot", permissions: { has: () => true } },
        fetch: vi.fn(async (discordUserId) => discordMembers.get(discordUserId) ?? null),
      },
      roles: { everyone: { id: "everyone" }, fetch: vi.fn(async () => ({ editable: true })) },
    };
    // 101 já era diretora antes da transferência — a regra é que 100 mantém a cadeira de diretor.
    const activeClub = {
      id: "club-1",
      name: "Fênix FC",
      discordTextChannelId: "text-channel-1",
      memberships: [
        { isFounder: true, isDirector: true, profile: { discordUserId: "100", displayName: "Nina" } },
        { isFounder: false, isDirector: true, profile: { discordUserId: "101", displayName: "Ana" } },
      ],
    };
    const updatedClub = {
      ...activeClub,
      memberships: [
        { isFounder: false, isDirector: true, profile: { discordUserId: "100", displayName: "Nina" } },
        { isFounder: true, isDirector: true, profile: { discordUserId: "101", displayName: "Ana" } },
      ],
    };
    const getClubByTextChannelId = vi.fn(async () => activeClub);
    const transferFounder = vi.fn(async () => updatedClub);
    const clubService = {
      expireCreationRequests: vi.fn(async () => []),
      listAwaitingConsentRequests: vi.fn(async () => []),
      listPendingAdminRequests: vi.fn(async () => []),
      listProvisioningClubs: vi.fn(async () => []),
      listDissolvingClubs: vi.fn(async () => []),
      expireBoardRemovalCases: vi.fn(async () => []),
      listOrphanedDepartedMemberships: vi.fn(async () => []),
      sweepClubRegularization: vi.fn(async () => []),
      getClubByTextChannelId,
      getClub: vi.fn(async () => updatedClub),
      transferFounder,
    };
    const controller = createClubController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: {
        enabled: true,
        creationForumId: "forum",
        adminChannelId: "admin-channel",
        adminRoleId: "admin-role",
        founderRoleId: "founder-role",
        boardRoleId: "board-role",
        englishRoleId: "en",
        portugueseRoleId: "pt",
        spanishRoleId: "es",
      },
      clubService: /** @type {ReturnType<typeof import("@sopo/core").createClubService>} */ (
        /** @type {unknown} */ (clubService)
      ),
      logger: /** @type {import("fastify").FastifyBaseLogger} */ (
        /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
      ),
    });
    const stop = await controller.start();
    const handler = handlers.get(Events.InteractionCreate);
    if (!handler) throw new Error("Handler de interações não registrado.");

    await handler({
      id: "transfer-2",
      isButton: () => false,
      isModalSubmit: () => false,
      isUserSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: "clube",
      options: {
        getSubcommand: () => "transferir-fundacao",
        getUser: (/** @type {string} */ name) => (name === "novo-fundador" ? { id: "101" } : null),
      },
      inGuild: () => true,
      guildId: "guild",
      channelId: "club-text-channel",
      member: { roles: ["pt"] },
      user: { id: "100" },
      deferReply: vi.fn(async () => undefined),
      editReply: vi.fn(async () => undefined),
      deferred: false,
      replied: false,
    });

    // 101 (já diretora) só precisa ganhar FUNDADOR; DIRETORIA ela já tinha.
    const nomineeMember = discordMembers.get("101");
    expect(nomineeMember?.roles.add).toHaveBeenCalledWith(
      ["founder-role", "board-role"],
      expect.any(String),
    );
    // 100 perde só FUNDADOR — continua diretor, então DIRETORIA não é retirada.
    const outgoingMember = discordMembers.get("100");
    expect(outgoingMember?.roles.remove).toHaveBeenCalledWith(["founder-role"], expect.any(String));

    stop();
  });
});

describe("provisionamento de clube usa as categorias compartilhadas (CLUBS 1..8)", () => {
  it("cria os canais de texto e voz numa categoria compartilhada, com permissões aplicadas só no canal (não na categoria)", async () => {
    const handlers = /** @type {Map<string, (...args: any[]) => any>} */ (new Map());
    const client = {
      user: { id: "bot" },
      channels: {
        // O fórum legado (reserva) é validado por assertDiscordSetup quando configurado; qualquer
        // outro id (provisionamento) não passa por client.channels.
        fetch: vi.fn(async (id) =>
          id === "forum"
            ? { type: ChannelType.GuildForum, permissionsFor: () => ({ has: () => true }) }
            : null,
        ),
      },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };

    /** @type {any[]} */
    const createdChannels = [];
    /** @param {any} options */
    function makeChannel(options) {
      const channel = {
        id: `channel-${createdChannels.length + 1}`,
        name: options.name,
        type: options.type,
        parentId: options.parent ?? null,
        permissionOverwrites: { set: vi.fn(async () => undefined) },
        setParent: vi.fn(async function setParent(parentId) {
          channel.parentId = parentId;
        }),
      };
      createdChannels.push(channel);
      return channel;
    }

    const founderMember = { roles: { add: vi.fn(async () => undefined) } };
    const guild = {
      id: "guild",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      roles: {
        everyone: { id: "everyone" },
        // Sem id: a busca de cargo por nome do provisionClub (retorna lista vazia). Com um dos três
        // cargos configurados: assertDiscordSetup valida que existem e são editáveis. Qualquer outro
        // id (o cargo próprio do clube): não encontrado, para o provisionClub criar um novo.
        fetch: vi.fn(async (id) => {
          if (!id) return [];
          if (["admin-role", "founder-role", "board-role"].includes(id)) return { editable: true };
          return null;
        }),
        create: vi.fn(async (options) => ({ id: "club-role", name: options.name })),
      },
      channels: {
        fetch: vi.fn(async (id) =>
          id ? (createdChannels.find((channel) => channel.id === id) ?? null) : createdChannels,
        ),
        create: vi.fn(async (options) => makeChannel(options)),
      },
      members: {
        me: { id: "bot", permissions: { has: () => true } },
        fetch: vi.fn(async () => founderMember),
      },
    };

    const club = {
      id: "club-1",
      name: "Fênix FC",
      colorHex: "#2986CC",
      approvedAt: new Date("2026-07-23T00:00:00.000Z"),
      discordRoleId: null,
      discordCategoryId: null,
      discordTextChannelId: null,
      discordVoiceChannelId: null,
      memberships: [
        { isFounder: true, isDirector: true, profile: { discordUserId: "100" } },
      ],
      creationRequest: null,
    };
    const saveProvisioningResource = vi.fn(async ({ resource, discordId }) => {
      Object.assign(club, { [resource]: discordId });
      return club;
    });
    const completeProvisioning = vi.fn(async () => ({ ...club, creationRequest: null }));
    const logger = /** @type {import("fastify").FastifyBaseLogger} */ (
      /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() })
    );
    const clubService = {
      expireCreationRequests: vi.fn(async () => []),
      listAwaitingConsentRequests: vi.fn(async () => []),
      listPendingAdminRequests: vi.fn(async () => []),
      listProvisioningClubs: vi.fn(async () => [club]),
      listDissolvingClubs: vi.fn(async () => []),
      expireBoardRemovalCases: vi.fn(async () => []),
      listOrphanedDepartedMemberships: vi.fn(async () => []),
      sweepClubRegularization: vi.fn(async () => []),
      saveProvisioningResource,
      completeProvisioning,
    };

    const controller = createClubController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: /** @type {import("./clubs.js").ClubConfig} */ (
        /** @type {unknown} */ ({
          enabled: true,
          creationForumId: "forum",
          adminChannelId: "admin-channel",
          adminRoleId: "admin-role",
          founderRoleId: "founder-role",
          boardRoleId: "board-role",
          portugueseRoleId: "pt",
          spanishRoleId: "es",
          categoryIds: ["cat-1", "cat-2"],
        })
      ),
      clubService: /** @type {ReturnType<typeof import("@sopo/core").createClubService>} */ (
        /** @type {unknown} */ (clubService)
      ),
      logger,
    });
    const stop = await controller.start();

    await vi.waitFor(() => expect(completeProvisioning).toHaveBeenCalled());

    const textChannel = createdChannels.find((channel) => channel.type === ChannelType.GuildText);
    const voiceChannel = createdChannels.find((channel) => channel.type === ChannelType.GuildVoice);
    expect(textChannel).toBeDefined();
    expect(voiceChannel).toBeDefined();
    // As duas categorias configuradas começam vazias — a primeira é escolhida (menos canais).
    expect(textChannel?.parentId).toBe("cat-1");
    expect(voiceChannel?.parentId).toBe("cat-1");
    // As permissões são passadas na própria criação do canal — nenhuma categoria foi criada nem
    // teve `permissionOverwrites.set` chamado (ela é compartilhada; só o canal leva o cargo do
    // clube).
    expect(guild.channels.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Chat-Fênix FC",
        type: ChannelType.GuildText,
        parent: "cat-1",
        permissionOverwrites: expect.any(Array),
      }),
    );
    expect(guild.channels.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Voz-Fênix FC",
        type: ChannelType.GuildVoice,
        parent: "cat-1",
        permissionOverwrites: expect.any(Array),
      }),
    );
    expect(guild.channels.create).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: ChannelType.GuildCategory }),
    );
    expect(founderMember.roles.add).toHaveBeenCalledWith(
      ["club-role", "board-role", "founder-role"],
      expect.any(String),
    );

    stop();
  });
});
