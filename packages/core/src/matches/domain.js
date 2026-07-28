/**
 * Domínio puro das partidas comuns 4v4, 5v5, 6v6 e 7v7 (RF-PAR). Toda a lógica sensível a correção
 * (tamanhos, goleiros, formação de times, apuração de votos, sorteio de MMR, prazos e transições
 * de estado) vive aqui, sem tocar em Discord nem no banco, para ser testada isoladamente.
 */

/** @typedef {"MIX" | "NORMAL"} MatchMode */
/** @typedef {"TEAM_A" | "TEAM_B"} MatchTeam */
/**
 * @typedef {"FILLING" | "CHECK_IN" | "TEAM_FORMATION" | "READY_CHECK" | "IN_PROGRESS" | "VOTING"
 *   | "UNDER_REVIEW" | "COMPLETED" | "CANCELLED"} MatchQueueState
 */

export const MATCH_MODES = Object.freeze(["MIX", "NORMAL"]);
export const MATCH_TEAM_SIZES = Object.freeze([4, 5, 6, 7, 11]);
/** Exatamente dois goleiros por partida, um em cada lado (RF-PAR-002). */
export const GOALKEEPERS_PER_MATCH = 2;

// Prazos (RF-PAR-003/004/008/009). Vivem só em memória: um reinício cancela tudo (RF-PAR-012).
export const QUEUE_FILL_MS = 5 * 60 * 1_000;
export const CHECK_IN_WARNING_MS = 3 * 60 * 1_000;
export const CHECK_IN_GRACE_MS = 2 * 60 * 1_000;
export const READY_MS = 2 * 60 * 1_000;
// A partida corre por 30 minutos antes de abrir a votação do resultado — tempo para montar a sala e
// resolver imprevistos (ajuste do projeto, 2.0.0). Antes eram 10 minutos.
export const MATCH_DURATION_MS = 30 * 60 * 1_000;
// Durações que o criador pode escolher, em minutos (item 6, 2.2.1). 30 min continua sendo o padrão.
export const MATCH_DURATIONS_MINUTES = Object.freeze([5, 10, 15, 30]);
export const DEFAULT_MATCH_DURATION_MINUTES = 30;
// Só o dono da partida pode cancelá-la, e apenas nos primeiros 5 minutos após o início (2.0.0).
export const MATCH_CANCEL_WINDOW_MS = 5 * 60 * 1_000;
export const LOCKOUT_MS = 10 * 60 * 1_000;

// MMR (RF-PAR-010). Reequilibrado (2.2.1) para o sistema de ranques: as faixas de ranque têm ~300 de
// largura (Academy/Semi-Pro/Pro/Star), então ~50 por vitória → cerca de 5–7 vitórias seguidas sobem
// um ranque. Vencedores ganham entre +45 e +55; perdedores perdem a mesma magnitude.
export const MATCH_MMR_MIN = 45;
export const MATCH_MMR_MAX = 55;
/** Magnitude da penalidade por ausência no check-in ou no PRONTO (RF-PAR-004/008). */
export const NO_SHOW_PENALTY = 10;
/** Magnitude da penalidade quando a votação termina sem maioria (RF-PAR-009). */
export const NO_MAJORITY_PENALTY = 30;

/** Estados terminais: não são cancelados no reinício nem aceitam mais transições. */
export const TERMINAL_MATCH_STATES = Object.freeze(["COMPLETED", "CANCELLED"]);

export class MatchError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [statusCode]
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = "MatchError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

/** @param {MatchQueueState} state */
export function isTerminalMatchState(state) {
  return TERMINAL_MATCH_STATES.includes(state);
}

/** @param {unknown} teamSize @returns {4 | 5 | 6 | 7 | 11} */
export function assertMatchTeamSize(teamSize) {
  if (teamSize !== 4 && teamSize !== 5 && teamSize !== 6 && teamSize !== 7 && teamSize !== 11) {
    throw new MatchError(
      "INVALID_MATCH_SIZE",
      "O tamanho da partida precisa ser 4v4, 5v5, 6v6, 7v7 ou 11v11.",
    );
  }
  return teamSize;
}

/** @param {unknown} mode @returns {MatchMode} */
export function assertMatchMode(mode) {
  if (mode !== "MIX" && mode !== "NORMAL") {
    throw new MatchError("INVALID_MATCH_MODE", "O modo da partida precisa ser MIX ou NORMAL.");
  }
  return mode;
}

/**
 * Valida a duração escolhida da partida (item 6, 2.2.1). @param {unknown} value @returns {5 | 10 | 15 | 30}
 */
export function assertMatchDurationMinutes(value) {
  if (!MATCH_DURATIONS_MINUTES.includes(value)) {
    throw new MatchError(
      "INVALID_MATCH_DURATION",
      "A duração da partida precisa ser 5, 10, 15 ou 30 minutos.",
      400,
    );
  }
  return value;
}

/** Total de participantes exigido: 8/10/12/14/22 conforme 4v4–7v7 e 11v11 (RF-PAR-002). @param {4 | 5 | 6 | 7 | 11} teamSize */
export function requiredParticipants(teamSize) {
  return assertMatchTeamSize(teamSize) * 2;
}

/**
 * Maioria necessária para concluir o resultado: mais da metade de todos os participantes — 6 de 10
 * (5v5) e 7 de 12 (6v6) (RF-PAR-009). @param {number} participantCount
 */
export function requiredMajority(participantCount) {
  if (!Number.isInteger(participantCount) || participantCount <= 0) {
    throw new MatchError("INVALID_PARTICIPANT_COUNT", "Número de participantes inválido.", 500);
  }
  return Math.floor(participantCount / 2) + 1;
}

/**
 * O outro lado de uma partida. @param {MatchTeam} team @returns {MatchTeam}
 */
export function oppositeTeam(team) {
  return team === "TEAM_A" ? "TEAM_B" : "TEAM_A";
}

/**
 * Sorteia o valor de MMR da partida — um único inteiro entre 45 e 55, aplicado igualmente a todos
 * os vencedores (positivo) e perdedores (negativo) (RF-PAR-010). @param {() => number} [rng]
 */
export function rollMatchMmr(rng = Math.random) {
  const span = MATCH_MMR_MAX - MATCH_MMR_MIN + 1;
  const roll = MATCH_MMR_MIN + Math.floor(rng() * span);
  // Proteção contra um rng() que devolva exatamente 1: mantém o valor dentro da faixa.
  return Math.min(MATCH_MMR_MAX, Math.max(MATCH_MMR_MIN, roll));
}

/**
 * MMR proporcional ao tamanho da partida (item 6, 2.2.1): quanto mais jogadores, maior o ganho/perda.
 * Base 45–55 (referência 5v5) + 3 por passo acima de 5v5 (e −3 abaixo), nunca abaixo de 10. Ex.:
 * 4v4 ≈ 42–52, 6v6 ≈ 48–58, 7v7 ≈ 51–61, 11v11 ≈ 63–73. Aplicado igualmente aos dois lados via
 * resolveMatchMmrOutcomes. Aditivo: quem chamar `rollMatchMmr` sem tamanho segue com 20–25.
 * @param {4 | 5 | 6 | 7 | 11} teamSize @param {() => number} [rng]
 */
export function rollMatchMmrForSize(teamSize, rng = Math.random) {
  assertMatchTeamSize(teamSize);
  const scaled = rollMatchMmr(rng) + (teamSize - 5) * 3;
  return Math.max(10, scaled);
}

/**
 * Gera uma senha de sala de exatamente dois números de `0` a `9` (RF-PAR-007, ajuste 2.2.1 — item 10).
 * @param {() => number} [rng]
 */
export function generateRoomPassword(rng = Math.random) {
  const digit = () => String(Math.min(9, Math.floor(rng() * 10)));
  return `${digit()}${digit()}`;
}

/** @param {number} queueNumber */
export function formatQueueId(queueNumber) {
  return `QUEUE#${String(queueNumber).padStart(3, "0")}`;
}

/**
 * @param {MatchMode} mode @param {number} queueNumber
 * Nome da sala `Partida <NORMAL|MIX> <QUEUE#XXX>` (RF-PAR-007).
 */
export function formatRoomName(mode, queueNumber) {
  return `Partida ${assertMatchMode(mode)} ${formatQueueId(queueNumber)}`;
}

/**
 * Embaralhamento Fisher-Yates. Injetável nos testes por um `rng` determinístico.
 * @template T @param {readonly T[]} items @param {() => number} [rng] @returns {T[]}
 */
export function shuffleInPlaceCopy(items, rng = Math.random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    const bounded = Math.min(index, Math.max(0, swap));
    [copy[index], copy[bounded]] = [copy[bounded], copy[index]];
  }
  return copy;
}

/**
 * @typedef {{ id: string, isGoalkeeper: boolean }} FormationParticipant
 */

/**
 * Confere que o conjunto de participantes pode formar times: total exato e exatamente 2 goleiros
 * (RF-PAR-002). Lança `MatchError` explicando o que falta. @param {FormationParticipant[]} participants
 */
export function assertFormationEligible(participants) {
  const teamSize = participants.length / 2;
  if (!MATCH_TEAM_SIZES.includes(teamSize)) {
    throw new MatchError(
      "MATCH_NOT_FULL",
      "A partida ainda não tem o número exato de participantes.",
      409,
    );
  }
  const goalkeepers = participants.filter((participant) => participant.isGoalkeeper);
  if (goalkeepers.length !== GOALKEEPERS_PER_MATCH) {
    throw new MatchError(
      "MATCH_GOALKEEPERS_REQUIRED",
      "A partida exige exatamente dois goleiros, um em cada lado.",
      409,
    );
  }
  return { teamSize, goalkeepers };
}

/**
 * Distribui os participantes nos dois times no modo MIX: sorteio aleatório, com os dois goleiros
 * obrigatoriamente em lados opostos (RF-PAR-005). Retorna cada participante com seu `team`.
 * @param {FormationParticipant[]} participants
 * @param {{ rng?: () => number }} [options]
 * @returns {Array<{ id: string, isGoalkeeper: boolean, team: MatchTeam }>}
 */
export function formMixTeams(participants, { rng = Math.random } = {}) {
  const { teamSize, goalkeepers } = assertFormationEligible(participants);
  const others = participants.filter((participant) => !participant.isGoalkeeper);
  const shuffledGoalkeepers = shuffleInPlaceCopy(goalkeepers, rng);
  const shuffledOthers = shuffleInPlaceCopy(others, rng);

  /** @type {Map<string, MatchTeam>} */
  const assignment = new Map();
  assignment.set(shuffledGoalkeepers[0].id, "TEAM_A");
  assignment.set(shuffledGoalkeepers[1].id, "TEAM_B");
  shuffledOthers.forEach((participant, index) => {
    // teamSize-1 jogadores de linha por lado (a outra vaga é do goleiro).
    assignment.set(participant.id, index < teamSize - 1 ? "TEAM_A" : "TEAM_B");
  });

  return participants.map((participant) => ({
    ...participant,
    team: /** @type {MatchTeam} */ (assignment.get(participant.id)),
  }));
}

/**
 * @typedef {{ id: string, isGoalkeeper: boolean, team: MatchTeam | null }} PickedParticipant
 */

/**
 * Valida a formação por escolha do modo NORMAL (RF-PAR-005): cada lado com exatamente `teamSize`
 * jogadores e exatamente um goleiro, ninguém sem time. Não lança — devolve o diagnóstico para o
 * controlador decidir se ainda há vaga (pode trocar) ou se travou (times cheios e válidos).
 * @param {PickedParticipant[]} participants @param {4 | 5 | 6 | 7} teamSize
 */
export function evaluateNormalTeams(participants, teamSize) {
  assertMatchTeamSize(teamSize);
  const teamA = participants.filter((participant) => participant.team === "TEAM_A");
  const teamB = participants.filter((participant) => participant.team === "TEAM_B");
  const unassigned = participants.filter((participant) => participant.team === null);
  const goalkeepersA = teamA.filter((participant) => participant.isGoalkeeper).length;
  const goalkeepersB = teamB.filter((participant) => participant.isGoalkeeper).length;

  const teamAFull = teamA.length === teamSize;
  const teamBFull = teamB.length === teamSize;
  const goalkeepersSplit = goalkeepersA === 1 && goalkeepersB === 1;
  const locked =
    unassigned.length === 0 && teamAFull && teamBFull && goalkeepersSplit;

  return Object.freeze({
    teamACount: teamA.length,
    teamBCount: teamB.length,
    unassignedCount: unassigned.length,
    teamAFull,
    teamBFull,
    goalkeepersSplit,
    /** Formação completa e válida: os times devem ser travados. */
    locked,
  });
}

/**
 * Verifica se um participante pode entrar no time `target` no modo NORMAL: só enquanto houver vaga
 * naquele lado e sem colocar dois goleiros no mesmo lado (RF-PAR-005).
 * @param {PickedParticipant[]} participants @param {4 | 5 | 6 | 7} teamSize
 * @param {{ id: string, isGoalkeeper: boolean }} mover @param {MatchTeam} target
 */
export function canPickNormalTeam(participants, teamSize, mover, target) {
  assertMatchTeamSize(teamSize);
  const targetMembers = participants.filter(
    (participant) => participant.team === target && participant.id !== mover.id,
  );
  if (targetMembers.length >= teamSize) return false;
  if (mover.isGoalkeeper && targetMembers.some((participant) => participant.isGoalkeeper)) {
    return false;
  }
  return true;
}

/**
 * @typedef {{ votedTeam: MatchTeam }} MatchVoteLike
 */

/**
 * Apura os votos de resultado (RF-PAR-009). O vencedor é o time que alcançar a maioria de TODOS os
 * participantes (não só de quem votou). @param {MatchVoteLike[]} votes @param {number} participantCount
 */
export function tallyMatchVotes(votes, participantCount) {
  const majority = requiredMajority(participantCount);
  const teamA = votes.filter((vote) => vote.votedTeam === "TEAM_A").length;
  const teamB = votes.filter((vote) => vote.votedTeam === "TEAM_B").length;
  /** @type {MatchTeam | null} */
  let winner = null;
  if (teamA >= majority) winner = "TEAM_A";
  else if (teamB >= majority) winner = "TEAM_B";

  return Object.freeze({
    teamA,
    teamB,
    total: teamA + teamB,
    majority,
    winner,
    decided: winner !== null,
  });
}

/**
 * Distribui o resultado de MMR entre os participantes: vencedores +roll, perdedores −roll
 * (RF-PAR-010). @param {Array<{ profileId: string, discordUserId: string, team: MatchTeam }>} participants
 * @param {MatchTeam} winningTeam @param {number} roll
 */
export function resolveMatchMmrOutcomes(participants, winningTeam, roll) {
  if (!Number.isInteger(roll) || roll <= 0) {
    throw new MatchError("INVALID_MMR_ROLL", "O sorteio de MMR da partida é inválido.", 500);
  }
  return participants.map((participant) => {
    const isWinner = participant.team === winningTeam;
    return Object.freeze({
      profileId: participant.profileId,
      discordUserId: participant.discordUserId,
      isWinner,
      amount: isWinner ? roll : -roll,
    });
  });
}

/** @param {Date} from @param {number} ms */
export function addMs(from, ms) {
  return new Date(from.getTime() + ms);
}

/** Fim do bloqueio de 10 minutos após uma ausência (RF-PAR-004/008). @param {Date} now */
export function getLockoutUntil(now) {
  return addMs(now, LOCKOUT_MS);
}

/**
 * @param {{ until: Date | string }[]} lockouts @param {Date} now
 * Verdadeiro se ainda existir algum bloqueio ativo (o mais recente `until` no futuro).
 */
export function hasActiveLockout(lockouts, now) {
  return (lockouts ?? []).some((lockout) => new Date(lockout.until).getTime() > now.getTime());
}
