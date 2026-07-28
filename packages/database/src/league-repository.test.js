import { describe, expect, it } from "vitest";
import { rankClubs } from "./league-repository.js";

function club(id, overrides = {}) {
  return {
    id,
    clubPoints: 0,
    monthlyTitles: 0,
    monthlyMatchWins: 0,
    monthlyGoalsFor: 0,
    monthlyGoalsAgainst: 0,
    approvedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

describe("rankClubs (desempate de RF-CLB-004)", () => {
  it("ordena primeiro por pontos do mês, do maior para o menor", () => {
    const clubs = [club("a", { clubPoints: 3 }), club("b", { clubPoints: 9 }), club("c", { clubPoints: 6 })];
    const { ranked } = rankClubs(clubs);
    expect(ranked.map((c) => c.id)).toEqual(["b", "c", "a"]);
  });

  it("em pontos iguais, desempata por títulos do mês", () => {
    const clubs = [
      club("a", { clubPoints: 5, monthlyTitles: 1 }),
      club("b", { clubPoints: 5, monthlyTitles: 2 }),
    ];
    const { ranked, tieBreakClubIds } = rankClubs(clubs);
    expect(ranked.map((c) => c.id)).toEqual(["b", "a"]);
    expect(tieBreakClubIds.size).toBe(0);
  });

  it("em pontos e títulos iguais, desempata por vitórias de campeonato do mês", () => {
    const clubs = [
      club("a", { clubPoints: 5, monthlyTitles: 1, monthlyMatchWins: 2 }),
      club("b", { clubPoints: 5, monthlyTitles: 1, monthlyMatchWins: 4 }),
    ];
    const { ranked } = rankClubs(clubs);
    expect(ranked.map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("em pontos, títulos e vitórias iguais, desempata por saldo de gols do mês", () => {
    const clubs = [
      club("a", { clubPoints: 5, monthlyGoalsFor: 10, monthlyGoalsAgainst: 8 }), // saldo +2
      club("b", { clubPoints: 5, monthlyGoalsFor: 6, monthlyGoalsAgainst: 1 }), // saldo +5
    ];
    const { ranked } = rankClubs(clubs);
    expect(ranked.map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("em tudo igual até o saldo, desempata por gols marcados no mês", () => {
    const clubs = [
      club("a", { clubPoints: 5, monthlyGoalsFor: 4, monthlyGoalsAgainst: 2 }), // saldo +2
      club("b", { clubPoints: 5, monthlyGoalsFor: 10, monthlyGoalsAgainst: 8 }), // saldo +2, mais gols
    ];
    const { ranked } = rankClubs(clubs);
    expect(ranked.map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("marca como sorteio automático somente quem estiver empatado em todos os critérios", () => {
    const clubs = [
      club("a", { clubPoints: 5 }),
      club("b", { clubPoints: 5 }),
      club("c", { clubPoints: 1 }),
    ];
    const { ranked, tieBreakClubIds } = rankClubs(clubs);
    expect(tieBreakClubIds.has("a")).toBe(true);
    expect(tieBreakClubIds.has("b")).toBe(true);
    expect(tieBreakClubIds.has("c")).toBe(false);
    expect(ranked).toHaveLength(3);
    expect(new Set(ranked.map((c) => c.id))).toEqual(new Set(["a", "b", "c"]));
  });

  it("não altera a ordem entre grupos diferentes ao sortear dentro de um grupo empatado", () => {
    const clubs = [
      club("first", { clubPoints: 10 }),
      club("tie-1", { clubPoints: 5 }),
      club("tie-2", { clubPoints: 5 }),
      club("last", { clubPoints: 0 }),
    ];
    const { ranked } = rankClubs(clubs);
    expect(ranked[0].id).toBe("first");
    expect(ranked[3].id).toBe("last");
    expect(new Set([ranked[1].id, ranked[2].id])).toEqual(new Set(["tie-1", "tie-2"]));
  });

  it("lida com uma lista vazia sem lançar erro", () => {
    const { ranked, tieBreakClubIds } = rankClubs([]);
    expect(ranked).toEqual([]);
    expect(tieBreakClubIds.size).toBe(0);
  });
});
