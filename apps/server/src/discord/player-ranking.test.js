import { Events } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import {
  buildFixedRankingPayload,
  createPlayerRankingController,
  resolveEphemeralReplyKey,
  resolveInteractionLocale,
  resolveMemberLocale,
  scheduleInteractionReplyDeletion,
} from "./player-ranking.js";

describe("painel de jogadores no Discord", () => {
  it("publica inglês, português e espanhol na mesma mensagem fixa (painel público, sem cargo único)", async () => {
    const payload = await buildFixedRankingPayload({
      page: 1,
      pageSize: 10,
      totalItems: 0,
      totalPages: 1,
      generatedAt: "2026-07-22T00:00:00.000Z",
      items: [],
    });
    const embed = payload.embeds[0];
    expect(embed?.title).toContain("World Score");
    expect(embed?.title).toContain("Score Mundial");
    expect(embed?.title).toContain("Clasificación Mundial");
    expect(embed?.description).toContain("official player ranking");
    expect(embed?.description).toContain("Ranking oficial");
    expect(embed?.description).toContain("Clasificación oficial");
    expect(embed?.image?.url).toBe("attachment://sopo-score-mundial.png");
    expect(payload.components).toHaveLength(2);
    expect(payload.files[0]?.name).toBe("sopo-score-mundial.png");
    const navigationIds = payload.components[1]?.components.flatMap((component) =>
      "custom_id" in component ? [component.custom_id] : [],
    );
    expect(navigationIds).toHaveLength(5);
    expect(new Set(navigationIds).size).toBe(5);
  });

  it("usa espanhol somente quando o membro tem apenas esse cargo", () => {
    const config = {
      enabled: true,
      channelId: "channel",
      positionRoleIds: {},
      portugueseRoleId: "pt",
      spanishRoleId: "es",
      englishRoleId: "en",
    };
    const member = {
      roles: { cache: { has: (/** @type {string} */ roleId) => roleId === "es" } },
    };
    expect(
      resolveMemberLocale(
        /** @type {import("discord.js").GuildMember} */ (/** @type {unknown} */ (member)),
        /** @type {import("./player-ranking.js").RankingConfig} */ (config),
      ),
    ).toBe("es-ES");
  });

  it("prioriza português quando o membro tem português e espanhol (dois cargos)", () => {
    const config = {
      enabled: true,
      channelId: "channel",
      positionRoleIds: {},
      portugueseRoleId: "pt",
      spanishRoleId: "es",
      englishRoleId: "en",
    };
    const member = {
      roles: {
        cache: { has: (/** @type {string} */ roleId) => roleId === "pt" || roleId === "es" },
      },
    };
    expect(
      resolveMemberLocale(
        /** @type {import("discord.js").GuildMember} */ (/** @type {unknown} */ (member)),
        /** @type {import("./player-ranking.js").RankingConfig} */ (config),
      ),
    ).toBe("pt-BR");
  });

  it("usa inglês quando o membro tem os três cargos de idioma", () => {
    const config = {
      enabled: true,
      channelId: "channel",
      positionRoleIds: {},
      portugueseRoleId: "pt",
      spanishRoleId: "es",
      englishRoleId: "en",
    };
    const member = { roles: { cache: { has: () => true } } };
    expect(
      resolveMemberLocale(
        /** @type {import("discord.js").GuildMember} */ (/** @type {unknown} */ (member)),
        /** @type {import("./player-ranking.js").RankingConfig} */ (config),
      ),
    ).toBe("en-US");
  });

  it("usa inglês como padrão quando o membro não tem nenhum dos três cargos", () => {
    const config = {
      enabled: true,
      channelId: "channel",
      positionRoleIds: {},
      portugueseRoleId: "pt",
      spanishRoleId: "es",
      englishRoleId: "en",
    };
    const member = { roles: { cache: { has: () => false } } };
    expect(
      resolveMemberLocale(
        /** @type {import("discord.js").GuildMember} */ (/** @type {unknown} */ (member)),
        /** @type {import("./player-ranking.js").RankingConfig} */ (config),
      ),
    ).toBe("en-US");
  });

  it("resolve o idioma da interação sem buscar o membro pela API", () => {
    const interaction = { member: { roles: ["es"] } };
    expect(
      resolveInteractionLocale(
        /** @type {import("discord.js").Interaction} */ (/** @type {unknown} */ (interaction)),
        /** @type {import("./player-ranking.js").RankingConfig} */ ({
          enabled: true,
          channelId: "channel",
          positionRoleIds: {},
          portugueseRoleId: "pt",
          spanishRoleId: "es",
          englishRoleId: "en",
        }),
      ),
    ).toBe("es-ES");
  });

  it("apaga uma resposta privada depois de um minuto", async () => {
    vi.useFakeTimers();
    try {
      const deleteReply = vi.fn(async () => undefined);
      scheduleInteractionReplyDeletion(
        /** @type {import("discord.js").RepliableInteraction} */ (
          /** @type {unknown} */ ({ deleteReply })
        ),
      );
      await vi.advanceTimersByTimeAsync(59_999);
      expect(deleteReply).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(deleteReply).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("não reutiliza a chave da mensagem fixa pública entre respostas privadas de pessoas diferentes", () => {
    // Duas pessoas clicando na paginação do painel PÚBLICO fixo criam, cada uma, uma resposta
    // efêmera NOVA e distinta — mas ambas apontam para a MESMA `interaction.message` (o painel
    // fixo). Se a chave fosse `interaction.message.id`, a segunda pessoa cancelaria por engano o
    // apagamento agendado da resposta da primeira.
    const fixedPanelMessage = { id: "fixed-panel-message", flags: { has: () => false } };
    const first = /** @type {import("discord.js").RepliableInteraction} */ (
      /** @type {unknown} */ ({
        id: "interaction-a",
        isButton: () => true,
        customId: "sopo:ranking:page:first:1",
        message: fixedPanelMessage,
      })
    );
    const second = /** @type {import("discord.js").RepliableInteraction} */ (
      /** @type {unknown} */ ({
        id: "interaction-b",
        isButton: () => true,
        customId: "sopo:ranking:page:next:2",
        message: fixedPanelMessage,
      })
    );
    expect(resolveEphemeralReplyKey(first)).toBe("interaction-a");
    expect(resolveEphemeralReplyKey(second)).toBe("interaction-b");
    expect(resolveEphemeralReplyKey(first)).not.toBe(resolveEphemeralReplyKey(second));
  });

  it("reutiliza a chave da própria mensagem privada ao paginar a mensagem efêmera já existente", () => {
    // Clicar de novo na paginação da PRÓPRIA resposta privada anterior deve reiniciar o mesmo
    // prazo, então a chave precisa continuar sendo a mesma mensagem.
    const ownEphemeralMessage = { id: "own-ephemeral-message", flags: { has: () => true } };
    const firstClick = /** @type {import("discord.js").RepliableInteraction} */ (
      /** @type {unknown} */ ({
        id: "interaction-c",
        isButton: () => true,
        customId: "sopo:ranking:page:next:2",
        message: ownEphemeralMessage,
      })
    );
    const secondClick = /** @type {import("discord.js").RepliableInteraction} */ (
      /** @type {unknown} */ ({
        id: "interaction-d",
        isButton: () => true,
        customId: "sopo:ranking:page:next:3",
        message: ownEphemeralMessage,
      })
    );
    expect(resolveEphemeralReplyKey(firstClick)).toBe("own-ephemeral-message");
    expect(resolveEphemeralReplyKey(secondClick)).toBe("own-ephemeral-message");
  });

  it("chaveia por interação um comando de barra ou o primeiro clique num botão de perfil", () => {
    const commandInteraction = /** @type {import("discord.js").RepliableInteraction} */ (
      /** @type {unknown} */ ({
        id: "interaction-e",
        isButton: () => false,
        customId: undefined,
      })
    );
    const profileButtonInteraction = /** @type {import("discord.js").RepliableInteraction} */ (
      /** @type {unknown} */ ({
        id: "interaction-f",
        isButton: () => true,
        customId: "sopo:profile:my-score",
      })
    );
    expect(resolveEphemeralReplyKey(commandInteraction)).toBe("interaction-e");
    expect(resolveEphemeralReplyKey(profileButtonInteraction)).toBe("interaction-f");
  });

  it("confirma o clique antes de consultar e renderizar o perfil", async () => {
    const handlers = /** @type {Map<string, (...args: unknown[]) => unknown>} */ (new Map());
    const channel = {
      isTextBased: () => true,
      send: vi.fn(async () => ({ id: "ranking-message" })),
    };
    const client = {
      channels: { fetch: vi.fn(async () => channel) },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const member = { roles: { cache: { has: () => false } } };
    const guild = {
      id: "guild-1",
      commands: {
        fetch: vi.fn(async () => ({ find: () => null })),
        create: vi.fn(async () => undefined),
      },
      members: { fetch: vi.fn(async () => member) },
    };
    const ranking = {
      page: 1,
      pageSize: 10,
      totalItems: 0,
      totalPages: 1,
      generatedAt: "2026-07-22T00:00:00.000Z",
      items: [],
    };
    const profile = {
      id: "player-1",
      rankingPosition: 1,
      discordUserId: "user-1",
      displayName: "Nina",
      position: { id: "GOALKEEPER", namePt: "Goleiro", nameEs: "Portero", nameEn: "Goalkeeper" },
      mmr: 500,
      rank: {
        id: "AMATEUR",
        minimumMmr: 0,
        namePt: "Amador",
        nameEs: "Aficionado",
        nameEn: "Amateur",
      },
      wins: 0,
      losses: 0,
      winRate: 0,
      rankingVisible: true,
      lastCompletedMatchAt: null,
      createdAt: "2026-07-22T00:00:00.000Z",
    };
    const getProfile = vi.fn(async () => profile);
    const controller = createPlayerRankingController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: {
        enabled: true,
        channelId: "ranking-channel",
        positionRoleIds: {
          GOALKEEPER: undefined,
          DEFENDER: undefined,
          MIDFIELDER: undefined,
          FORWARD: undefined,
        },
        portugueseRoleId: "pt",
        spanishRoleId: "es",
        englishRoleId: "en",
      },
      playerService: /** @type {ReturnType<typeof import("@sopo/core").createPlayerService>} */ (
        /** @type {unknown} */ ({ listRanking: vi.fn(async () => ranking), getProfile })
      ),
      playerRepository: {
        getRankingPanel: vi.fn(async () => null),
        saveRankingPanel: vi.fn(async () => undefined),
      },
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
      isButton: () => true,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      inGuild: () => true,
      guildId: guild.id,
      guild,
      user: { id: "user-1" },
      customId: "sopo:profile:my-score",
      deferReply,
      editReply,
      deferred: false,
      replied: false,
    });

    expect(deferReply).toHaveBeenCalledOnce();
    expect(editReply).toHaveBeenCalledOnce();
    const deferOrder = deferReply.mock.invocationCallOrder[0];
    const profileOrder = getProfile.mock.invocationCallOrder[0];
    if (deferOrder === undefined || profileOrder === undefined) {
      throw new Error("A ordem das chamadas não foi registrada.");
    }
    expect(deferOrder).toBeLessThan(profileOrder);

    /** @type {(() => void) | undefined} */
    let completeSlowProfile;
    getProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          completeSlowProfile = () => resolve(profile);
        }),
    );
    const slowEditReply = vi.fn(async () => undefined);
    const slowInteraction = handler({
      id: "slow-interaction",
      isButton: () => true,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      inGuild: () => true,
      guildId: guild.id,
      guild,
      user: { id: "user-2" },
      customId: "sopo:profile:my-score",
      deferReply: vi.fn(async () => undefined),
      editReply: slowEditReply,
      deferred: false,
      replied: false,
    });
    await vi.waitFor(() => expect(getProfile).toHaveBeenCalledTimes(2));

    const repeatedEdits = Array.from({ length: 8 }, () => vi.fn(async () => undefined));
    await Promise.all(
      repeatedEdits.map((repeatedEdit, index) =>
        handler({
          id: `repeated-interaction-${index}`,
          isButton: () => true,
          isStringSelectMenu: () => false,
          isChatInputCommand: () => false,
          inGuild: () => true,
          guildId: guild.id,
          guild,
          user: { id: "user-2" },
          customId: "sopo:profile:my-score",
          deferReply: vi.fn(async () => undefined),
          editReply: repeatedEdit,
          deferred: false,
          replied: false,
        }),
      ),
    );
    // Sem nenhum dos três cargos de idioma configurados nos mocks acima, o idioma resolvido é o
    // padrão atual (inglês) — ver "system.operationInProgress" em packages/i18n.
    for (const repeatedEdit of repeatedEdits) {
      expect(repeatedEdit).toHaveBeenCalledWith(
        expect.objectContaining({ content: expect.stringContaining("previous operation") }),
      );
    }
    completeSlowProfile?.();
    await slowInteraction;
    expect(slowEditReply).toHaveBeenCalledOnce();

    const expiredError = Object.assign(new Error("Unknown Interaction"), { code: 10_062 });
    const expiredReply = vi.fn(async () => Promise.reject(expiredError));
    await expect(
      handler({
        id: "expired-interaction",
        isButton: () => true,
        isStringSelectMenu: () => false,
        isChatInputCommand: () => false,
        inGuild: () => true,
        guildId: guild.id,
        guild,
        user: { id: "user-1" },
        customId: "sopo:profile:my-score",
        deferReply: vi.fn(async () => Promise.reject(expiredError)),
        reply: expiredReply,
        deferred: false,
        replied: false,
      }),
    ).resolves.toBeUndefined();
    expect(expiredReply).toHaveBeenCalledOnce();

    const staleEditReply = vi.fn(async () => undefined);
    await handler({
      id: "stale-interaction",
      isButton: () => true,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      inGuild: () => true,
      guildId: guild.id,
      guild,
      user: { id: "user-1" },
      customId: "sopo:profile:old-action",
      deferReply: vi.fn(async () => undefined),
      editReply: staleEditReply,
      deferred: false,
      replied: false,
    });
    expect(staleEditReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("earlier version") }),
    );

    // Um comando de barra de outro módulo (ex.: `/clube`) não deve receber nenhuma resposta
    // deste controlador; caso contrário, o módulo dono do comando nunca conseguiria responder.
    const foreignCommandReply = vi.fn(async () => undefined);
    await handler({
      id: "foreign-command-interaction",
      isButton: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: "clube",
      inGuild: () => true,
      guildId: guild.id,
      guild,
      user: { id: "user-1" },
      reply: foreignCommandReply,
      deferReply: vi.fn(async () => undefined),
      deferred: false,
      replied: false,
    });
    expect(foreignCommandReply).not.toHaveBeenCalled();

    // Já um `/jogador` com uma subopção que este módulo não reconhece (cache desatualizado do
    // cliente Discord) precisa da resposta de "versão anterior", senão a interação expira.
    const staleJogadorReply = vi.fn(async () => undefined);
    await handler({
      id: "stale-jogador-interaction",
      isButton: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: "jogador",
      options: { getSubcommand: () => "antiga" },
      inGuild: () => true,
      guildId: guild.id,
      guild,
      user: { id: "user-1" },
      reply: staleJogadorReply,
      deferReply: vi.fn(async () => undefined),
      deferred: false,
      replied: false,
    });
    expect(staleJogadorReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("earlier version") }),
    );

    const messageCreateHandler = handlers.get(Events.MessageCreate);
    if (!messageCreateHandler) throw new Error("Handler de novas mensagens não registrado.");
    await messageCreateHandler({
      guildId: guild.id,
      channelId: "ranking-channel",
      author: { id: "another-user" },
    });
    await vi.waitFor(() => expect(channel.send).toHaveBeenCalledTimes(2), { timeout: 1_000 });
    stop();
  });

  it("reagenda a exclusão pelo id real da mensagem para o clique seguinte reiniciar o mesmo prazo", async () => {
    // Reproduz a transição do primeiro para o segundo clique de paginação: o primeiro clique
    // parte do painel PÚBLICO fixo (cria uma resposta efêmera nova) e o segundo clique acontece
    // na própria resposta efêmera recém-criada. Sem o reagendamento pelo id real da mensagem, os
    // dois cliques ficam com cronômetros independentes e o primeiro pode apagar a mensagem
    // debaixo do usuário mesmo depois de ele ter acabado de interagir com ela de novo.
    vi.useFakeTimers();
    try {
      const handlers = /** @type {Map<string, (...args: unknown[]) => unknown>} */ (new Map());
      const channel = { isTextBased: () => true, send: vi.fn(async () => ({ id: "ranking-message" })) };
      const client = {
        channels: { fetch: vi.fn(async () => channel) },
        on: vi.fn((event, handler) => handlers.set(event, handler)),
        off: vi.fn(),
      };
      const guild = {
        id: "guild-1",
        commands: {
          fetch: vi.fn(async () => ({ find: () => null })),
          create: vi.fn(async () => undefined),
        },
        members: { fetch: vi.fn(async () => ({ roles: { cache: { has: () => false } } })) },
      };
      const ranking = {
        page: 1,
        pageSize: 10,
        totalItems: 0,
        totalPages: 1,
        generatedAt: "2026-07-22T00:00:00.000Z",
        items: [],
      };
      const controller = createPlayerRankingController({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
        config: {
          enabled: true,
          channelId: "ranking-channel",
          positionRoleIds: {
            GOALKEEPER: undefined,
            DEFENDER: undefined,
            MIDFIELDER: undefined,
            FORWARD: undefined,
          },
          portugueseRoleId: "pt",
          spanishRoleId: "es",
          englishRoleId: "en",
        },
        playerService: /** @type {ReturnType<typeof import("@sopo/core").createPlayerService>} */ (
          /** @type {unknown} */ ({ listRanking: vi.fn(async () => ranking) })
        ),
        playerRepository: {
          getRankingPanel: vi.fn(async () => null),
          saveRankingPanel: vi.fn(async () => undefined),
        },
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
        ),
      });
      await controller.start();
      const handler = handlers.get(Events.InteractionCreate);
      if (!handler) throw new Error("Handler de interações não registrado.");

      const firstClickDeleteReply = vi.fn(async () => undefined);
      await handler({
        id: "click-1",
        channelId: "ranking-channel",
        isButton: () => true,
        isStringSelectMenu: () => false,
        isChatInputCommand: () => false,
        inGuild: () => true,
        guildId: guild.id,
        guild,
        user: { id: "user-1" },
        customId: "sopo:ranking:page:next:1",
        message: { id: "fixed-panel-message", flags: { has: () => false } },
        deferReply: vi.fn(async () => undefined),
        editReply: vi.fn(async () => ({ id: "eph-message-1" })),
        deleteReply: firstClickDeleteReply,
        deferred: false,
        replied: false,
      });

      await vi.advanceTimersByTimeAsync(50_000);

      const secondClickDeleteReply = vi.fn(async () => undefined);
      await handler({
        id: "click-2",
        channelId: "ranking-channel",
        isButton: () => true,
        isStringSelectMenu: () => false,
        isChatInputCommand: () => false,
        inGuild: () => true,
        guildId: guild.id,
        guild,
        user: { id: "user-1" },
        customId: "sopo:ranking:page:next:2",
        message: { id: "eph-message-1", flags: { has: () => true } },
        deferUpdate: vi.fn(async () => undefined),
        editReply: vi.fn(async () => ({ id: "eph-message-1" })),
        deleteReply: secondClickDeleteReply,
        deferred: false,
        replied: false,
      });

      // 60s depois do PRIMEIRO clique: sem o reagendamento, o cronômetro antigo do primeiro
      // clique dispararia agora, apagando a mensagem que o segundo clique acabou de atualizar.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(firstClickDeleteReply).not.toHaveBeenCalled();
      expect(secondClickDeleteReply).not.toHaveBeenCalled();

      // 60s depois do SEGUNDO clique: o prazo reiniciado deve disparar agora, e só pelo lado do
      // segundo clique.
      await vi.advanceTimersByTimeAsync(50_001);
      expect(secondClickDeleteReply).toHaveBeenCalledOnce();
      expect(firstClickDeleteReply).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
