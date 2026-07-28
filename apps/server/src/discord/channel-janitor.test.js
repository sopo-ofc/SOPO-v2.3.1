import { describe, expect, it, vi } from "vitest";
import {
  BULK_DELETE_MAX_AGE_MS,
  createChannelJanitor,
  isBulkDeletable,
  partitionMessagesForDeletion,
} from "./channel-janitor.js";

/** @param {string} id @param {number} createdTimestamp */
function fakeMessage(id, createdTimestamp, overrides = {}) {
  return { id, createdTimestamp, delete: vi.fn(async () => undefined), ...overrides };
}

function createDeferred() {
  /** @type {(value: any) => void} */
  let resolve = () => {};
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/**
 * @param {{
 *   channelId?: string,
 *   messages: Array<ReturnType<typeof fakeMessage>>,
 *   bulkDelete?: ReturnType<typeof vi.fn>,
 * }} options
 */
function buildFakeChannel({ channelId = "channel-1", messages, bulkDelete }) {
  // Cada teste usa menos de 100 mensagens, então o zelador de canais para de paginar depois do
  // primeiro lote (ver a checagem `messages.length < FETCH_BATCH_SIZE` em `channel-janitor.js`);
  // por isso um único retorno fixo já é suficiente, sem precisar simular uma segunda página vazia.
  const fetch = vi.fn(async () => new Map(messages.map((message) => [message.id, message])));
  return {
    id: channelId,
    bulkDelete: bulkDelete ?? vi.fn(async (toDelete) => new Map(toDelete.map((m) => [m.id, m]))),
    messages: { fetch },
  };
}

describe("zelador de canais no Discord (channel-janitor)", () => {
  it("isBulkDeletable retorna verdadeiro só para mensagens com menos de 14 dias", () => {
    const now = Date.now();
    expect(isBulkDeletable(fakeMessage("a", now - 1_000), now)).toBe(true);
    expect(isBulkDeletable(fakeMessage("b", now - (BULK_DELETE_MAX_AGE_MS - 1)), now)).toBe(true);
    expect(isBulkDeletable(fakeMessage("c", now - BULK_DELETE_MAX_AGE_MS), now)).toBe(false);
    expect(isBulkDeletable(fakeMessage("d", now - (BULK_DELETE_MAX_AGE_MS + 1_000)), now)).toBe(
      false,
    );
  });

  it("partitionMessagesForDeletion nunca inclui a mensagem do painel, seja ela a mais nova ou a mais antiga", () => {
    const now = Date.now();
    const panel = fakeMessage("panel", now);
    const oldMessage = fakeMessage("old", now - (BULK_DELETE_MAX_AGE_MS + 1_000));
    const recentMessage = fakeMessage("recent", now - 1_000);

    const panelIsNewest = partitionMessagesForDeletion(
      [panel, oldMessage, recentMessage],
      "panel",
      now,
    );
    expect(panelIsNewest.bulkDeletable.map((m) => m.id)).toEqual(["recent"]);
    expect(panelIsNewest.individuallyDeletable.map((m) => m.id)).toEqual(["old"]);

    const panelAsOldest = fakeMessage("panel", now - (BULK_DELETE_MAX_AGE_MS + 5_000));
    const panelIsOldest = partitionMessagesForDeletion(
      [panelAsOldest, oldMessage, recentMessage],
      "panel",
      now,
    );
    expect(panelIsOldest.bulkDeletable.map((m) => m.id)).toEqual(["recent"]);
    expect(panelIsOldest.individuallyDeletable.map((m) => m.id)).toEqual(["old"]);
  });

  it("separa mensagens com menos de 14 dias para exclusão em massa e as mais antigas para exclusão individual", () => {
    const now = Date.now();
    const messages = [
      fakeMessage("panel", now),
      fakeMessage("recent-1", now - 1_000),
      fakeMessage("recent-2", now - 2_000),
      fakeMessage("old-1", now - (BULK_DELETE_MAX_AGE_MS + 1_000)),
      fakeMessage("old-2", now - (BULK_DELETE_MAX_AGE_MS + 2_000)),
    ];
    const { bulkDeletable, individuallyDeletable } = partitionMessagesForDeletion(
      messages,
      "panel",
      now,
    );
    expect(bulkDeletable.map((m) => m.id).sort()).toEqual(["recent-1", "recent-2"]);
    expect(individuallyDeletable.map((m) => m.id).sort()).toEqual(["old-1", "old-2"]);
  });

  it("mantém apenas o painel: mensagens recentes são apagadas em massa a cada varredura de 60s", async () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const panel = fakeMessage("panel", now);
      const recent1 = fakeMessage("recent-1", now - 1_000);
      const recent2 = fakeMessage("recent-2", now - 2_000);
      const bulkDelete = vi.fn(async (toDelete) => new Map(toDelete.map((m) => [m.id, m])));
      const channel = buildFakeChannel({ messages: [panel, recent1, recent2], bulkDelete });
      const client = { channels: { fetch: vi.fn(async () => channel) } };
      const logger = { warn: vi.fn(), error: vi.fn() };
      const getPanelMessageId = vi.fn(async () => "panel");

      const janitor = createChannelJanitor({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ (logger)
        ),
      });
      janitor.watch({ channelId: "channel-1", getPanelMessageId });
      const stop = await janitor.start();
      try {
        await vi.advanceTimersByTimeAsync(60_000);
        expect(bulkDelete).toHaveBeenCalledOnce();
        const deletedIds = bulkDelete.mock.calls[0][0].map((m) => m.id);
        expect(deletedIds.sort()).toEqual(["recent-1", "recent-2"]);
        expect(panel.delete).not.toHaveBeenCalled();
        expect(recent1.delete).not.toHaveBeenCalled();
        expect(recent2.delete).not.toHaveBeenCalled();
      } finally {
        stop();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("apaga mensagens com 14 dias ou mais individualmente, uma por vez, preservando o painel", async () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const panel = fakeMessage("panel", now - (BULK_DELETE_MAX_AGE_MS + 10_000));
      const old1 = fakeMessage("old-1", now - (BULK_DELETE_MAX_AGE_MS + 1_000));
      const old2 = fakeMessage("old-2", now - (BULK_DELETE_MAX_AGE_MS + 2_000));
      const bulkDelete = vi.fn(async (toDelete) => new Map(toDelete.map((m) => [m.id, m])));
      const channel = buildFakeChannel({ messages: [panel, old1, old2], bulkDelete });
      const client = { channels: { fetch: vi.fn(async () => channel) } };
      const logger = { warn: vi.fn(), error: vi.fn() };
      const getPanelMessageId = vi.fn(async () => "panel");

      const janitor = createChannelJanitor({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ (logger)
        ),
      });
      janitor.watch({ channelId: "channel-1", getPanelMessageId });
      const stop = await janitor.start();
      try {
        await vi.advanceTimersByTimeAsync(60_000);
        expect(bulkDelete).not.toHaveBeenCalled();
        expect(panel.delete).not.toHaveBeenCalled();
        expect(old1.delete).toHaveBeenCalledOnce();
        expect(old2.delete).toHaveBeenCalledOnce();
      } finally {
        stop();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignora a varredura e avisa quando o bot não tem a permissão Manage Messages no canal", async () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const panel = fakeMessage("panel", now);
      const recent = fakeMessage("recent-1", now - 1_000);
      const bulkDelete = vi.fn(async (toDelete) => new Map(toDelete.map((m) => [m.id, m])));
      const messagesFetch = vi.fn(async () => new Map([panel, recent].map((m) => [m.id, m])));
      const channel = {
        id: "channel-1",
        bulkDelete,
        messages: { fetch: messagesFetch },
        // Sem a permissão Manage Messages: `has` retorna false para qualquer bit.
        permissionsFor: vi.fn(() => ({ has: () => false })),
      };
      const client = {
        channels: { fetch: vi.fn(async () => channel) },
        user: { id: "bot" },
      };
      const logger = { warn: vi.fn(), error: vi.fn() };
      const getPanelMessageId = vi.fn(async () => "panel");

      const janitor = createChannelJanitor({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ (logger)
        ),
      });
      janitor.watch({ channelId: "channel-1", getPanelMessageId });
      const stop = await janitor.start();
      try {
        await vi.advanceTimersByTimeAsync(60_000);
        // A varredura é ignorada antes de buscar/apagar qualquer mensagem, com um aviso claro.
        expect(channel.permissionsFor).toHaveBeenCalled();
        expect(messagesFetch).not.toHaveBeenCalled();
        expect(bulkDelete).not.toHaveBeenCalled();
        expect(recent.delete).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
      } finally {
        stop();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignora a varredura do canal, sem lançar, quando getPanelMessageId lança um erro", async () => {
    vi.useFakeTimers();
    try {
      const channel = buildFakeChannel({ messages: [] });
      const client = { channels: { fetch: vi.fn(async () => channel) } };
      const logger = { warn: vi.fn(), error: vi.fn() };
      const getPanelMessageId = vi.fn(async () => {
        throw new Error("falha ao buscar o painel");
      });

      const janitor = createChannelJanitor({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ (logger)
        ),
      });
      janitor.watch({ channelId: "channel-1", getPanelMessageId });
      const stop = await janitor.start();
      try {
        await vi.advanceTimersByTimeAsync(60_000);
        expect(getPanelMessageId).toHaveBeenCalledOnce();
        expect(client.channels.fetch).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
        expect(logger.error).not.toHaveBeenCalled();
      } finally {
        stop();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignora a varredura do canal, sem lançar, quando getPanelMessageId retorna null", async () => {
    vi.useFakeTimers();
    try {
      const channel = buildFakeChannel({ messages: [] });
      const client = { channels: { fetch: vi.fn(async () => channel) } };
      const logger = { warn: vi.fn(), error: vi.fn() };
      const getPanelMessageId = vi.fn(async () => null);

      const janitor = createChannelJanitor({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ (logger)
        ),
      });
      janitor.watch({ channelId: "channel-1", getPanelMessageId });
      const stop = await janitor.start();
      try {
        await vi.advanceTimersByTimeAsync(60_000);
        expect(getPanelMessageId).toHaveBeenCalledOnce();
        expect(client.channels.fetch).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
      } finally {
        stop();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("um vigia com falha não impede a varredura de outros canais vigiados", async () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const goodPanel = fakeMessage("panel-good", now);
      const goodRecent = fakeMessage("recent-good", now - 1_000);
      const goodBulkDelete = vi.fn(async (toDelete) => new Map(toDelete.map((m) => [m.id, m])));
      const goodChannel = buildFakeChannel({
        channelId: "channel-good",
        messages: [goodPanel, goodRecent],
        bulkDelete: goodBulkDelete,
      });
      const badChannel = buildFakeChannel({ channelId: "channel-bad", messages: [] });

      const client = {
        channels: {
          fetch: vi.fn(async (channelId) =>
            channelId === "channel-good" ? goodChannel : badChannel,
          ),
        },
      };
      const logger = { warn: vi.fn(), error: vi.fn() };

      const janitor = createChannelJanitor({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ (logger)
        ),
      });
      janitor.watch({
        channelId: "channel-bad",
        getPanelMessageId: vi.fn(async () => {
          throw new Error("painel do canal ruim indisponível");
        }),
      });
      janitor.watch({ channelId: "channel-good", getPanelMessageId: vi.fn(async () => "panel-good") });

      const stop = await janitor.start();
      try {
        await vi.advanceTimersByTimeAsync(60_000);
        expect(goodBulkDelete).toHaveBeenCalledOnce();
        expect(goodBulkDelete.mock.calls[0][0].map((m) => m.id)).toEqual(["recent-good"]);
        expect(goodPanel.delete).not.toHaveBeenCalled();
      } finally {
        stop();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("não inicia uma nova varredura do mesmo canal enquanto a anterior ainda está em andamento", async () => {
    vi.useFakeTimers();
    try {
      const panelDeferred = createDeferred();
      const getPanelMessageId = vi.fn(() => panelDeferred.promise);
      const messagesFetch = vi.fn(async () => new Map());
      const channel = { id: "channel-1", bulkDelete: vi.fn(), messages: { fetch: messagesFetch } };
      const client = { channels: { fetch: vi.fn(async () => channel) } };
      const logger = { warn: vi.fn(), error: vi.fn() };

      const janitor = createChannelJanitor({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ (logger)
        ),
      });
      janitor.watch({ channelId: "channel-1", getPanelMessageId });
      const stop = await janitor.start();
      try {
        // Primeiro tick: a varredura começa e fica presa esperando `getPanelMessageId`.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(getPanelMessageId).toHaveBeenCalledOnce();

        // Segundo tick, 60s depois, com a primeira varredura ainda pendente: deve ser ignorado
        // inteiramente para este canal, sem nova chamada a `getPanelMessageId`.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(getPanelMessageId).toHaveBeenCalledOnce();
        expect(client.channels.fetch).not.toHaveBeenCalled();

        // Libera a primeira varredura e deixa as promessas encadeadas resolverem.
        panelDeferred.resolve("panel-1");
        for (let i = 0; i < 10; i += 1) await Promise.resolve();

        // Terceiro tick: agora que a primeira varredura terminou, uma nova pode começar.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(getPanelMessageId).toHaveBeenCalledTimes(2);
      } finally {
        stop();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("unwatch remove um canal para que ele deixe de ser varrido", async () => {
    vi.useFakeTimers();
    try {
      const channel = buildFakeChannel({ messages: [] });
      const client = { channels: { fetch: vi.fn(async () => channel) } };
      const logger = { warn: vi.fn(), error: vi.fn() };
      const getPanelMessageId = vi.fn(async () => "panel");

      const janitor = createChannelJanitor({
        client: /** @type {import("discord.js").Client} */ (/** @type {unknown} */ (client)),
        logger: /** @type {import("fastify").FastifyBaseLogger} */ (
          /** @type {unknown} */ (logger)
        ),
      });
      janitor.watch({ channelId: "channel-1", getPanelMessageId });
      janitor.unwatch("channel-1");
      const stop = await janitor.start();
      try {
        await vi.advanceTimersByTimeAsync(60_000);
        expect(getPanelMessageId).not.toHaveBeenCalled();
      } finally {
        stop();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
