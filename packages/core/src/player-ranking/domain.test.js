import { describe, expect, it } from "vitest";
import {
  calculateAppliedMmrChange,
  compareRankedPlayers,
  createRankingPage,
  getPlayerPosition,
  isPlayerInactive,
} from "./domain.js";

const now = new Date("2026-07-22T12:00:00.000Z");

/**
 * @param {Partial<import("./domain.js").RankablePlayer>} [overrides]
 * @returns {import("./domain.js").RankablePlayer}
 */
function player(overrides = {}) {
  return {
    id: "player-1",
    discordUserId: "100",
    displayName: "Jogador",
    status: "ACTIVE",
    position: "FORWARD",
    mmr: 500,
    wins: 0,
    losses: 0,
    rankingVisible: true,
    lastCompletedMatchAt: null,
    createdAt: "2026-07-21T12:00:00.000Z",
    ...overrides,
  };
}

describe("domínio do ranque de jogadores", () => {
  it("mantém o MMR no piso zero e registra a diferença realmente aplicada", () => {
    expect(calculateAppliedMmrChange(20, -30)).toEqual({
      requestedAmount: -30,
      appliedAmount: -20,
      balanceBefore: 20,
      balanceAfter: 0,
    });
  });

  it("reconhece as quatro posições oficiais", () => {
    expect(getPlayerPosition("GOALKEEPER").namePt).toBe("Goleiro");
    expect(getPlayerPosition("MIDFIELDER").nameEs).toBe("Centrocampista");
  });

  it("considera inativo no fechamento de 30 dias", () => {
    expect(isPlayerInactive(player({ createdAt: "2026-06-22T12:00:00.000Z" }), now)).toBe(true);
    expect(isPlayerInactive(player({ createdAt: "2026-06-22T12:00:00.001Z" }), now)).toBe(false);
  });

  it("aplica todos os desempates oficiais na ordem", () => {
    const older = player({ id: "older", wins: 4, losses: 1, createdAt: "2026-07-01" });
    const newer = player({ id: "newer", wins: 4, losses: 1, createdAt: "2026-07-02" });
    expect([newer, older].toSorted(compareRankedPlayers).map(({ id }) => id)).toEqual([
      "older",
      "newer",
    ]);
  });

  it("pagina 10 jogadores e não publica perfis inativos ou anonimizados", () => {
    const players = Array.from({ length: 13 }, (_, index) =>
      player({ id: String(index), discordUserId: String(index), mmr: 500 + index }),
    );
    players.push(
      player({ id: "inactive", discordUserId: "90", createdAt: "2026-01-01" }),
      player({
        id: "anonymous",
        discordUserId: null,
        displayName: null,
        status: "ANONYMIZED",
      }),
    );

    const result = createRankingPage(players, { page: 2, now });
    expect(result).toMatchObject({ page: 2, pageSize: 10, totalItems: 13, totalPages: 2 });
    expect(result.items).toHaveLength(3);
    expect(result.items[0]?.rankingPosition).toBe(11);
  });
});
