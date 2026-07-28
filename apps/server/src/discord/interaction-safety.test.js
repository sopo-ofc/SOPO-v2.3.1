import { describe, expect, it, vi } from "vitest";
import {
  createInteractionGate,
  isExpectedInteractionError,
  protectDiscordEvent,
  respondToInteractionSafely,
} from "./interaction-safety.js";

function logger() {
  return /** @type {import("fastify").FastifyBaseLogger} */ (
    /** @type {unknown} */ ({ warn: vi.fn(), error: vi.fn() })
  );
}

describe("proteção das interações do Discord", () => {
  it("reconhece interações expiradas e já respondidas", () => {
    expect(
      isExpectedInteractionError(Object.assign(new Error("Unknown Interaction"), { code: 10_062 })),
    ).toBe(true);
    expect(
      isExpectedInteractionError(
        Object.assign(new Error("Already acknowledged"), { code: 40_060 }),
      ),
    ).toBe(true);
    expect(
      isExpectedInteractionError(
        Object.assign(new Error("Already replied"), { code: "InteractionAlreadyReplied" }),
      ),
    ).toBe(true);
    expect(
      isExpectedInteractionError(Object.assign(new Error("Missing permissions"), { code: 50_013 })),
    ).toBe(false);
  });

  it("absorve a falha da própria resposta de segurança", async () => {
    const testLogger = logger();
    const error = Object.assign(new Error("Unknown Interaction"), { code: 10_062 });
    const interaction = {
      id: "interaction-1",
      deferred: false,
      replied: false,
      inGuild: () => true,
      reply: vi.fn(async () => Promise.reject(error)),
    };

    await expect(
      respondToInteractionSafely({
        interaction: /** @type {import("discord.js").RepliableInteraction} */ (
          /** @type {unknown} */ (interaction)
        ),
        payload: { content: "Falha" },
        logger: testLogger,
        context: "teste",
      }),
    ).resolves.toBe(false);
    expect(testLogger.warn).toHaveBeenCalledOnce();
  });

  it("isola a rejeição de um evento e continua aceitando o próximo", async () => {
    const testLogger = logger();
    const handler = vi
      .fn()
      .mockRejectedValueOnce(new Error("primeira falha"))
      .mockResolvedValueOnce(undefined);
    const protectedHandler = protectDiscordEvent(handler, {
      logger: testLogger,
      eventName: "interactionCreate",
    });

    await expect(protectedHandler()).resolves.toBeUndefined();
    await expect(protectedHandler()).resolves.toBeUndefined();
    expect(handler).toHaveBeenCalledTimes(2);
    expect(testLogger.error).toHaveBeenCalledOnce();
  });

  it("bloqueia repetição simultânea e libera a chave ao concluir", () => {
    const gate = createInteractionGate();
    const release = gate.enter("user-1");
    expect(release).toBeTypeOf("function");
    expect(gate.enter("user-1")).toBeNull();
    release?.();
    expect(gate.enter("user-1")).toBeTypeOf("function");
    gate.clear();
  });
});
