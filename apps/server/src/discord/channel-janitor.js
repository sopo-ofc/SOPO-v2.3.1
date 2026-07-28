import { PermissionFlagsBits } from "discord.js";

import { discordErrorDetails } from "./error-details.js";

/** @typedef {{ channelId: string, getPanelMessageId: () => Promise<string | null | undefined> }} ChannelWatcher */

const SWEEP_INTERVAL_MS = 60 * 1_000;
export const BULK_DELETE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1_000;
const FETCH_BATCH_SIZE = 100;
const PER_MESSAGE_DELETE_DELAY_MS = 350;

/** @param {number} ms */
function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/**
 * O endpoint de exclusão em massa do Discord só aceita mensagens com menos de 14 dias; mensagens
 * mais antigas precisam ser apagadas uma a uma.
 * @param {{ createdTimestamp: number }} message
 * @param {number} [now]
 */
export function isBulkDeletable(message, now = Date.now()) {
  return now - message.createdTimestamp < BULK_DELETE_MAX_AGE_MS;
}

/**
 * Separa um lote de mensagens (sempre excluindo a mensagem do painel fixo) entre as elegíveis
 * para exclusão em massa e as que precisam ser apagadas individualmente. O id do painel é
 * recebido a cada varredura — nunca cacheado — para nunca apagar um painel recriado.
 * @param {Array<{ id: string, createdTimestamp: number }>} messages
 * @param {string | null | undefined} panelMessageId
 * @param {number} [now]
 */
export function partitionMessagesForDeletion(messages, panelMessageId, now = Date.now()) {
  /** @type {Array<{ id: string, createdTimestamp: number }>} */
  const bulkDeletable = [];
  /** @type {Array<{ id: string, createdTimestamp: number }>} */
  const individuallyDeletable = [];
  for (const message of messages) {
    if (message.id === panelMessageId) continue;
    if (isBulkDeletable(message, now)) {
      bulkDeletable.push(message);
    } else {
      individuallyDeletable.push(message);
    }
  }
  return { bulkDeletable, individuallyDeletable };
}

/**
 * Mantém apenas a mensagem fixa do painel (Score Mundial ou Ranking de Clubes) em um canal,
 * apagando todo o resto — mensagens de jogadores, de outros bots, threads criadas a partir de
 * mensagens etc. — a cada 60 segundos, evitando que o canal fique cheio de mensagens do bot.
 * @param {{
 *   client: import("discord.js").Client,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} dependencies
 */
export function createChannelJanitor({ client, logger }) {
  /** @type {Map<string, ChannelWatcher>} */
  const watchers = new Map();
  /** @type {Set<string>} */
  const sweepingChannelIds = new Set();

  /** @param {ChannelWatcher} watcher */
  function watch(watcher) {
    if (!watcher?.channelId) {
      throw new Error("Um vigia do zelador de canais precisa de um channelId.");
    }
    watchers.set(watcher.channelId, watcher);
  }

  /** @param {string} channelId */
  function unwatch(channelId) {
    watchers.delete(channelId);
  }

  /**
   * @param {import("discord.js").TextBasedChannel} channel
   * @param {Array<import("discord.js").Message>} messages
   * @param {string} panelMessageId
   */
  async function deleteMessageBatch(channel, messages, panelMessageId) {
    const now = Date.now();
    const { bulkDeletable, individuallyDeletable } = partitionMessagesForDeletion(
      messages,
      panelMessageId,
      now,
    );

    const canBulkDelete = "bulkDelete" in channel;
    if (bulkDeletable.length > 0 && canBulkDelete) {
      try {
        // O segundo argumento (`true`) instrui o discord.js a ignorar silenciosamente qualquer
        // mensagem com mais de 14 dias, como rede de segurança extra além do filtro acima.
        await channel.bulkDelete(bulkDeletable, true);
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error), channelId: channel.id },
          "Falha ao apagar mensagens em massa no canal vigiado pelo zelador de canais.",
        );
      }
    }

    // Canais sem suporte a exclusão em massa (ex.: DMs) caem para exclusão individual também
    // para as mensagens recentes — nunca deve haver mensagens que o zelador simplesmente ignora.
    const remainingIndividually = canBulkDelete
      ? individuallyDeletable
      : [...bulkDeletable, ...individuallyDeletable];

    for (const message of remainingIndividually) {
      // Revalida contra o id do painel obtido no início desta varredura antes de cada exclusão
      // individual: mesmo que o painel tenha sido recriado entre o início da varredura e este
      // ponto, a mensagem do painel nunca deve ser apagada.
      if (message.id === panelMessageId) continue;
      try {
        await message.delete();
      } catch (error) {
        logger.warn(
          {
            discordError: discordErrorDetails(error),
            channelId: channel.id,
            messageId: message.id,
          },
          "Falha ao apagar uma mensagem individual no canal vigiado pelo zelador de canais.",
        );
      }
      await delay(PER_MESSAGE_DELETE_DELAY_MS);
    }
  }

  /** @param {ChannelWatcher} watcher */
  async function sweepChannel(watcher) {
    const { channelId } = watcher;
    let panelMessageId;
    try {
      panelMessageId = await watcher.getPanelMessageId();
    } catch (error) {
      logger.warn(
        { discordError: discordErrorDetails(error), channelId },
        "Não foi possível obter o id do painel fixo; a varredura deste canal foi ignorada.",
      );
      return;
    }
    if (!panelMessageId) {
      logger.warn(
        { channelId },
        "Nenhum painel fixo encontrado para este canal; a varredura foi ignorada.",
      );
      return;
    }

    let channel;
    try {
      channel = await client.channels.fetch(channelId);
    } catch (error) {
      logger.warn(
        { discordError: discordErrorDetails(error), channelId },
        "Não foi possível buscar o canal vigiado pelo zelador de canais.",
      );
      return;
    }
    if (!channel || !("messages" in channel)) {
      logger.warn({ channelId }, "O canal vigiado pelo zelador de canais não aceita mensagens.");
      return;
    }

    // Diagnóstico proativo: apagar mensagens (bulkDelete e delete de mensagens de outros autores)
    // exige a permissão "Manage Messages". Se o cargo do bot não a tiver, TODA exclusão falharia com
    // "Missing Permissions" — antes isso só aparecia como avisos genéricos a cada 60 s. Aqui damos
    // UMA mensagem clara e acionável e pulamos a varredura. Só pulamos quando temos CERTEZA de que
    // falta a permissão; se não conseguirmos resolver as permissões do bot, seguimos normalmente
    // (nunca deixamos de varrer um canal por causa de uma checagem inconclusiva).
    const botUser = client.user;
    const botPermissions =
      botUser && "permissionsFor" in channel ? channel.permissionsFor(botUser) : null;
    if (botPermissions && !botPermissions.has(PermissionFlagsBits.ManageMessages)) {
      logger.warn(
        { channelId },
        'O bot não tem a permissão "Manage Messages" (Gerenciar Mensagens) neste canal, então não ' +
          "consegue apagar mensagens: a limpeza foi ignorada. Conceda essa permissão ao cargo do " +
          "bot em Configurações do Servidor → Cargos → [cargo do bot] → Gerenciar Mensagens.",
      );
      return;
    }

    /** @type {string | undefined} */
    let beforeId;
    for (;;) {
      /** @type {Map<string, import("discord.js").Message> | null} */
      let batch;
      try {
        batch = await channel.messages.fetch(
          beforeId ? { limit: FETCH_BATCH_SIZE, before: beforeId } : { limit: FETCH_BATCH_SIZE },
        );
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error), channelId },
          "Falha ao buscar mensagens do canal vigiado pelo zelador de canais.",
        );
        return;
      }
      if (!batch || batch.size === 0) return;

      const messages = [...batch.values()];
      beforeId = messages.at(-1)?.id;
      await deleteMessageBatch(channel, messages, panelMessageId);
      if (messages.length < FETCH_BATCH_SIZE) return;
    }
  }

  function sweepAllWatchedChannels() {
    return Promise.all(
      [...watchers.values()].map(async (watcher) => {
        if (sweepingChannelIds.has(watcher.channelId)) return;
        sweepingChannelIds.add(watcher.channelId);
        try {
          await sweepChannel(watcher);
        } catch (error) {
          logger.error(
            { discordError: discordErrorDetails(error), channelId: watcher.channelId },
            "Falha inesperada na varredura do zelador de canais.",
          );
        } finally {
          sweepingChannelIds.delete(watcher.channelId);
        }
      }),
    );
  }

  return Object.freeze({
    watch,
    unwatch,
    async start() {
      const interval = setInterval(() => void sweepAllWatchedChannels(), SWEEP_INTERVAL_MS);
      interval.unref();
      return () => {
        clearInterval(interval);
      };
    },
  });
}
