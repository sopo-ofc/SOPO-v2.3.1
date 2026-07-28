import { describe, expect, it } from "vitest";
import {
  assertChampionshipLanguage,
  assertChampionshipTeamSize,
  assertEnrollmentEligible,
  assertLineup,
  bracketFeeders,
  buildBracketPlan,
  CHAMPIONSHIP_CLUB_COUNT,
  CHAMPIONSHIP_MATCH_BLOCK_MS,
  CHAMPIONSHIP_MATCH_COUNT,
  CHAMPIONSHIP_MATCH_MIN_INTERVAL_MS,
  championshipMinMembers,
  championshipStarterCount,
  ChampionshipError,
  generateChampionshipRoomPassword,
  INITIAL_BRACKET_SLOTS,
  isTerminalChampionshipState,
  nextSlotFor,
  resolveChampionshipMatchEffects,
  resolveWalkoverEffects,
  seedBracket,
  shouldFreezeEnrollments,
  submissionsAgree,
  validateBracketSchedule,
} from "./domain.js";

/** @param {Partial<Parameters<typeof assertEnrollmentEligible>[0]>} [overrides] */
function eligibleInput(overrides = {}) {
  return {
    hasFounderRole: true,
    hasClubRole: true,
    isDbFounder: true,
    clubActive: true,
    clubRegularizing: false,
    memberCount: 6,
    teamSize: /** @type {5 | 6} */ (5),
    ...overrides,
  };
}

describe("modalidade, idioma e estrutura do campeonato", () => {
  it("aceita 5v5/6v6 e EN/ES_BR, rejeita o resto", () => {
    expect(assertChampionshipTeamSize(5)).toBe(5);
    expect(assertChampionshipTeamSize(6)).toBe(6);
    expect(() => assertChampionshipTeamSize(7)).toThrow(ChampionshipError);
    expect(assertChampionshipLanguage("EN")).toBe("EN");
    expect(assertChampionshipLanguage("ES_BR")).toBe("ES_BR");
    expect(() => assertChampionshipLanguage("PT")).toThrow(ChampionshipError);
  });

  it("exige 5 membros no 5v5 e 6 no 6v6", () => {
    expect(championshipMinMembers(5)).toBe(5);
    expect(championshipMinMembers(6)).toBe(6);
  });

  it("monta a chave de 7 partidas em 2 dias, dois lados de quatro", () => {
    const plan = buildBracketPlan();
    expect(plan).toHaveLength(CHAMPIONSHIP_MATCH_COUNT);
    const slots = plan.map((match) => match.slot);
    expect(slots).toEqual(["A1", "A2", "AF", "B1", "B2", "BF", "GF"]);
    // O lado A decide no Dia 1, o lado B e a final no Dia 2.
    expect(plan.filter((m) => m.day === 1).map((m) => m.slot)).toEqual(["A1", "A2", "AF"]);
    expect(plan.filter((m) => m.day === 2).map((m) => m.slot)).toEqual(["B1", "B2", "BF", "GF"]);
    // A final depende dos dois finalistas; cada semifinal depende das duas iniciais do seu lado.
    expect(plan.find((m) => m.slot === "GF")?.feedsFrom).toEqual(["AF", "BF"]);
    expect(plan.find((m) => m.slot === "AF")?.feedsFrom).toEqual(["A1", "A2"]);
    expect(plan.find((m) => m.slot === "B1")?.feedsFrom).toEqual([]);
  });

  it("congela as inscrições na 8ª aprovada", () => {
    expect(shouldFreezeEnrollments(7)).toBe(false);
    expect(shouldFreezeEnrollments(CHAMPIONSHIP_CLUB_COUNT)).toBe(true);
    expect(shouldFreezeEnrollments(9)).toBe(true);
  });

  it("distingue estados terminais", () => {
    expect(isTerminalChampionshipState("COMPLETED")).toBe(true);
    expect(isTerminalChampionshipState("CANCELLED")).toBe(true);
    expect(isTerminalChampionshipState("ENROLLING")).toBe(false);
  });
});

describe("validação de inscrição (RF-CAM-002)", () => {
  it("aceita um fundador elegível", () => {
    expect(assertEnrollmentEligible(eligibleInput())).toBe(true);
  });

  it("recusa quem não é fundador (cargo ou banco)", () => {
    expect(() => assertEnrollmentEligible(eligibleInput({ hasFounderRole: false }))).toThrow(
      /Só o fundador/,
    );
    expect(() => assertEnrollmentEligible(eligibleInput({ isDbFounder: false }))).toThrow(
      /Só o fundador/,
    );
  });

  it("recusa sem o cargo do clube", () => {
    expect(() => assertEnrollmentEligible(eligibleInput({ hasClubRole: false }))).toThrow(
      /cargo do clube/,
    );
  });

  it("recusa clube inativo ou em regularização", () => {
    expect(() => assertEnrollmentEligible(eligibleInput({ clubActive: false }))).toThrow(
      /ativo e sem período/,
    );
    expect(() => assertEnrollmentEligible(eligibleInput({ clubRegularizing: true }))).toThrow(
      /ativo e sem período/,
    );
  });

  it("recusa clube com menos membros que a modalidade exige", () => {
    expect(() => assertEnrollmentEligible(eligibleInput({ teamSize: 6, memberCount: 5 }))).toThrow(
      /pelo menos 6 membros/,
    );
    // No 5v5, 5 membros já basta.
    expect(assertEnrollmentEligible(eligibleInput({ teamSize: 5, memberCount: 5 }))).toBe(true);
  });
});

describe("pontuação do campeonato (RF-CAM-005)", () => {
  it("dá +1 ponto de clube e +40/−20 de MMR numa partida disputada", () => {
    const effects = resolveChampionshipMatchEffects({ winnerClubId: "w", loserClubId: "l" });
    expect(effects).toMatchObject({
      winnerClubId: "w",
      loserClubId: "l",
      winnerClubPoints: 1,
      winnerMmr: 40,
      loserMmr: -20,
    });
  });

  it("no W.O. o adversário ganha +1 ponto e ninguém mexe no MMR", () => {
    const effects = resolveWalkoverEffects({ advancingClubId: "a" });
    expect(effects).toMatchObject({ advancingClubId: "a", advancingClubPoints: 1, mmr: 0 });
  });
});

describe("avanço na chave (RF-CAM-003)", () => {
  it("liga cada slot inicial ao seu finalista, e os finalistas à grande final", () => {
    expect(nextSlotFor("A1")).toEqual({ slot: "AF", as: "home" });
    expect(nextSlotFor("A2")).toEqual({ slot: "AF", as: "away" });
    expect(nextSlotFor("B1")).toEqual({ slot: "BF", as: "home" });
    expect(nextSlotFor("B2")).toEqual({ slot: "BF", as: "away" });
    expect(nextSlotFor("AF")).toEqual({ slot: "GF", as: "home" });
    expect(nextSlotFor("BF")).toEqual({ slot: "GF", as: "away" });
    expect(nextSlotFor("GF")).toBeNull();
  });

  it("bracketFeeders é o inverso de nextSlotFor", () => {
    expect(bracketFeeders("AF")).toEqual(["A1", "A2"]);
    expect(bracketFeeders("BF")).toEqual(["B1", "B2"]);
    expect(bracketFeeders("GF")).toEqual(["AF", "BF"]);
    expect(bracketFeeders("A1")).toBeNull();
    for (const initial of INITIAL_BRACKET_SLOTS) {
      const next = nextSlotFor(initial);
      expect(next).not.toBeNull();
      if (next) expect(bracketFeeders(next.slot)).toContain(initial);
    }
  });
});

describe("sorteio da chave (RF-CAM-003)", () => {
  const eight = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"];

  it("distribui 8 clubes nos quatro confrontos iniciais sem perder ninguém", () => {
    const seeded = seedBracket(eight, () => 0);
    expect(seeded.map((s) => s.slot)).toEqual(["A1", "A2", "B1", "B2"]);
    const placed = seeded.flatMap((s) => [s.homeClubId, s.awayClubId]);
    expect(new Set(placed)).toEqual(new Set(eight));
    expect(placed.filter(Boolean)).toHaveLength(8);
  });

  it("aceita uma vaga DESISTENTE (null) como W.O. natural", () => {
    const withGap = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", null];
    const seeded = seedBracket(withGap, () => 0);
    const placed = seeded.flatMap((s) => [s.homeClubId, s.awayClubId]);
    expect(placed.filter((id) => id === null)).toHaveLength(1);
    expect(placed.filter(Boolean)).toHaveLength(7);
  });

  it("rejeita tamanho errado e clubes duplicados", () => {
    expect(() => seedBracket(["a", "b"], () => 0)).toThrow(ChampionshipError);
    expect(() => seedBracket(["a", "a", "c", "d", "e", "f", "g", "h"], () => 0)).toThrow(
      ChampionshipError,
    );
  });
});

describe("escalação (RF-CAM-010)", () => {
  it("aceita exatamente 5 titulares e até 3 reservas no 5v5", () => {
    expect(
      assertLineup({ starters: ["a", "b", "c", "d", "e"], reserves: ["f", "g"], teamSize: 5 }),
    ).toBe(true);
    expect(championshipStarterCount(6)).toBe(6);
  });

  it("recusa contagem errada, reservas demais e jogador repetido", () => {
    expect(() => assertLineup({ starters: ["a", "b", "c", "d"], reserves: [], teamSize: 5 })).toThrow(
      /titulares/,
    );
    expect(() =>
      assertLineup({
        starters: ["a", "b", "c", "d", "e"],
        reserves: ["f", "g", "h", "i"],
        teamSize: 5,
      }),
    ).toThrow(/reservas/);
    expect(() =>
      assertLineup({ starters: ["a", "b", "c", "d", "e"], reserves: ["a"], teamSize: 5 }),
    ).toThrow(/duas vezes/);
  });
});

describe("conferência de resultados (RF-CAM-011)", () => {
  const base = { winnerClubId: "w", homeScore: 3, awayScore: 1, decisionType: "REGULATION" };
  it("coincide quando vencedor, placar e decisão batem", () => {
    expect(submissionsAgree(base, { ...base })).toBe(true);
  });
  it("diverge se qualquer campo diferir", () => {
    expect(submissionsAgree(base, { ...base, winnerClubId: "x" })).toBe(false);
    expect(submissionsAgree(base, { ...base, homeScore: 2 })).toBe(false);
    expect(submissionsAgree(base, { ...base, decisionType: "PENALTIES" })).toBe(false);
  });
});

describe("validação da agenda (RF-CAM-007/009)", () => {
  const day1 = Date.UTC(2026, 6, 25, 15, 0, 0);
  const day2 = Date.UTC(2026, 6, 26, 15, 0, 0);
  const gap = CHAMPIONSHIP_MATCH_BLOCK_MS + CHAMPIONSHIP_MATCH_MIN_INTERVAL_MS;

  function fullSchedule() {
    // Cada finalista precisa começar depois do MAIS TARDE dos dois confrontos que o alimentam:
    // A2/B2 saem 5 min depois de A1/B1, então AF/BF partem desse horário mais o intervalo. A final
    // depende de BF (Dia 2), o alimentador mais tarde de todos.
    return [
      { slot: "A1", day: 1, scheduledAtMs: day1 },
      { slot: "A2", day: 1, scheduledAtMs: day1 + 5 * 60_000 },
      { slot: "AF", day: 1, scheduledAtMs: day1 + 5 * 60_000 + gap + 60_000 },
      { slot: "B1", day: 2, scheduledAtMs: day2 },
      { slot: "B2", day: 2, scheduledAtMs: day2 + 5 * 60_000 },
      { slot: "BF", day: 2, scheduledAtMs: day2 + 5 * 60_000 + gap + 60_000 },
      { slot: "GF", day: 2, scheduledAtMs: day2 + 5 * 60_000 + 2 * gap + 120_000 },
    ];
  }

  it("aprova uma agenda completa e respeitando o intervalo", () => {
    expect(validateBracketSchedule(fullSchedule()).ok).toBe(true);
  });

  it("reprova quando falta horário", () => {
    const partial = fullSchedule();
    partial[6] = { slot: "GF", day: 2, scheduledAtMs: null };
    const result = validateBracketSchedule(partial);
    expect(result.ok).toBe(false);
    expect(result.violations.join(" ")).toContain("GF");
  });

  it("reprova quando o finalista começa cedo demais depois dos alimentadores", () => {
    const tooEarly = fullSchedule();
    tooEarly[2] = { slot: "AF", day: 1, scheduledAtMs: day1 + 60_000 };
    expect(validateBracketSchedule(tooEarly).ok).toBe(false);
  });

  it("reprova quando o dia está errado", () => {
    const wrongDay = fullSchedule();
    wrongDay[3] = { slot: "B1", day: 1, scheduledAtMs: day2 };
    expect(validateBracketSchedule(wrongDay).ok).toBe(false);
  });
});

describe("sala do jogo (RF-CAM-006)", () => {
  it("gera senha de duas letras minúsculas", () => {
    expect(generateChampionshipRoomPassword(() => 0)).toBe("aa");
    expect(generateChampionshipRoomPassword(() => 0.999)).toBe("zz");
    expect(generateChampionshipRoomPassword()).toMatch(/^[a-z]{2}$/);
  });
});
