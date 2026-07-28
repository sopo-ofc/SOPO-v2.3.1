/**
 * Mata-mata de IDA E VOLTA e liga (2.0.0). O que estes testes fixam: a chave de 14 partidas, a
 * semeadura com mando invertido na volta, a decisão do confronto pelo AGREGADO (com o empate caindo
 * no 2º jogo e o W.O. sem placar decidido por vitórias), a agenda dependente e a liga de pontos
 * corridos. É a lógica que o repositório aplica no avanço — aqui ela é verificada isolada.
 */
import { describe, expect, it } from "vitest";
import {
  buildTwoLeggedBracketPlan,
  CHAMPIONSHIP_KNOCKOUT_LEGS,
  CHAMPIONSHIP_MATCH_BLOCK_MS,
  CHAMPIONSHIP_MATCH_MIN_INTERVAL_MS,
  CHAMPIONSHIP_ROUND_ROBIN_MAX_CLUBS,
  CHAMPIONSHIP_TWO_LEGGED_MATCH_COUNT,
  ChampionshipError,
  championshipMaxClubs,
  computeLeagueStandings,
  generateRoundRobinFixtures,
  isLeagueComplete,
  legSlotsForTie,
  nextSlotFor,
  resolveLeagueChampion,
  resolveTieAggregate,
  resolveTieWinner,
  roundRobinMatchCount,
  seedTwoLeggedInitials,
  shouldFreezeEnrollmentsForFormat,
  tieOfSlot,
  validateChampionshipSchedule,
  validateTwoLeggedSchedule,
} from "./domain.js";

/**
 * Um jogo com placar (o caso normal: gol de ouro/pênaltis garantem 1 vencedor por partida).
 * @param {string} homeClubId @param {string} awayClubId @param {number} homeScore @param {number} awayScore
 */
function leg(homeClubId, awayClubId, homeScore, awayScore) {
  const winnerClubId = homeScore >= awayScore ? homeClubId : awayClubId;
  return { homeClubId, awayClubId, homeScore, awayScore, winnerClubId };
}

/**
 * Um jogo decidido por W.O.: tem vencedor, mas nunca tem placar.
 * @param {string} homeClubId @param {string} awayClubId @param {string | null} winnerClubId
 */
function walkoverLeg(homeClubId, awayClubId, winnerClubId) {
  return { homeClubId, awayClubId, homeScore: null, awayScore: null, winnerClubId };
}

/**
 * Busca uma entrada obrigatória por slot; falha o teste com uma mensagem clara se não existir (e
 * estreita o tipo para o typecheck do projeto). @template T @param {T | undefined} value @param {string} slot
 */
function required(value, slot) {
  if (value === undefined) throw new Error(`Slot ausente na chave: ${slot}`);
  return value;
}

const EIGHT_CLUBS = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"];
/** rng determinístico: mantém a ordem de entrada no Fisher-Yates. */
const noShuffle = () => 0;

describe("chave de ida e volta", () => {
  it("tem 7 confrontos de 2 jogos — 14 partidas, com slot de volta sufixado", () => {
    const plan = buildTwoLeggedBracketPlan();
    expect(plan).toHaveLength(CHAMPIONSHIP_TWO_LEGGED_MATCH_COUNT);
    expect(CHAMPIONSHIP_TWO_LEGGED_MATCH_COUNT).toBe(14);
    expect(new Set(plan.map((f) => f.slot)).size).toBe(14);
    expect(new Set(plan.map((f) => f.tie)).size).toBe(7);
    for (const tie of ["A1", "A2", "B1", "B2", "AF", "BF", "GF"]) {
      const legs = plan.filter((f) => f.tie === tie);
      expect(legs).toHaveLength(CHAMPIONSHIP_KNOCKOUT_LEGS);
      expect(legs.map((f) => f.slot)).toEqual(legSlotsForTie(tie));
      expect(legs.map((f) => f.leg)).toEqual([1, 2]);
    }
  });

  it("a volta de cada confronto vem depois da ida, e a final é a última rodada", () => {
    const plan = buildTwoLeggedBracketPlan();
    /** @param {string} slot */
    const dayOf = (slot) =>
      required(
        plan.find((f) => f.slot === slot),
        slot,
      ).day;
    for (const tie of ["A1", "AF", "GF"]) {
      const [first, second] = legSlotsForTie(tie);
      expect(dayOf(second)).toBeGreaterThan(dayOf(first));
    }
    expect(dayOf("A1")).toBeLessThan(dayOf("AF"));
    expect(dayOf("AF")).toBeLessThan(dayOf("GF"));
    expect(dayOf("GFV")).toBe(Math.max(...plan.map((f) => f.day)));
  });

  it("tieOfSlot agrupa a volta com a ida e deixa liga e jogo único intactos", () => {
    expect(tieOfSlot("AF")).toBe("AF");
    expect(tieOfSlot("AFV")).toBe("AF");
    expect(tieOfSlot("GFV")).toBe("GF");
    expect(tieOfSlot("R01M3")).toBe("R01M3");
  });

  it("nextSlotFor funciona pelos nomes de confronto (os mesmos do jogo único)", () => {
    expect(nextSlotFor("A1")).toEqual({ slot: "AF", as: "home" });
    expect(nextSlotFor("A2")).toEqual({ slot: "AF", as: "away" });
    expect(nextSlotFor("AF")).toEqual({ slot: "GF", as: "home" });
    expect(nextSlotFor("BF")).toEqual({ slot: "GF", as: "away" });
    expect(nextSlotFor("GF")).toBeNull();
  });
});

describe("semeadura da chave de ida e volta", () => {
  it("preenche só a 1ª rodada e inverte o mando na volta", () => {
    const seeded = seedTwoLeggedInitials(EIGHT_CLUBS, noShuffle);
    expect(seeded).toHaveLength(CHAMPIONSHIP_TWO_LEGGED_MATCH_COUNT);
    const bySlot = new Map(seeded.map((seed) => [seed.slot, seed]));
    for (const tie of ["A1", "A2", "B1", "B2"]) {
      const [firstSlot, secondSlot] = legSlotsForTie(tie);
      const first = required(bySlot.get(firstSlot), firstSlot);
      const second = required(bySlot.get(secondSlot), secondSlot);
      expect(first.homeClubId).toBeTruthy();
      expect(first.awayClubId).toBeTruthy();
      // Mando trocado: quem foi mandante na ida é visitante na volta.
      expect(second.homeClubId).toBe(first.awayClubId);
      expect(second.awayClubId).toBe(first.homeClubId);
    }
    // Os confrontos dependentes nascem a definir — recebem os clubes pelo agregado.
    for (const tie of ["AF", "BF", "GF"]) {
      for (const slot of legSlotsForTie(tie)) {
        expect(bySlot.get(slot)).toEqual({ slot, homeClubId: null, awayClubId: null });
      }
    }
  });

  it("distribui os 8 clubes sem repetir ninguém na 1ª rodada", () => {
    const seeded = seedTwoLeggedInitials(EIGHT_CLUBS, noShuffle);
    const drawn = seeded
      .filter((seed) => !seed.slot.endsWith("V"))
      .flatMap((seed) => [seed.homeClubId, seed.awayClubId])
      .filter(Boolean);
    expect(drawn).toHaveLength(8);
    expect(new Set(drawn).size).toBe(8);
    expect([...drawn].sort()).toEqual([...EIGHT_CLUBS].sort());
  });

  it("uma vaga de desistente entra como null (W.O. natural) e recusa clube repetido", () => {
    const withGap = seedTwoLeggedInitials([...EIGHT_CLUBS.slice(0, 7), null], noShuffle);
    // Só as idas da 1ª rodada; AF/BF/GF nascem vazios de propósito e não contam como vaga.
    const positions = withGap
      .filter((seed) => ["A1", "A2", "B1", "B2"].includes(seed.slot))
      .flatMap((seed) => [seed.homeClubId, seed.awayClubId]);
    expect(positions).toHaveLength(8);
    expect(positions.filter((id) => id === null)).toHaveLength(1);
    expect(() => seedTwoLeggedInitials(["c1", "c1", "c3", "c4", "c5", "c6", "c7", "c8"])).toThrow(
      ChampionshipError,
    );
    expect(() => seedTwoLeggedInitials(["c1", "c2"])).toThrow(ChampionshipError);
  });
});

describe("decisão do confronto pelo agregado", () => {
  it("o maior agregado avança, mesmo perdendo um dos jogos", () => {
    // X perde a ida por 1–0 e ganha a volta por 3–0: agregado 3–1 para X.
    const outcome = resolveTieWinner(leg("X", "Y", 0, 1), leg("Y", "X", 0, 3));
    expect(outcome.winnerClubId).toBe("X");
    expect(outcome.tiebreak).toBe("AGGREGATE");
    expect(outcome.aggregate).toEqual({ X: 3, Y: 1 });
  });

  it("empate no agregado vai para o vencedor do 2º jogo, sem regra de gols fora", () => {
    // X ganha a ida em casa por 2–1; Y ganha a volta em casa por 1–0. Agregado 2–2.
    // Pela regra de gols fora, X passaria (2 fora contra 1). Aqui decide o 2º jogo: Y.
    const outcome = resolveTieWinner(leg("X", "Y", 2, 1), leg("Y", "X", 1, 0));
    expect(outcome.aggregate).toEqual({ X: 2, Y: 2 });
    expect(outcome.tiebreak).toBe("SECOND_LEG");
    expect(outcome.winnerClubId).toBe("Y");
  });

  it("resolveTieAggregate exige os dois placares", () => {
    expect(() =>
      resolveTieAggregate(leg("X", "Y", 1, 0), {
        homeClubId: "Y",
        awayClubId: "X",
        homeScore: null,
        awayScore: null,
        winnerClubId: "Y",
      }),
    ).toThrow(ChampionshipError);
  });

  it("com W.O. (sem placar), quem ganhou os dois jogos avança", () => {
    const outcome = resolveTieWinner(walkoverLeg("X", "Y", "X"), walkoverLeg("Y", "X", "X"));
    expect(outcome.winnerClubId).toBe("X");
    expect(outcome.aggregate).toBeNull();
    expect(outcome.tiebreak).toBe("WALKOVER_LEGS");
  });

  it("com W.O. e um jogo para cada, decide o 2º jogo", () => {
    const outcome = resolveTieWinner(leg("X", "Y", 3, 0), walkoverLeg("Y", "X", "Y"));
    expect(outcome.winnerClubId).toBe("Y");
    expect(outcome.tiebreak).toBe("SECOND_LEG");
  });

  it("um confronto sem vencedor nos dois jogos não decide nada", () => {
    expect(() => resolveTieWinner(walkoverLeg("X", "Y", null), leg("Y", "X", 1, 0))).toThrow(
      ChampionshipError,
    );
  });
});

describe("agenda da chave de ida e volta", () => {
  const start = Date.UTC(2026, 7, 15, 20, 0);
  const step = CHAMPIONSHIP_MATCH_BLOCK_MS + CHAMPIONSHIP_MATCH_MIN_INTERVAL_MS;

  /** Agenda válida: cada partida do plano em ordem de dia, com o intervalo mínimo entre elas. */
  function fullSchedule() {
    const plan = [...buildTwoLeggedBracketPlan()].sort((a, b) => a.day - b.day);
    return plan.map((fixture, index) => ({
      slot: fixture.slot,
      day: fixture.day,
      scheduledAtMs: start + index * step,
    }));
  }

  it("aceita uma agenda completa e em ordem", () => {
    expect(validateTwoLeggedSchedule(fullSchedule()).ok).toBe(true);
  });

  it("aponta as partidas sem horário", () => {
    const partial = fullSchedule().filter((entry) => entry.slot !== "GFV");
    const result = validateTwoLeggedSchedule(partial);
    expect(result.ok).toBe(false);
    expect(result.violations.some((violation) => violation.includes("GFV"))).toBe(true);
  });

  it("recusa a volta marcada antes da ida do mesmo confronto", () => {
    const schedule = fullSchedule().map((entry) =>
      entry.slot === "A1V" ? { ...entry, scheduledAtMs: start - step } : entry,
    );
    expect(validateTwoLeggedSchedule(schedule).ok).toBe(false);
  });

  it("recusa a final marcada antes dos dois jogos das semifinais", () => {
    const schedule = fullSchedule().map((entry) =>
      entry.slot === "GF" ? { ...entry, scheduledAtMs: start + step } : entry,
    );
    const result = validateTwoLeggedSchedule(schedule);
    expect(result.ok).toBe(false);
    expect(result.violations.some((violation) => violation.startsWith("O confronto GF"))).toBe(
      true,
    );
  });

  it("validateChampionshipSchedule escolhe o plano certo por formato", () => {
    // Liga: nada a validar (nenhuma rodada espera outra, o horário é opcional).
    expect(validateChampionshipSchedule("ROUND_ROBIN", []).ok).toBe(true);
    // Mata-mata de ida e volta: reconhecido pelos slots de volta.
    expect(validateChampionshipSchedule("KNOCKOUT", fullSchedule()).ok).toBe(true);
    // Chave legada de jogo único: 7 slots, sem "V" — continua sendo validada pelo plano antigo.
    const legacy = ["A1", "A2", "AF", "B1", "B2", "BF", "GF"].map((slot, index) => ({
      slot,
      day: null,
      scheduledAtMs: start + index * step,
    }));
    const legacyResult = validateChampionshipSchedule("KNOCKOUT", legacy);
    expect(legacyResult.ok).toBe(false);
    expect(legacyResult.violations.length).toBeGreaterThan(0);
  });
});

describe("liga de pontos corridos", () => {
  it("gera todos contra todos ida e volta, com slots únicos", () => {
    const clubs = ["a", "b", "c", "d"];
    const fixtures = generateRoundRobinFixtures(clubs);
    expect(fixtures).toHaveLength(roundRobinMatchCount(4));
    expect(fixtures).toHaveLength(12);
    expect(new Set(fixtures.map((f) => f.slot)).size).toBe(12);
    // Cada par se enfrenta duas vezes, uma em cada mando.
    for (const [home, away] of [
      ["a", "b"],
      ["a", "c"],
      ["c", "d"],
    ]) {
      expect(fixtures.filter((f) => f.homeClubId === home && f.awayClubId === away)).toHaveLength(
        1,
      );
      expect(fixtures.filter((f) => f.homeClubId === away && f.awayClubId === home)).toHaveLength(
        1,
      );
    }
    expect(roundRobinMatchCount(CHAMPIONSHIP_ROUND_ROBIN_MAX_CLUBS)).toBe(240);
  });

  it("ordena a tabela por pontos, saldo, gols pró e vitórias", () => {
    const clubs = ["a", "b", "c"];
    const matches = [
      leg("a", "b", 3, 0), // a vence
      leg("b", "c", 2, 1), // b vence
      leg("c", "a", 0, 1), // a vence
    ];
    const table = computeLeagueStandings(clubs, matches);
    expect(table.map((row) => row.clubId)).toEqual(["a", "b", "c"]);
    expect(table[0]).toMatchObject({
      played: 2,
      wins: 2,
      losses: 0,
      goalsFor: 4,
      goalDiff: 4,
      points: 2,
    });
    expect(table[2]).toMatchObject({ clubId: "c", wins: 0, losses: 2, points: 0 });
    expect(resolveLeagueChampion(clubs, matches)).toBe("a");
  });

  it("ignora partidas sem vencedor e só fica completa quando todas têm", () => {
    const pending = [
      leg("a", "b", 1, 0),
      { homeClubId: "b", awayClubId: "a", homeScore: null, awayScore: null, winnerClubId: null },
    ];
    expect(computeLeagueStandings(["a", "b"], pending)[0].played).toBe(1);
    expect(isLeagueComplete(pending)).toBe(false);
    expect(isLeagueComplete([leg("a", "b", 1, 0), leg("b", "a", 2, 1)])).toBe(true);
    expect(isLeagueComplete([])).toBe(false);
  });

  it("o teto de clubes e o congelamento seguem o formato", () => {
    expect(championshipMaxClubs("KNOCKOUT")).toBe(8);
    expect(championshipMaxClubs("ROUND_ROBIN")).toBe(16);
    expect(shouldFreezeEnrollmentsForFormat("KNOCKOUT", 8)).toBe(true);
    expect(shouldFreezeEnrollmentsForFormat("ROUND_ROBIN", 8)).toBe(false);
    expect(shouldFreezeEnrollmentsForFormat("ROUND_ROBIN", 16)).toBe(true);
  });
});
