import { Events } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import {
  buildClubDetailPayload,
  buildClubRankingPage,
  buildClubRankingPagePayload,
  countClubRankingPages,
  countWaitlistPages,
  createClubRankingController,
  groupClubsByLeague,
  resolveClubRankingEphemeralReplyKey,
  scheduleInteractionReplyDeletion,
} from "./club-ranking.js";

/** @param {{ id: string, name?: string | null, league: string, clubPoints: number, memberships?: any[] }} overrides */
function makeClub(overrides) {
  return {
    id: overrides.id,
    name: overrides.name ?? `Club ${overrides.id}`,
    league: overrides.league,
    clubPoints: overrides.clubPoints,
    approvedAt: new Date("2026-01-01T00:00:00.000Z"),
    memberships: overrides.memberships ?? [
      {
        isFounder: true,
        isDirector: false,
        profile: { displayName: "Founder", discordUserId: `founder-${overrides.id}` },
      },
      {
        isFounder: false,
        isDirector: true,
        profile: { displayName: "Director One", discordUserId: `director-${overrides.id}-1` },
      },
    ],
  };
}

describe("painel de ranking de clubes no Discord", () => {
  it("agrupa clubes pela liga correta, inclusive na lista de espera", () => {
    const clubs = [
      makeClub({ id: "a1", league: "LEAGUE_A", clubPoints: 100 }),
      makeClub({ id: "b1", league: "LEAGUE_B", clubPoints: 90 }),
      makeClub({ id: "w1", league: "WAITING_LEAGUE_D", clubPoints: 10 }),
      makeClub({ id: "w2", league: "WAITING_LEAGUE_D", clubPoints: 5 }),
    ];
    const grouped = groupClubsByLeague(clubs);
    expect(grouped.LEAGUE_A.map((club) => club.id)).toEqual(["a1"]);
    expect(grouped.LEAGUE_B.map((club) => club.id)).toEqual(["b1"]);
    expect(grouped.LEAGUE_C).toEqual([]);
    expect(grouped.LEAGUE_D).toEqual([]);
    expect(grouped.WAITING_LEAGUE_D.map((club) => club.id)).toEqual(["w1", "w2"]);
  });

  it("mostra um estado vazio trilíngue em vez de falhar quando a liga não tem clubes", async () => {
    const pageData = buildClubRankingPage([], 2); // LEAGUE_B, sem clubes
    expect(pageData.kind).toBe("league");
    expect(pageData.league).toBe("LEAGUE_B");
    expect(pageData.items).toEqual([]);

    // O placar em si (incluindo o estado vazio) é uma imagem gerada, no mesmo formato do Score
    // Mundial de jogadores — o teste confirma a estrutura do payload (embed com imagem anexada),
    // não o texto renderizado dentro do cartão.
    const payload = await buildClubRankingPagePayload(pageData);
    const embed = payload.embeds[0];
    // 1.15.20: título do painel só em inglês (chrome de painel) — antes trazia os 3 idiomas na linha.
    expect(embed?.title).toBe("🏆 Club Ranking");
    expect(embed?.image?.url).toBe("attachment://sopo-ranking-clubes-pagina-2.png");
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0]?.name).toBe("sopo-ranking-clubes-pagina-2.png");
    // Estado vazio não deve oferecer o seletor de consulta (nenhum clube para escolher).
    expect(payload.components).toHaveLength(1);
  });

  it("divide a lista de espera em grupos de 10 e calcula o total de páginas corretamente", () => {
    expect(countWaitlistPages(0)).toBe(1);
    expect(countWaitlistPages(10)).toBe(1);
    expect(countWaitlistPages(11)).toBe(2);
    expect(countWaitlistPages(25)).toBe(3);
    expect(countClubRankingPages(0)).toBe(5); // 4 ligas fixas + 1 página vazia de espera
    expect(countClubRankingPages(25)).toBe(7); // 4 ligas fixas + 3 páginas de espera

    const waitlistClubs = Array.from({ length: 12 }, (_, index) =>
      makeClub({ id: `w${index}`, league: "WAITING_LEAGUE_D", clubPoints: 12 - index }),
    );
    const firstWaitlistPage = buildClubRankingPage(waitlistClubs, 5);
    expect(firstWaitlistPage.kind).toBe("waitlist");
    expect(firstWaitlistPage.items).toHaveLength(10);
    expect(firstWaitlistPage.waitlistPage).toBe(1);
    expect(firstWaitlistPage.waitlistTotalPages).toBe(2);

    const secondWaitlistPage = buildClubRankingPage(waitlistClubs, 6);
    expect(secondWaitlistPage.items).toHaveLength(2);
    expect(secondWaitlistPage.waitlistPage).toBe(2);
    expect(secondWaitlistPage.waitlistStartRank).toBe(11);
  });

  it("desabilita os botões de navegação no início e no fim da paginação", async () => {
    const waitlistClubs = Array.from({ length: 12 }, (_, index) =>
      makeClub({ id: `w${index}`, league: "WAITING_LEAGUE_D", clubPoints: 12 - index }),
    );

    const firstPage = await buildClubRankingPagePayload(buildClubRankingPage(waitlistClubs, 1));
    const firstPageNav = firstPage.components[0].components;
    expect(firstPageNav[0].disabled).toBe(true); // first
    expect(firstPageNav[1].disabled).toBe(true); // previous
    expect(firstPageNav[3].disabled).toBe(false); // next
    expect(firstPageNav[4].disabled).toBe(false); // last

    const lastPageData = buildClubRankingPage(waitlistClubs, 999); // clamps ao último
    const lastPage = await buildClubRankingPagePayload(lastPageData);
    const lastPageNav = lastPage.components[0].components;
    expect(lastPageNav[0].disabled).toBe(false); // first
    expect(lastPageNav[1].disabled).toBe(false); // previous
    expect(lastPageNav[3].disabled).toBe(true); // next
    expect(lastPageNav[4].disabled).toBe(true); // last
  });

  it("renderiza o histórico de fechamentos mensais quando presente e o aviso trilíngue quando vazio", () => {
    const club = makeClub({ id: "c1", league: "LEAGUE_A", clubPoints: 42 });

    const emptyPayload = buildClubDetailPayload(club, []);
    const emptyHistoryField = emptyPayload.embeds[0].fields.find((field) =>
      field.name.includes("Monthly History"),
    );
    expect(emptyHistoryField?.value).toContain("No history yet.");
    expect(emptyHistoryField?.value).toContain("Ainda não há histórico.");
    expect(emptyHistoryField?.value).toContain("Todavía no hay historial.");

    const closings = [
      {
        closingMonth: "2026-06",
        leagueBefore: "LEAGUE_B",
        leagueAfter: "LEAGUE_A",
        movement: "PROMOTED",
        pointsFinal: 30,
        positionInLeague: 1,
        titles: 0,
        matchWins: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        tieBreakNote: null,
      },
    ];
    const filledPayload = buildClubDetailPayload(club, closings);
    const filledHistoryField = filledPayload.embeds[0].fields.find((field) =>
      field.name.includes("Monthly History"),
    );
    expect(filledHistoryField?.value).toContain("2026-06");
    expect(filledHistoryField?.value).toContain("LEAGUE_B");
    expect(filledHistoryField?.value).toContain("LEAGUE_A");
    expect(filledHistoryField?.value).toContain("PROMOTED");
    expect(filledHistoryField?.value).not.toContain("No history yet.");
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
    const fixedPanelMessage = { id: "fixed-panel-message", flags: { has: () => false } };
    const first = /** @type {import("discord.js").RepliableInteraction} */ (
      /** @type {unknown} */ ({
        id: "interaction-a",
        isButton: () => true,
        customId: "sopo:club-ranking:page:first:1",
        message: fixedPanelMessage,
      })
    );
    const second = /** @type {import("discord.js").RepliableInteraction} */ (
      /** @type {unknown} */ ({
        id: "interaction-b",
        isButton: () => true,
        customId: "sopo:club-ranking:page:next:2",
        message: fixedPanelMessage,
      })
    );
    expect(resolveClubRankingEphemeralReplyKey(first)).toBe("interaction-a");
    expect(resolveClubRankingEphemeralReplyKey(second)).toBe("interaction-b");
  });

  it("recria (sem duplicar) o painel quando a mensagem salva não existe mais no canal", async () => {
    const handlers = /** @type {Map<string, (...args: unknown[]) => unknown>} */ (new Map());
    const sentMessages = [];
    const channel = {
      isTextBased: () => true,
      send: vi.fn(async (payload) => {
        const message = { id: `message-${sentMessages.length + 1}`, payload };
        sentMessages.push(message);
        return message;
      }),
      messages: {
        fetch: vi.fn(async () => {
          throw Object.assign(new Error("Unknown Message"), { code: 10_008 });
        }),
      },
    };
    const client = {
      channels: { fetch: vi.fn(async () => channel) },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const guild = { id: "guild-1", members: { fetch: vi.fn() } };

    /** @type {{ guildId: string, channelId: string, messageId: string } | null} */
    let savedPanel = { guildId: "guild-1", channelId: "club-ranking-channel", messageId: "stale-message" };
    const leagueService = {
      listActiveClubsForRanking: vi.fn(async () => []),
      listMonthlyClosingsForClub: vi.fn(async () => []),
      getRankingPanel: vi.fn(async () => savedPanel),
      saveRankingPanel: vi.fn(async (input) => {
        savedPanel = {
          guildId: input.guildId,
          channelId: input.channelId,
          messageId: input.messageId,
        };
        return savedPanel;
      }),
    };
    const logger = { warn: vi.fn(), error: vi.fn() };

    const controller = createClubRankingController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: { channelId: "club-ranking-channel" },
      leagueService: /** @type {any} */ (leagueService),
      logger: /** @type {import("fastify").FastifyBaseLogger} */ (/** @type {unknown} */ (logger)),
    });

    const stop = await controller.start();
    // `start()` já publica o painel (uma vez, apagando o antigo salvo se conseguir buscá-lo — o
    // que falha aqui, então o painel salvo permanece o "stale-message" até a recriação abaixo).
    expect(channel.send).toHaveBeenCalledTimes(1);
    expect(leagueService.saveRankingPanel).toHaveBeenCalledWith(
      expect.objectContaining({ recovered: false }),
    );

    // Simula a exclusão da mensagem salva (agora aquela publicada por `start()`), disparando o
    // ouvinte de `messageDelete` que deve recriar o painel em vez de duplicá-lo.
    const messageDeleteHandler = handlers.get(Events.MessageDelete);
    if (!messageDeleteHandler) throw new Error("Handler de exclusão de mensagens não registrado.");
    savedPanel = { guildId: "guild-1", channelId: "club-ranking-channel", messageId: sentMessages[0].id };
    await messageDeleteHandler({ guildId: "guild-1", channelId: "club-ranking-channel", id: sentMessages[0].id });

    await vi.waitFor(() => expect(channel.send).toHaveBeenCalledTimes(2));
    expect(leagueService.saveRankingPanel).toHaveBeenLastCalledWith(
      expect.objectContaining({ recovered: true }),
    );
    // Só uma mensagem por vez deve existir de fato: a recriação usa `send` (edit falhou porque a
    // mensagem some), nunca dois `send` concorrentes para o mesmo estado.
    expect(channel.send).toHaveBeenCalledTimes(2);

    stop();
  });

  it("mostra o detalhe do clube ao selecionar no menu de consulta e trata clube removido", async () => {
    const handlers = /** @type {Map<string, (...args: unknown[]) => unknown>} */ (new Map());
    const channel = {
      isTextBased: () => true,
      send: vi.fn(async () => ({ id: "panel-message" })),
    };
    const client = {
      channels: { fetch: vi.fn(async () => channel) },
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      off: vi.fn(),
    };
    const guild = { id: "guild-1", members: { fetch: vi.fn() } };
    const club = makeClub({ id: "club-1", league: "LEAGUE_A", clubPoints: 77 });
    const leagueService = {
      listActiveClubsForRanking: vi.fn(async () => [club]),
      listMonthlyClosingsForClub: vi.fn(async () => []),
      getRankingPanel: vi.fn(async () => null),
      saveRankingPanel: vi.fn(async () => undefined),
    };
    const logger = { warn: vi.fn(), error: vi.fn() };

    const controller = createClubRankingController({
      client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
      guild: /** @type {import("discord.js").Guild} */ (/** @type {unknown} */ (guild)),
      config: { channelId: "club-ranking-channel" },
      leagueService: /** @type {any} */ (leagueService),
      logger: /** @type {import("fastify").FastifyBaseLogger} */ (/** @type {unknown} */ (logger)),
    });
    const stop = await controller.start();
    const handler = handlers.get(Events.InteractionCreate);
    if (!handler) throw new Error("Handler de interações não registrado.");

    const editReply = vi.fn(async () => undefined);
    await handler({
      id: "select-1",
      channelId: "club-ranking-channel",
      isButton: () => false,
      isStringSelectMenu: () => true,
      customId: "sopo:club-ranking:lookup",
      values: ["club-1"],
      inGuild: () => true,
      guildId: guild.id,
      guild,
      user: { id: "user-1" },
      deferReply: vi.fn(async () => undefined),
      editReply,
      deferred: false,
      replied: false,
    });
    expect(editReply).toHaveBeenCalledOnce();
    const detailPayload = editReply.mock.calls[0][0];
    expect(detailPayload.embeds[0].title).toContain("Club club-1");

    const missingEditReply = vi.fn(async () => undefined);
    await handler({
      id: "select-2",
      channelId: "club-ranking-channel",
      isButton: () => false,
      isStringSelectMenu: () => true,
      customId: "sopo:club-ranking:lookup",
      values: ["does-not-exist"],
      inGuild: () => true,
      guildId: guild.id,
      guild,
      user: { id: "user-2" },
      deferReply: vi.fn(async () => undefined),
      editReply: missingEditReply,
      deferred: false,
      replied: false,
    });
    expect(missingEditReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("no longer available") }),
    );

    stop();
  });
});
