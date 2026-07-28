import { describe, expect, it } from "vitest";
import {
  addMs,
  assertFormationEligible,
  assertMatchMode,
  assertMatchTeamSize,
  canPickNormalTeam,
  evaluateNormalTeams,
  formatQueueId,
  formatRoomName,
  formMixTeams,
  generateRoomPassword,
  getLockoutUntil,
  hasActiveLockout,
  isTerminalMatchState,
  MatchError,
  oppositeTeam,
  requiredMajority,
  requiredParticipants,
  resolveMatchMmrOutcomes,
  rollMatchMmr,
  tallyMatchVotes,
} from "./domain.js";

/** @param {number} count @param {number} goalkeepers */
function makeParticipants(count, goalkeepers) {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    profileId: `profile-${index}`,
    discordUserId: `user-${index}`,
    isGoalkeeper: index < goalkeepers,
    team: /** @type {"TEAM_A" | "TEAM_B" | null} */ (null),
  }));
}

describe("tamanhos, modo e maioria das partidas", () => {
  it("exige 8/10/12/14 participantes conforme 4v4, 5v5, 6v6 e 7v7", () => {
    expect(requiredParticipants(4)).toBe(8);
    expect(requiredParticipants(5)).toBe(10);
    expect(requiredParticipants(6)).toBe(12);
    expect(requiredParticipants(7)).toBe(14);
  });

  it("aceita 4v4–7v7 e rejeita tamanhos e modos inválidos", () => {
    for (const size of [4, 5, 6, 7]) expect(assertMatchTeamSize(size)).toBe(size);
    expect(() => assertMatchTeamSize(3)).toThrow(MatchError);
    expect(() => assertMatchTeamSize(8)).toThrow(MatchError);
    expect(() => assertMatchMode("SOLO")).toThrow(MatchError);
    expect(assertMatchMode("MIX")).toBe("MIX");
    expect(assertMatchMode("NORMAL")).toBe("NORMAL");
  });

  it("calcula a maioria como mais da metade de todos os participantes", () => {
    expect(requiredMajority(10)).toBe(6);
    expect(requiredMajority(12)).toBe(7);
  });

  it("distingue estados terminais dos que o reinício cancela", () => {
    expect(isTerminalMatchState("COMPLETED")).toBe(true);
    expect(isTerminalMatchState("CANCELLED")).toBe(true);
    expect(isTerminalMatchState("VOTING")).toBe(false);
    expect(isTerminalMatchState("FILLING")).toBe(false);
  });

  it("dá o time oposto", () => {
    expect(oppositeTeam("TEAM_A")).toBe("TEAM_B");
    expect(oppositeTeam("TEAM_B")).toBe("TEAM_A");
  });
});

describe("sorteio de MMR e sala", () => {
  it("mantém o sorteio de MMR entre 20 e 25 inclusive", () => {
    expect(rollMatchMmr(() => 0)).toBe(45);
    expect(rollMatchMmr(() => 0.999999)).toBe(55);
    expect(rollMatchMmr(() => 1)).toBe(55); // rng que devolva 1 não estoura a faixa
    for (let i = 0; i < 50; i += 1) {
      const value = rollMatchMmr(() => i / 50);
      expect(value).toBeGreaterThanOrEqual(20);
      expect(value).toBeLessThanOrEqual(25);
    }
  });

  it("gera senha de dois números de 0 a 9", () => {
    expect(generateRoomPassword(() => 0)).toBe("00");
    expect(generateRoomPassword(() => 0.999999)).toBe("99");
    expect(generateRoomPassword(() => 1)).toBe("99");
    expect(generateRoomPassword()).toMatch(/^[0-9]{2}$/);
  });

  it("formata o identificador e o nome da sala", () => {
    expect(formatQueueId(7)).toBe("QUEUE#007");
    expect(formatQueueId(123)).toBe("QUEUE#123");
    expect(formatRoomName("MIX", 7)).toBe("Partida MIX QUEUE#007");
    expect(formatRoomName("NORMAL", 42)).toBe("Partida NORMAL QUEUE#042");
  });
});

describe("elegibilidade e formação de times", () => {
  it("aceita 10 (2 goleiros) ou 12 (2 goleiros) e recusa o resto", () => {
    expect(assertFormationEligible(makeParticipants(10, 2)).teamSize).toBe(5);
    expect(assertFormationEligible(makeParticipants(12, 2)).teamSize).toBe(6);
    expect(() => assertFormationEligible(makeParticipants(9, 2))).toThrow(/número exato/);
    expect(() => assertFormationEligible(makeParticipants(10, 1))).toThrow(/dois goleiros/);
    expect(() => assertFormationEligible(makeParticipants(10, 3))).toThrow(/dois goleiros/);
  });

  it("MIX: cada lado com metade dos jogadores, um goleiro cada, goleiros opostos", () => {
    for (const [count, teamSize] of [
      [10, 5],
      [12, 6],
    ]) {
      const formed = formMixTeams(makeParticipants(count, 2), { rng: () => 0.5 });
      const teamA = formed.filter((p) => p.team === "TEAM_A");
      const teamB = formed.filter((p) => p.team === "TEAM_B");
      expect(teamA).toHaveLength(teamSize);
      expect(teamB).toHaveLength(teamSize);
      expect(teamA.filter((p) => p.isGoalkeeper)).toHaveLength(1);
      expect(teamB.filter((p) => p.isGoalkeeper)).toHaveLength(1);
      // Cada participante recebeu exatamente um time.
      expect(formed.every((p) => p.team === "TEAM_A" || p.team === "TEAM_B")).toBe(true);
      expect(new Set(formed.map((p) => p.id)).size).toBe(count);
    }
  });

  it("MIX é estável quanto às invariantes com rng variado", () => {
    for (let seed = 0; seed < 20; seed += 1) {
      let counter = seed;
      const rng = () => {
        counter = (counter * 9301 + 49297) % 233280;
        return counter / 233280;
      };
      const formed = formMixTeams(makeParticipants(12, 2), { rng });
      const gkA = formed.filter((p) => p.team === "TEAM_A" && p.isGoalkeeper).length;
      const gkB = formed.filter((p) => p.team === "TEAM_B" && p.isGoalkeeper).length;
      expect(gkA).toBe(1);
      expect(gkB).toBe(1);
      expect(formed.filter((p) => p.team === "TEAM_A")).toHaveLength(6);
      expect(formed.filter((p) => p.team === "TEAM_B")).toHaveLength(6);
    }
  });
});

describe("modo NORMAL: escolha de time", () => {
  it("trava só quando os dois lados estão cheios, válidos e com um goleiro cada", () => {
    const teamSize = 5;
    const participants = makeParticipants(10, 2);
    // Ninguém escolheu ainda.
    expect(evaluateNormalTeams(participants, teamSize).locked).toBe(false);

    // Distribui: goleiro 0 → A, goleiro 1 → B, e 4 de linha em cada lado.
    participants[0].team = "TEAM_A";
    participants[1].team = "TEAM_B";
    for (let i = 2; i <= 5; i += 1) participants[i].team = "TEAM_A";
    for (let i = 6; i <= 9; i += 1) participants[i].team = "TEAM_B";
    const result = evaluateNormalTeams(participants, teamSize);
    expect(result.teamAFull).toBe(true);
    expect(result.teamBFull).toBe(true);
    expect(result.goalkeepersSplit).toBe(true);
    expect(result.locked).toBe(true);
  });

  it("não trava se os dois goleiros ficarem no mesmo lado", () => {
    const teamSize = 5;
    const participants = makeParticipants(10, 2);
    participants[0].team = "TEAM_A";
    participants[1].team = "TEAM_A"; // dois goleiros no mesmo lado
    for (let i = 2; i <= 4; i += 1) participants[i].team = "TEAM_A";
    for (let i = 5; i <= 9; i += 1) participants[i].team = "TEAM_B";
    const result = evaluateNormalTeams(participants, teamSize);
    expect(result.goalkeepersSplit).toBe(false);
    expect(result.locked).toBe(false);
  });

  it("recusa entrar num lado cheio ou colocar dois goleiros juntos", () => {
    const teamSize = 5;
    const participants = makeParticipants(10, 2);
    for (let i = 2; i <= 6; i += 1) participants[i].team = "TEAM_A"; // 5 jogadores no A
    // Lado A cheio.
    expect(canPickNormalTeam(participants, teamSize, participants[7], "TEAM_A")).toBe(false);
    // Goleiro 1 quer o lado onde já está o goleiro 0.
    participants[0].team = "TEAM_B";
    expect(canPickNormalTeam(participants, teamSize, participants[1], "TEAM_B")).toBe(false);
    // Lado com vaga e sem conflito de goleiro.
    expect(canPickNormalTeam(participants, teamSize, participants[8], "TEAM_B")).toBe(true);
  });
});

describe("apuração de votos e MMR do resultado", () => {
  it("declara vencedor só com a maioria de todos os participantes", () => {
    const votesFive = Array.from({ length: 6 }, () => ({ votedTeam: "TEAM_A" }));
    const decided = tallyMatchVotes(votesFive, 10);
    expect(decided.winner).toBe("TEAM_A");
    expect(decided.decided).toBe(true);

    const short = tallyMatchVotes(
      [
        ...Array.from({ length: 5 }, () => ({ votedTeam: "TEAM_A" })),
        ...Array.from({ length: 4 }, () => ({ votedTeam: "TEAM_B" })),
      ],
      10,
    );
    expect(short.winner).toBeNull();
    expect(short.decided).toBe(false);

    const sixOfTwelveIsNotEnough = tallyMatchVotes(
      Array.from({ length: 6 }, () => ({ votedTeam: "TEAM_B" })),
      12,
    );
    expect(sixOfTwelveIsNotEnough.winner).toBeNull();
    expect(
      tallyMatchVotes(Array.from({ length: 7 }, () => ({ votedTeam: "TEAM_B" })), 12).winner,
    ).toBe("TEAM_B");
  });

  it("dá +roll aos vencedores e −roll aos perdedores", () => {
    const participants = [
      { profileId: "a", discordUserId: "ua", team: "TEAM_A" },
      { profileId: "b", discordUserId: "ub", team: "TEAM_B" },
    ];
    const outcomes = resolveMatchMmrOutcomes(participants, "TEAM_A", 23);
    expect(outcomes.find((o) => o.profileId === "a")).toMatchObject({ amount: 23, isWinner: true });
    expect(outcomes.find((o) => o.profileId === "b")).toMatchObject({
      amount: -23,
      isWinner: false,
    });
  });

  it("recusa um sorteio de MMR inválido", () => {
    expect(() => resolveMatchMmrOutcomes([], "TEAM_A", 0)).toThrow(MatchError);
    expect(() => resolveMatchMmrOutcomes([], "TEAM_A", -1)).toThrow(MatchError);
  });
});

describe("bloqueio de 10 minutos", () => {
  it("calcula o fim e reconhece um bloqueio ativo", () => {
    const now = new Date("2026-07-25T12:00:00.000Z");
    const until = getLockoutUntil(now);
    expect(until.getTime()).toBe(addMs(now, 10 * 60 * 1_000).getTime());
    expect(hasActiveLockout([{ until }], now)).toBe(true);
    expect(hasActiveLockout([{ until }], new Date("2026-07-25T12:11:00.000Z"))).toBe(false);
    expect(hasActiveLockout([], now)).toBe(false);
  });
});
