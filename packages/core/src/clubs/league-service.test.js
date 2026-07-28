import { describe, expect, it, vi } from "vitest";
import { ClubError } from "./domain.js";
import { createLeagueService } from "./league-service.js";

function repositoryMock() {
  return {
    runWeeklyReorganization: vi.fn(async (input) => input),
    runPointsReset: vi.fn(async (input) => input),
    getLastReorganization: vi.fn(async () => null),
    getLastPointsReset: vi.fn(async () => null),
    listMonthlyClosingsForClub: vi.fn(async () => []),
    getRankingPanel: vi.fn(async () => null),
    saveRankingPanel: vi.fn(async (input) => input),
    listActiveClubsForRanking: vi.fn(async () => []),
  };
}

describe("serviço de liga", () => {
  it("roda a reorganização semanal repassando o relógio injetado", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-08-01T03:00:00.000Z");
    const service = createLeagueService({ repository, clock: () => now });

    await service.runWeeklyReorganization({ guildId: "1" });

    expect(repository.runWeeklyReorganization).toHaveBeenCalledWith({ guildId: "1", now });
  });

  it("roda o reset de pontos bimestral repassando o relógio injetado", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-09-01T03:00:00.000Z");
    const service = createLeagueService({ repository, clock: () => now });

    await service.runPointsReset({ guildId: "1" });

    expect(repository.runPointsReset).toHaveBeenCalledWith({ guildId: "1", now });
  });

  it("rejeita um guildId que não seja um id do Discord", async () => {
    const repository = repositoryMock();
    const service = createLeagueService({ repository });
    await expect(service.runWeeklyReorganization({ guildId: "abc" })).rejects.toThrow(ClubError);
    await expect(service.runPointsReset({ guildId: "abc" })).rejects.toThrow(ClubError);
  });

  it("salva o painel de ranking convertendo recovered para booleano", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-22T12:00:00.000Z");
    const service = createLeagueService({ repository, clock: () => now });
    await service.saveRankingPanel({
      guildId: "1",
      channelId: "2",
      messageId: "3",
      recovered: undefined,
    });
    expect(repository.saveRankingPanel).toHaveBeenCalledWith({
      guildId: "1",
      channelId: "2",
      messageId: "3",
      recovered: false,
      now,
    });
  });

  it("repassa listMonthlyClosingsForClub e listActiveClubsForRanking sem alterar o resultado", async () => {
    const repository = repositoryMock();
    repository.listMonthlyClosingsForClub.mockResolvedValueOnce([{ closingMonth: "2026-06" }]);
    repository.listActiveClubsForRanking.mockResolvedValueOnce([{ id: "club-1" }]);
    const service = createLeagueService({ repository });

    await expect(service.listMonthlyClosingsForClub("club-1")).resolves.toEqual([
      { closingMonth: "2026-06" },
    ]);
    await expect(service.listActiveClubsForRanking("1")).resolves.toEqual([{ id: "club-1" }]);
  });
});
