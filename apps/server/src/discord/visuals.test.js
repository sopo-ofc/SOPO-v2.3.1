import { loadImage } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { renderProfileCard, renderRankingCard } from "./visuals.js";

/** @typedef {Awaited<ReturnType<ReturnType<typeof import("@sopo/core").createPlayerService>["listRanking"]>>} RankingPage */
/** @typedef {Awaited<ReturnType<ReturnType<typeof import("@sopo/core").createPlayerService>["getProfile"]>>} PlayerView */

/** @type {RankingPage["items"][number]} */
const rankingItem = {
  id: "player-1",
  rankingPosition: 1,
  discordUserId: "123",
  displayName: "Nina",
  position: { id: "GOALKEEPER", namePt: "Goleiro", nameEs: "Portero", nameEn: "Goalkeeper" },
  mmr: 1328,
  rank: {
    id: "PROFESSIONAL",
    minimumMmr: 1200,
    namePt: "Profissional",
    nameEs: "Profesional",
    nameEn: "Professional",
  },
  wins: 15,
  losses: 3,
  winRate: 83.33,
};

describe("cards gráficos do Discord", () => {
  it("renderiza o ranking trilíngue como PNG", async () => {
    const buffer = await renderRankingCard(
      {
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        generatedAt: "2026-07-22T12:00:00.000Z",
        items: [rankingItem],
      },
      "trilingual",
    );
    const image = await loadImage(buffer);
    expect([...buffer.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(image.width).toBe(1000);
    expect(image.height).toBe(400);
    expect(buffer.length).toBeGreaterThan(10_000);
  });

  it("renderiza o perfil localizado com progresso de ranque", async () => {
    /** @type {PlayerView} */
    const profile = {
      ...rankingItem,
      rankingVisible: true,
      lastCompletedMatchAt: null,
      createdAt: "2026-07-22T12:00:00.000Z",
    };
    const buffer = await renderProfileCard(profile, "pt-BR");
    const image = await loadImage(buffer);
    expect(image.width).toBe(1000);
    expect(image.height).toBe(620);
    expect(buffer.length).toBeGreaterThan(10_000);
  });
});
