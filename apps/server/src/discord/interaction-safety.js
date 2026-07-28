import { MessageFlags } from "discord.js";
import { discordErrorDetails } from "./error-details.js";

const EXPECTED_INTERACTION_ERROR_CODES = new Set([10_008, 10_015, 10_062, 40_060]);
const EXPECTED_INTERACTION_ERROR_NAMES = new Set(["InteractionAlreadyReplied"]);

/** @param {unknown} error */
export function isExpectedInteractionError(error) {
  const details = discordErrorDetails(error);
  return (
    EXPECTED_INTERACTION_ERROR_CODES.has(Number(details.code ?? 0)) ||
    EXPECTED_INTERACTION_ERROR_NAMES.has(String(details.code ?? ""))
  );
}

/**
 * Uma falha ao enviar a mensagem de erro nunca deve escapar do ouvinte e afetar as próximas
 * interações do bot.
 * @param {{
 *   interaction: import("discord.js").RepliableInteraction,
 *   payload: any,
 *   logger: import("fastify").FastifyBaseLogger,
 *   context: string,
 * }} options
 */
export async function respondToInteractionSafely({ interaction, payload, logger, context }) {
  // Mensagens de erro podem conter texto vindo do banco (nomes de exibição, menções de
  // convidados sem perfil). O padrão sem menções evita pings acidentais; quem chamar pode
  // sobrescrever `allowedMentions` explicitamente se precisar de outro comportamento.
  const safePayload = { allowedMentions: { parse: [] }, ...payload };
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(safePayload);
    } else if (interaction.inGuild()) {
      await interaction.reply({ ...safePayload, flags: MessageFlags.Ephemeral });
    } else {
      await interaction.reply(safePayload);
    }
    return true;
  } catch (error) {
    const details = discordErrorDetails(error);
    const metadata = {
      discordError: details,
      interactionId: interaction.id,
      context,
    };
    if (isExpectedInteractionError(error)) {
      logger.warn(metadata, "A interação já havia expirado ou sido respondida.");
    } else {
      logger.error(metadata, "O Discord recusou a resposta de segurança da interação.");
    }
    return false;
  }
}

/**
 * O Client do discord.js captura rejeições dos ouvintes e as transforma em um evento genérico de
 * erro. Este invólucro mantém a falha no módulo de origem e impede que uma interação defeituosa
 * prejudique as seguintes.
 * @param {(...args: any[]) => void | Promise<void>} handler
 * @param {{ logger: import("fastify").FastifyBaseLogger, eventName: string }} options
 */
export function protectDiscordEvent(handler, { logger, eventName }) {
  /** @param {any[]} args */
  function protectedHandler(...args) {
    try {
      return Promise.resolve(handler(...args)).catch((error) => {
        logger.error(
          { discordError: discordErrorDetails(error), discordEvent: eventName },
          "Uma falha escapou de um evento do Discord e foi isolada.",
        );
      });
    } catch (error) {
      logger.error(
        { discordError: discordErrorDetails(error), discordEvent: eventName },
        "Uma falha síncrona escapou de um evento do Discord e foi isolada.",
      );
      return Promise.resolve();
    }
  }
  return protectedHandler;
}

/**
 * Evita que cliques repetidos do mesmo usuário iniciem várias transações ou renderizações ao mesmo
 * tempo. A concessão expira sozinha para que uma operação externa travada nunca bloqueie a pessoa
 * indefinidamente.
 * @param {{ leaseMs?: number }} [options]
 */
export function createInteractionGate({ leaseMs = 45_000 } = {}) {
  /** @type {Map<string, { token: symbol, timer: NodeJS.Timeout }>} */
  const active = new Map();

  /** @param {string} key */
  function enter(key) {
    if (active.has(key)) return null;
    const token = Symbol(key);
    const timer = setTimeout(() => {
      if (active.get(key)?.token === token) active.delete(key);
    }, leaseMs);
    timer.unref();
    active.set(key, { token, timer });

    return () => {
      const current = active.get(key);
      if (current?.token !== token) return;
      clearTimeout(current.timer);
      active.delete(key);
    };
  }

  function clear() {
    for (const entry of active.values()) clearTimeout(entry.timer);
    active.clear();
  }

  return Object.freeze({ enter, clear });
}
