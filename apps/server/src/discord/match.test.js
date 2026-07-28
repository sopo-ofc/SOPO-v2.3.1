import { ChannelType, Events } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { createMatchController } from "./match.js";

/** Fábrica de um `matchService` falso: cada método é um `vi.fn` sobrescrevível por teste. */
function createFakeMatchService(overrides = {}) {
  return {
    cancelAllActiveQueues: vi.fn(async () => []),
    createQueue: vi.fn(async () => ({})),
    joinQueue: vi.fn(async () => ({})),
    leaveQueue: vi.fn(async () => ({ queue: {}, cancelledByCreator: false })),
    setGoalkeeper: vi.fn(async () => ({})),
    beginCheckIn: vi.fn(async () => ({})),
    confirmCheckIn: vi.fn(async () => ({})),
    beginTeamFormation: vi.fn(async () => ({})),
    pickTeam: vi.fn(async () => ({})),
    setRoomReady: vi.fn(async () => ({})),
    confirmReady: vi.fn(async () => ({})),
    startMatch: vi.fn(async () => ({})),
    openVoting: vi.fn(async () => ({})),
    castVote: vi.fn(async () => ({})),
    applyResult: vi.fn(async () => ({})),
    applyNoMajority: vi.fn(async () => ({})),
    cancelQueueById: vi.fn(async () => ({})),
    findQueueById: vi.fn(async () => null),
    findQueueByThreadId: vi.fn(async () => null),
    ...overrides,
  };
}

/** @param {{ matchService?: any, channels?: Map<string, any> }} [options] */
function createHarness({ matchService = createFakeMatchService(), channels = new Map() } = {}) {
  const handlers = new Map();
  const forum = { type: ChannelType.GuildForum, id: "forum-en" };
  channels.set("forum-en", forum);
  const client = {
    user: { id: "bot" },
    channels: { fetch: vi.fn(async (id) => channels.get(id) ?? null) },
    on: vi.fn((event, handler) => handlers.set(event, handler)),
    off: vi.fn(),
  };
  const guild = {
    id: "guild",
    roles: { everyone: { id: "everyone" } },
    channels: { create: vi.fn(async (options) => ({ id: `chan-${options.name}`, send: vi.fn() })) },
    // start() registra o comando /partida (1.15.20). fetch precisa devolver algo com .find.
    commands: {
      fetch: vi.fn(async () => []),
      create: vi.fn(async () => ({})),
      edit: vi.fn(async () => ({})),
    },
  };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const controller = createMatchController({
    client: /** @type {any} */ (client),
    guild: /** @type {any} */ (guild),
    config: { matchForumIds: ["forum-en"], matchesCategoryId: "cat-1", adminRoleId: "admin" },
    matchService,
    logger,
  });
  return { controller, handlers, client, guild, matchService, channels, forum };
}

describe("controlador de partidas no Discord", () => {
  it("publica o painel inicial num post /partida e rejeita título inválido", async () => {
    const { controller, handlers } = createHarness();
    const stop = await controller.start();
    const onThreadCreate = handlers.get(Events.ThreadCreate);
    expect(onThreadCreate).toBeTypeOf("function");

    const validThread = {
      guildId: "guild",
      parentId: "forum-en",
      name: " /Partida ",
      id: "thread-1",
      send: vi.fn(async () => undefined),
    };
    await onThreadCreate(validThread);
    expect(validThread.send).toHaveBeenCalledOnce();
    const setupPayload = validThread.send.mock.calls[0][0];
    expect(JSON.stringify(setupPayload)).toContain("Organizar partida");

    const invalidThread = {
      guildId: "guild",
      parentId: "forum-en",
      name: "vamos jogar",
      id: "thread-2",
      send: vi.fn(async () => undefined),
    };
    await onThreadCreate(invalidThread);
    expect(JSON.stringify(invalidThread.send.mock.calls[0][0])).toContain("inválido");

    stop();
  });

  it("ignora posts fora dos fóruns de partida vigiados", async () => {
    const { controller, handlers } = createHarness();
    const stop = await controller.start();
    const onThreadCreate = handlers.get(Events.ThreadCreate);
    const otherThread = {
      guildId: "guild",
      parentId: "outro-forum",
      name: "/partida",
      id: "thread-x",
      send: vi.fn(async () => undefined),
    };
    await onThreadCreate(otherThread);
    expect(otherThread.send).not.toHaveBeenCalled();
    stop();
  });

  it("cria a fila quando o dono do post escolhe tamanho e modo", async () => {
    const queue = {
      id: "q1",
      queueNumber: 1,
      teamSize: 5,
      mode: "MIX",
      state: "FILLING",
      creatorDiscordUserId: "user-1",
      participants: [{ discordUserId: "user-1", isGoalkeeper: false }],
      votes: [],
    };
    const channels = new Map([["thread-1", { ownerId: "user-1", type: ChannelType.PublicThread }]]);
    const matchService = createFakeMatchService({ createQueue: vi.fn(async () => queue) });
    const { controller, handlers } = createHarness({ matchService, channels });
    const stop = await controller.start();
    const onInteraction = handlers.get(Events.InteractionCreate);

    const message = { id: "panel-1", edit: vi.fn(async () => undefined) };
    const interaction = {
      isButton: () => true,
      inGuild: () => true,
      guildId: "guild",
      channelId: "thread-1",
      customId: "sopo:match:setup:5:MIX",
      user: { id: "user-1" },
      message,
      deferUpdate: vi.fn(async () => undefined),
      followUp: vi.fn(async () => undefined),
    };
    await onInteraction(interaction);

    expect(interaction.deferUpdate).toHaveBeenCalledOnce();
    expect(matchService.createQueue).toHaveBeenCalledWith(
      expect.objectContaining({ teamSize: 5, mode: "MIX", creatorDiscordUserId: "user-1", forumThreadId: "thread-1" }),
    );
    expect(message.edit).toHaveBeenCalledOnce();
    expect(JSON.stringify(message.edit.mock.calls[0][0])).toContain("QUEUE#001");
    stop();
  });

  it("impede que outra pessoa configure o post de quem o abriu", async () => {
    const channels = new Map([["thread-1", { ownerId: "user-1", type: ChannelType.PublicThread }]]);
    const matchService = createFakeMatchService();
    const { controller, handlers } = createHarness({ matchService, channels });
    const stop = await controller.start();
    const onInteraction = handlers.get(Events.InteractionCreate);

    const interaction = {
      isButton: () => true,
      inGuild: () => true,
      guildId: "guild",
      channelId: "thread-1",
      customId: "sopo:match:setup:6:NORMAL",
      user: { id: "intruder" },
      message: { id: "panel-1", edit: vi.fn() },
      deferUpdate: vi.fn(async () => undefined),
      followUp: vi.fn(async () => undefined),
    };
    await onInteraction(interaction);
    expect(matchService.createQueue).not.toHaveBeenCalled();
    expect(interaction.followUp).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("Só quem abriu") }),
    );
    stop();
  });

  it("cancela filas órfãs deixadas por um reinício ao iniciar (RF-PAR-012)", async () => {
    const orphan = {
      id: "q9",
      forumThreadId: "thread-9",
      teamAChannelId: null,
      teamBChannelId: null,
    };
    const matchService = createFakeMatchService({
      cancelAllActiveQueues: vi.fn(async () => [orphan]),
    });
    const channels = new Map([["thread-9", { send: vi.fn(async () => undefined) }]]);
    const { controller, client } = createHarness({ matchService, channels });
    const stop = await controller.start();
    expect(matchService.cancelAllActiveQueues).toHaveBeenCalledOnce();
    expect(client.channels.fetch).toHaveBeenCalledWith("thread-9");
    stop();
  });

  it("propaga um erro de partida como resposta efêmera sem quebrar o ouvinte", async () => {
    const { MatchError } = await import("@sopo/core");
    const matchService = createFakeMatchService({
      joinQueue: vi.fn(async () => {
        throw new MatchError("MATCH_FULL", "A fila já está cheia.", 409);
      }),
    });
    const { controller, handlers } = createHarness({ matchService });
    const stop = await controller.start();
    const onInteraction = handlers.get(Events.InteractionCreate);
    const interaction = {
      isButton: () => true,
      inGuild: () => true,
      guildId: "guild",
      channelId: "thread-1",
      customId: "sopo:match:join",
      user: { id: "user-2" },
      message: { id: "panel-1", edit: vi.fn() },
      deferUpdate: vi.fn(async () => undefined),
      followUp: vi.fn(async () => undefined),
    };
    await onInteraction(interaction);
    expect(interaction.followUp).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("cheia") }),
    );
    stop();
  });
});
