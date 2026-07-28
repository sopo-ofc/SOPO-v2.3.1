import { describe, expect, it, vi } from "vitest";
import { createPlayerService } from "./service.js";

/** @type {import("./domain.js").RankablePlayer} */
const profile = {
  id: "profile-1",
  discordUserId: "123",
  displayName: "Nina",
  status: "ACTIVE",
  position: "GOALKEEPER",
  mmr: 500,
  wins: 0,
  losses: 0,
  rankingVisible: true,
  lastCompletedMatchAt: null,
  createdAt: new Date("2026-07-20T00:00:00.000Z"),
};

function repository() {
  return {
    createProfile: vi.fn(async () => profile),
    changePosition: vi.fn(async () => profile),
    findActiveByDiscordUserId: vi.fn(async () => profile),
    listVisiblePlayers: vi.fn(async () => [profile]),
    refreshInactivity: vi.fn(async () => ({ hidden: 0 })),
    anonymizeByDiscordUserId: vi.fn(async () => true),
    applyMmrChange: vi.fn(async () => profile),
  };
}

describe("serviço de jogadores", () => {
  it("cria um perfil com 500 MMR e uma chave idempotente", async () => {
    const data = repository();
    const service = createPlayerService({
      repository: data,
      clock: () => new Date("2026-07-22T00:00:00.000Z"),
    });

    await service.createProfile({
      discordUserId: "123",
      displayName: "Nina",
      position: "GOALKEEPER",
      idempotencyKey: "interaction:1",
    });

    expect(data.createProfile).toHaveBeenCalledWith(
      expect.objectContaining({ initialMmr: 500, position: "GOALKEEPER" }),
    );
  });

  it("retorna o placar pessoal com ranque e posição mundial", async () => {
    const service = createPlayerService({
      repository: repository(),
      clock: () => new Date("2026-07-22T00:00:00.000Z"),
    });

    await expect(service.getProfile("123")).resolves.toMatchObject({
      rank: { id: "AMATEUR" },
      position: { id: "GOALKEEPER" },
      rankingPosition: 1,
    });
  });
});
