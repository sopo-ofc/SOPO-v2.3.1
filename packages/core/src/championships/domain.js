/**
 * Domínio puro dos campeonatos (RF-CAM). Fundação da 1.13.0: constantes de regra, validação de
 * inscrição, estrutura da chave e pontuação. O repositório, o serviço, o painel do organizador no
 * Discord e o app web ficam para a próxima rodada — mas as regras que eles vão aplicar já vivem
 * aqui, testadas isoladamente.
 */

/** @typedef {"EN" | "ES_BR" | "EU"} ChampionshipLanguage */

export const CHAMPIONSHIP_LANGUAGES = Object.freeze(["EN", "ES_BR", "EU"]);
export const CHAMPIONSHIP_TEAM_SIZES = Object.freeze([5, 6]);

/** Exatamente 8 clubes por campeonato; 7 partidas em 2 dias (RF-CAM-002/003). */
export const CHAMPIONSHIP_CLUB_COUNT = 8;
export const CHAMPIONSHIP_MATCH_COUNT = 7;
export const CHAMPIONSHIP_DAYS = 2;

// Pontuação (RF-CLB-001 / RF-CAM-005, confirmado pelo projeto na 1.13.0): a vitória numa partida
// de campeonato dá +1 ponto de clube; o título dá +3 de bônus. No MMR, vencedores ganham +40 e
// perdedores perdem 20 (piso zero). Esses são os ÚNICOS eventos que movem pontos de clube.
export const CHAMPIONSHIP_WIN_POINTS = 1;
export const CHAMPIONSHIP_TITLE_BONUS = 3;
export const CHAMPIONSHIP_WIN_MMR = 40;
export const CHAMPIONSHIP_LOSS_MMR = 20;

/** Intervalo mínimo entre o fim de uma partida e o próximo check-in do mesmo clube (RF-CAM-007). */
export const CHAMPIONSHIP_MATCH_MIN_INTERVAL_MS = 10 * 60 * 1_000;
/** Item 7 (2.2.1): o horário de cada confronto é definido livremente pelo ORGANIZADOR (combinado com
 * os clubes antes) — sem exigência de antecedência mínima. */

export const TERMINAL_CHAMPIONSHIP_STATES = Object.freeze(["COMPLETED", "CANCELLED"]);

export class ChampionshipError extends Error {
  /** @param {string} code @param {string} message @param {number} [statusCode] */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = "ChampionshipError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

/** @param {unknown} teamSize @returns {5 | 6} */
export function assertChampionshipTeamSize(teamSize) {
  if (teamSize !== 5 && teamSize !== 6) {
    throw new ChampionshipError(
      "INVALID_MODALITY",
      "A modalidade do campeonato precisa ser 5v5 ou 6v6.",
    );
  }
  return teamSize;
}

/** @param {unknown} language @returns {ChampionshipLanguage} */
export function assertChampionshipLanguage(language) {
  if (language !== "EN" && language !== "ES_BR" && language !== "EU") {
    throw new ChampionshipError(
      "INVALID_LANGUAGE",
      "O idioma do campeonato precisa ser EN, ES_BR ou EU.",
    );
  }
  return language;
}

/** Mínimo de membros para inscrever: 5 no 5v5, 6 no 6v6 (RF-CAM-002). @param {5 | 6} teamSize */
export function championshipMinMembers(teamSize) {
  return assertChampionshipTeamSize(teamSize);
}

/** @param {string} state */
export function isTerminalChampionshipState(state) {
  return TERMINAL_CHAMPIONSHIP_STATES.includes(state);
}

/**
 * Estrutura fixa da chave (RF-CAM-003): dois lados de quatro clubes. Dia 1 tem as duas partidas
 * iniciais do lado A e a decisão do finalista A; Dia 2 tem as duas do lado B, a decisão do
 * finalista B e a grande final. `feedsFrom` liga cada partida às duas de que depende.
 * @returns {ReadonlyArray<{ slot: string, day: number, side: "A" | "B" | "FINAL", feedsFrom: string[] }>}
 */
export function buildBracketPlan() {
  return Object.freeze([
    Object.freeze({ slot: "A1", day: 1, side: "A", feedsFrom: [] }),
    Object.freeze({ slot: "A2", day: 1, side: "A", feedsFrom: [] }),
    Object.freeze({ slot: "AF", day: 1, side: "A", feedsFrom: ["A1", "A2"] }),
    Object.freeze({ slot: "B1", day: 2, side: "B", feedsFrom: [] }),
    Object.freeze({ slot: "B2", day: 2, side: "B", feedsFrom: [] }),
    Object.freeze({ slot: "BF", day: 2, side: "B", feedsFrom: ["B1", "B2"] }),
    Object.freeze({ slot: "GF", day: 2, side: "FINAL", feedsFrom: ["AF", "BF"] }),
  ]);
}

/** Congela as inscrições quando a 8ª é aprovada (RF-CAM-002). @param {number} approvedCount */
export function shouldFreezeEnrollments(approvedCount) {
  return approvedCount >= CHAMPIONSHIP_CLUB_COUNT;
}

/**
 * Valida a elegibilidade de uma inscrição de clube (RF-CAM-002): quem inscreve precisa ter o cargo
 * `FUNDADOR` e o cargo do clube, ser o fundador atual no banco, e o clube precisa estar ativo, sem
 * regularização, e com o mínimo de membros da modalidade. Lança `ChampionshipError` no primeiro
 * problema; não lança nada se estiver tudo certo.
 * @param {{
 *   hasFounderRole: boolean, hasClubRole: boolean, isDbFounder: boolean,
 *   clubActive: boolean, clubRegularizing: boolean, memberCount: number, teamSize: 5 | 6,
 * }} input
 */
export function assertEnrollmentEligible(input) {
  assertChampionshipTeamSize(input.teamSize);
  if (!input.hasFounderRole || !input.isDbFounder) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_NOT_FOUNDER",
      "Só o fundador do clube pode inscrevê-lo no campeonato.",
      403,
    );
  }
  if (!input.hasClubRole) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_MISSING_CLUB_ROLE",
      "Você precisa ter o cargo do clube que está inscrevendo.",
      403,
    );
  }
  if (!input.clubActive || input.clubRegularizing) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_CLUB_NOT_ELIGIBLE",
      "O clube precisa estar ativo e sem período de regularização para se inscrever.",
      409,
    );
  }
  const minMembers = championshipMinMembers(input.teamSize);
  if (input.memberCount < minMembers) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_NOT_ENOUGH_MEMBERS",
      `O clube precisa de pelo menos ${minMembers} membros para um campeonato ${input.teamSize}v${input.teamSize}.`,
      409,
    );
  }
  return true;
}

/**
 * Distribui os efeitos de uma partida de campeonato disputada (RF-CAM-005): o clube vencedor ganha
 * +1 ponto de clube; cada jogador elegível do vencedor ganha +40 de MMR e cada do perdedor perde
 * 20. Não é soma zero (o total de MMR do servidor pode subir). @param {{ winnerClubId: string, loserClubId: string }} input
 */
export function resolveChampionshipMatchEffects(input) {
  return Object.freeze({
    winnerClubId: input.winnerClubId,
    loserClubId: input.loserClubId,
    winnerClubPoints: CHAMPIONSHIP_WIN_POINTS,
    winnerMmr: CHAMPIONSHIP_WIN_MMR,
    loserMmr: -CHAMPIONSHIP_LOSS_MMR,
  });
}

/**
 * Efeito de um W.O. (RF-CAM-005/007): o adversário avança e recebe +1 ponto de clube; ninguém ganha
 * ou perde MMR. @param {{ advancingClubId: string }} input
 */
export function resolveWalkoverEffects(input) {
  return Object.freeze({
    advancingClubId: input.advancingClubId,
    advancingClubPoints: CHAMPIONSHIP_WIN_POINTS,
    mmr: 0,
  });
}

// ───────────────────────────── Camada de disputa (RF-CAM-006 a RF-CAM-011) ─────────────────────
// A fundação da 1.13.0 cobriu inscrição, chave e pontuação. Estas funções, adicionadas na 1.14.0,
// completam a lógica pura de que o repositório e o painel precisam para efetivamente disputar o
// campeonato: sorteio da chave, avanço do vencedor, sala do jogo, escalação e conferência dos dois
// registros de resultado. Continuam puras e testáveis isoladamente com `node`.

/** Nome fixo da sala de todo confronto de campeonato (RF-CAM-006). */
export const CHAMPIONSHIP_ROOM_NAME = "STRIKERS CLUB";
/** Até três reservas por clube em cada confronto (RF-CAM-010). */
export const CHAMPIONSHIP_MAX_RESERVES = 3;
/**
 * Bloco estimado de uma partida (2×10 min + intervalo + possível prorrogação) usado só para validar
 * a programação: um confronto dependente precisa começar depois do bloco do anterior mais o intervalo
 * mínimo de 10 min (RF-CAM-007/008). Não cronometra o jogo real — serve de piso de agenda.
 */
export const CHAMPIONSHIP_MATCH_BLOCK_MS = 30 * 60 * 1_000;
/** Os quatro confrontos iniciais (sem dependência) da chave. */
export const INITIAL_BRACKET_SLOTS = Object.freeze(["A1", "A2", "B1", "B2"]);

/**
 * Ordem de semeadura por classificação para a chave de 8 (item 7, 2.2.1): índices na lista de clubes
 * JÁ ORDENADA por posição (0 = 1º colocado … 7 = 8º). Distribui como A1=1º×8º, A2=4º×5º, B1=2º×7º,
 * B2=3º×6º — os dois primeiros ficam em lados opostos e só podem se encontrar na grande final, e a
 * posição na liga vira vantagem no chaveamento (usado só na transição do HÍBRIDO liga→mata-mata).
 */
export const SEEDED_BRACKET_ORDER = Object.freeze([0, 7, 3, 4, 1, 6, 2, 5]);

/** Quantidade de titulares conforme a modalidade (RF-CAM-010). @param {5 | 6} teamSize */
export function championshipStarterCount(teamSize) {
  return assertChampionshipTeamSize(teamSize);
}

/**
 * Senha aleatória de exatamente duas letras minúsculas de `a` a `z` (RF-CAM-006). Mesmo formato da
 * senha das partidas comuns; injetável nos testes por um `rng` determinístico. @param {() => number} [rng]
 */
export function generateChampionshipRoomPassword(rng = Math.random) {
  const letter = () => String.fromCharCode(97 + Math.min(25, Math.floor(rng() * 26)));
  return `${letter()}${letter()}`;
}

/**
 * Para onde vai o vencedor de um `slot` na chave (RF-CAM-003): o confronto seguinte e se ele entra
 * como mandante (`home`) ou visitante (`away`). `GF` não alimenta ninguém (é a final). Retorna null
 * para a final ou para um slot desconhecido.
 * @param {string} slot @returns {{ slot: string, as: "home" | "away" } | null}
 */
export function nextSlotFor(slot) {
  switch (slot) {
    case "A1":
      return { slot: "AF", as: "home" };
    case "A2":
      return { slot: "AF", as: "away" };
    case "B1":
      return { slot: "BF", as: "home" };
    case "B2":
      return { slot: "BF", as: "away" };
    case "AF":
      return { slot: "GF", as: "home" };
    case "BF":
      return { slot: "GF", as: "away" };
    default:
      return null;
  }
}

/**
 * Os dois confrontos que alimentam um `slot` dependente, na ordem [mandante, visitante]. Retorna
 * null para os slots iniciais (que não dependem de ninguém). @param {string} slot
 * @returns {[string, string] | null}
 */
export function bracketFeeders(slot) {
  switch (slot) {
    case "AF":
      return ["A1", "A2"];
    case "BF":
      return ["B1", "B2"];
    case "GF":
      return ["AF", "BF"];
    default:
      return null;
  }
}

/**
 * Sorteio auditável da chave (RF-CAM-003): recebe exatamente 8 posições de clube (um id de clube ou
 * `null` para uma vaga `DESISTENTE`), embaralha e distribui nos quatro confrontos iniciais como
 * pares (mandante, visitante). Uma vaga `null` vira um W.O. natural a favor do adversário sorteado,
 * sem escolha manual de quem recebe. @param {ReadonlyArray<string | null>} entrantSlots
 * @param {() => number} [rng] @returns {Array<{ slot: string, homeClubId: string | null, awayClubId: string | null }>}
 */
export function seedBracket(entrantSlots, rng = Math.random, { seeded = false } = {}) {
  if (entrantSlots.length !== CHAMPIONSHIP_CLUB_COUNT) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_BRACKET_SIZE",
      `A chave precisa de exatamente ${CHAMPIONSHIP_CLUB_COUNT} posições.`,
      409,
    );
  }
  const nonNull = entrantSlots.filter((id) => id !== null);
  if (new Set(nonNull).size !== nonNull.length) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_BRACKET_DUPLICATE",
      "Um clube não pode ocupar duas posições na mesma chave.",
      409,
    );
  }
  // Semeado por classificação (HÍBRIDO): reordena os clubes JÁ ordenados por posição na tabela nas
  // posições do chaveamento (1º×8º, 4º×5º, 2º×7º, 3º×6º). Sem `seeded`, mantém o sorteio auditável.
  const ordered = seeded
    ? SEEDED_BRACKET_ORDER.map((rank) => entrantSlots[rank] ?? null)
    : shuffleBracket(entrantSlots, rng);
  return INITIAL_BRACKET_SLOTS.map((slot, index) =>
    Object.freeze({
      slot,
      homeClubId: ordered[index * 2] ?? null,
      awayClubId: ordered[index * 2 + 1] ?? null,
    }),
  );
}

/**
 * Fisher-Yates puro (cópia), com o mesmo cuidado de limites do embaralhamento das partidas.
 * @template T @param {readonly T[]} items @param {() => number} [rng] @returns {T[]}
 */
function shuffleBracket(items, rng = Math.random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    const bounded = Math.min(index, Math.max(0, swap));
    [copy[index], copy[bounded]] = [copy[bounded], copy[index]];
  }
  return copy;
}

/**
 * Valida uma escalação (RF-CAM-010): exatamente `teamSize` titulares, até 3 reservas, sem repetir um
 * jogador entre titulares/reservas nem dentro de cada lista. Lança `ChampionshipError` no primeiro
 * problema. @param {{ starters: string[], reserves: string[], teamSize: 5 | 6 }} input
 */
export function assertLineup(input) {
  const starterCount = championshipStarterCount(input.teamSize);
  if (input.starters.length !== starterCount) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_LINEUP_STARTERS",
      `A escalação precisa de exatamente ${starterCount} titulares.`,
      400,
    );
  }
  if (input.reserves.length > CHAMPIONSHIP_MAX_RESERVES) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_LINEUP_RESERVES",
      `São permitidos no máximo ${CHAMPIONSHIP_MAX_RESERVES} reservas.`,
      400,
    );
  }
  const all = [...input.starters, ...input.reserves];
  if (new Set(all).size !== all.length) {
    throw new ChampionshipError(
      "CHAMPIONSHIP_LINEUP_DUPLICATE",
      "Um jogador não pode aparecer duas vezes na escalação.",
      400,
    );
  }
  return true;
}

/**
 * Confere se os dois registros oficiais de resultado coincidem (RF-CAM-011): mesmo vencedor, mesmo
 * placar agregado (mandante/visitante do confronto) e mesma forma de decisão. Só quando coincidem o
 * resultado é aplicado; divergência leva a `RESULTADO DIVERGENTE`.
 * @param {{ winnerClubId: string, homeScore: number, awayScore: number, decisionType: string }} a
 * @param {{ winnerClubId: string, homeScore: number, awayScore: number, decisionType: string }} b
 */
export function submissionsAgree(a, b) {
  return (
    a.winnerClubId === b.winnerClubId &&
    a.homeScore === b.homeScore &&
    a.awayScore === b.awayScore &&
    a.decisionType === b.decisionType
  );
}

/**
 * Valida a agenda completa da chave antes da publicação (RF-CAM-007/009): as 7 posições precisam ter
 * dia e horário; o dia precisa bater com o plano; e cada confronto dependente precisa começar pelo
 * menos um bloco de partida + 10 min depois de CADA confronto que o alimenta, em qualquer caminho da
 * chave. Devolve `{ ok, violations }` em vez de lançar, para o painel listar tudo que falta.
 * @param {Array<{ slot: string, day: number | null, scheduledAtMs: number | null }>} schedules
 */
export function validateBracketSchedule(schedules) {
  const plan = buildBracketPlan();
  const bySlot = new Map(schedules.map((entry) => [entry.slot, entry]));
  /** @type {string[]} */
  const violations = [];

  for (const planned of plan) {
    const entry = bySlot.get(planned.slot);
    if (!entry || entry.scheduledAtMs === null || entry.day === null) {
      violations.push(`O confronto ${planned.slot} ainda não tem dia e horário definidos.`);
      continue;
    }
    if (entry.day !== planned.day) {
      violations.push(`O confronto ${planned.slot} precisa acontecer no dia ${planned.day}.`);
    }
    for (const feederSlot of planned.feedsFrom) {
      const feeder = bySlot.get(feederSlot);
      if (!feeder || feeder.scheduledAtMs === null) continue;
      const earliest =
        feeder.scheduledAtMs + CHAMPIONSHIP_MATCH_BLOCK_MS + CHAMPIONSHIP_MATCH_MIN_INTERVAL_MS;
      if (entry.scheduledAtMs < earliest) {
        violations.push(
          `O confronto ${planned.slot} precisa começar pelo menos 40 minutos depois do início de ${feederSlot}.`,
        );
      }
    }
  }
  return Object.freeze({ ok: violations.length === 0, violations: Object.freeze(violations) });
}

// ─────────────────────────────────────────────────────────────────────────────
// Formato Ida-e-Volta / liga (RF-CAM, 2.0.0). Além do mata-mata (KNOCKOUT), um campeonato pode ser
// uma LIGA de pontos corridos (ROUND_ROBIN): todos contra todos, ida e volta, com a MESMA pontuação
// (+1 por vitória de partida; +3 e título ao campeão). O campeão é o líder da tabela ao fim das
// rodadas. Domínio puro e testável; o serviço/Discord/site aplicam estas regras.
// ─────────────────────────────────────────────────────────────────────────────

/** @typedef {"KNOCKOUT" | "ROUND_ROBIN" | "HYBRID"} ChampionshipFormat */
export const CHAMPIONSHIP_FORMATS = Object.freeze(["KNOCKOUT", "ROUND_ROBIN", "HYBRID"]);

/** @param {unknown} format @returns {ChampionshipFormat} */
export function assertChampionshipFormat(format) {
  if (format !== "KNOCKOUT" && format !== "ROUND_ROBIN" && format !== "HYBRID") {
    throw new ChampionshipError(
      "INVALID_FORMAT",
      "O formato precisa ser KNOCKOUT (mata-mata), ROUND_ROBIN (liga) ou HYBRID (liga + mata-mata).",
    );
  }
  return format;
}

/** Uma LIGA (ida e volta) aceita até 16 clubes — o dobro do mata-mata (8). Confirmado no projeto. */
export const CHAMPIONSHIP_ROUND_ROBIN_MAX_CLUBS = 16;

/** Teto de clubes conforme o formato: 8 no mata-mata, 16 na liga e no HÍBRIDO (2.2.1). O híbrido roda
 * como liga (até 16) e, ao fim, os 8 primeiros vão para o mata-mata. @param {ChampionshipFormat} format */
export function championshipMaxClubs(format) {
  const resolved = assertChampionshipFormat(format);
  return resolved === "ROUND_ROBIN" || resolved === "HYBRID"
    ? CHAMPIONSHIP_ROUND_ROBIN_MAX_CLUBS
    : CHAMPIONSHIP_CLUB_COUNT;
}

/**
 * Item 7 (2.2.1) — formato HÍBRIDO: os N primeiros da classificação da fase de liga que avançam para
 * o mata-mata. Reusa `computeLeagueStandings` (já ordena por pontos, saldo e critérios de desempate).
 * Por padrão pega os 8 primeiros (tamanho das quartas de final). @param {string[]} clubIds
 * @param {any[]} matches @param {number} [count] @returns {string[]}
 */
export function topClubIdsFromStandings(clubIds, matches, count = CHAMPIONSHIP_CLUB_COUNT) {
  return computeLeagueStandings(clubIds, matches)
    .slice(0, count)
    .map((row) => row.clubId);
}

/** Congela as inscrições ao atingir o teto do formato (8 no mata-mata, 16 na liga, RF-CAM-002).
 * @param {ChampionshipFormat} format @param {number} approvedCount */
export function shouldFreezeEnrollmentsForFormat(format, approvedCount) {
  return approvedCount >= championshipMaxClubs(format);
}

/** Total de jogos de uma liga: todos contra todos (ida e volta dobra). @param {number} clubCount */
export function roundRobinMatchCount(clubCount, homeAndAway = true) {
  const single = (clubCount * (clubCount - 1)) / 2;
  return homeAndAway ? single * 2 : single;
}

/**
 * Gera as rodadas de uma liga (método do círculo). Cada clube joga contra todos; com `homeAndAway`
 * (padrão), há o returno com o mando invertido. Número ímpar de clubes ganha um "bye" por rodada.
 * `day` = número da rodada; `slot` é único e ordenável (RxxMy).
 * @param {string[]} clubIds
 * @param {{ homeAndAway?: boolean }} [options]
 * @returns {ReadonlyArray<{ slot: string, day: number, homeClubId: string, awayClubId: string }>}
 */
export function generateRoundRobinFixtures(clubIds, options = {}) {
  const homeAndAway = options.homeAndAway !== false;
  const ids = [...clubIds];
  if (ids.length < 2) {
    throw new ChampionshipError("LEAGUE_TOO_SMALL", "A liga precisa de pelo menos 2 clubes.", 400);
  }
  /** @type {(string | null)[]} */
  const teams = ids.slice();
  if (teams.length % 2 !== 0) teams.push(null); // bye para número ímpar
  const n = teams.length;
  const roundsPerLeg = n - 1;
  const arr = teams.slice();
  /** @type {{ round: number, home: string, away: string }[]} */
  const legOne = [];
  for (let r = 0; r < roundsPerLeg; r += 1) {
    for (let i = 0; i < n / 2; i += 1) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a !== null && b !== null) {
        // Alterna o mando por rodada para o mesmo clube não jogar sempre em casa.
        const [home, away] = r % 2 === 0 ? [a, b] : [b, a];
        legOne.push({ round: r + 1, home, away });
      }
    }
    // Rotação do círculo: mantém arr[0] fixo e gira o resto.
    arr.splice(1, 0, /** @type {string | null} */ (arr.pop()));
  }
  /** @type {{ round: number, home: string, away: string }[]} */
  const fixtures = legOne.slice();
  if (homeAndAway) {
    for (const f of legOne) {
      fixtures.push({ round: f.round + roundsPerLeg, home: f.away, away: f.home });
    }
  }
  const perRound = new Map();
  return Object.freeze(
    fixtures.map((f) => {
      const m = (perRound.get(f.round) ?? 0) + 1;
      perRound.set(f.round, m);
      return Object.freeze({
        slot: `R${String(f.round).padStart(2, "0")}M${m}`,
        day: f.round,
        homeClubId: f.home,
        awayClubId: f.away,
      });
    }),
  );
}

/**
 * Monta a tabela de classificação de uma liga a partir das partidas concluídas (com placar e
 * vencedor). Não há empate neste jogo (todo confronto tem vencedor por gol de ouro/pênaltis), então
 * pontos = vitórias × CHAMPIONSHIP_WIN_POINTS. Ordena por pontos, saldo, gols pró e vitórias.
 * @param {string[]} clubIds
 * @param {ReadonlyArray<{ homeClubId?: string | null, awayClubId?: string | null, homeScore?: number | null, awayScore?: number | null, winnerClubId?: string | null }>} matches
 */
export function computeLeagueStandings(clubIds, matches) {
  const table = new Map();
  for (const id of clubIds) {
    table.set(id, {
      clubId: id,
      played: 0,
      wins: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDiff: 0,
      points: 0,
    });
  }
  for (const match of matches) {
    if (!match.winnerClubId || match.homeScore == null || match.awayScore == null) continue;
    const home = table.get(match.homeClubId);
    const away = table.get(match.awayClubId);
    if (!home || !away) continue;
    home.played += 1;
    away.played += 1;
    home.goalsFor += match.homeScore;
    home.goalsAgainst += match.awayScore;
    away.goalsFor += match.awayScore;
    away.goalsAgainst += match.homeScore;
    if (match.winnerClubId === match.homeClubId) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
  }
  const rows = [...table.values()];
  for (const row of rows) {
    row.goalDiff = row.goalsFor - row.goalsAgainst;
    row.points = row.wins * CHAMPIONSHIP_WIN_POINTS;
  }
  rows.sort(
    (a, b) =>
      b.points - a.points ||
      b.goalDiff - a.goalDiff ||
      b.goalsFor - a.goalsFor ||
      b.wins - a.wins ||
      String(a.clubId).localeCompare(String(b.clubId)),
  );
  return rows;
}

/** Campeão da liga = líder da tabela. @param {string[]} clubIds @param {any[]} matches */
export function resolveLeagueChampion(clubIds, matches) {
  const standings = computeLeagueStandings(clubIds, matches);
  return standings.length > 0 ? standings[0].clubId : null;
}

/** Liga concluída quando toda partida tem vencedor. @param {ReadonlyArray<{ winnerClubId?: string | null }>} matches */
export function isLeagueComplete(matches) {
  return matches.length > 0 && matches.every((match) => Boolean(match.winnerClubId));
}

// ─────────────────────────────────────────────────────────────────────────────
// Mata-mata de IDA E VOLTA (RF-CAM, 2.0.0). O mata-mata (formato KNOCKOUT) segue eliminatório
// (8 clubes, 2 lados de 4), mas cada confronto tem DOIS jogos (casa e fora): 7 confrontos × 2 = 14
// partidas. Quem avança é decidido pelo AGREGADO; empate no agregado vai direto para a decisão do
// 2º jogo (sem gols fora). Pontuação e título seguem iguais. Domínio puro e testável.
// ─────────────────────────────────────────────────────────────────────────────

/** Cada confronto do mata-mata tem 2 jogos (ida e volta). */
export const CHAMPIONSHIP_KNOCKOUT_LEGS = 2;
/** Total de partidas do mata-mata de ida e volta: 7 confrontos × 2 jogos. */
export const CHAMPIONSHIP_TWO_LEGGED_MATCH_COUNT =
  CHAMPIONSHIP_MATCH_COUNT * CHAMPIONSHIP_KNOCKOUT_LEGS;

/**
 * Chave de ida e volta: os mesmos 7 confrontos do mata-mata, cada um com 2 jogos (leg 1 e leg 2; o
 * slot da volta recebe o sufixo "V"). `tie` agrupa os dois jogos; `feedsFrom` liga cada confronto
 * aos confrontos de que depende (pelo vencedor no agregado). `day` = rodada (piso de agenda).
 * @returns {ReadonlyArray<{ slot: string, tie: string, leg: 1 | 2, day: number, side: "A" | "B" | "FINAL", feedsFrom: string[] }>}
 */
export function buildTwoLeggedBracketPlan() {
  /** @type {{ tie: string, side: "A" | "B" | "FINAL", depth: number, feedsFrom: string[] }[]} */
  const ties = [
    { tie: "A1", side: "A", depth: 0, feedsFrom: [] },
    { tie: "A2", side: "A", depth: 0, feedsFrom: [] },
    { tie: "B1", side: "B", depth: 0, feedsFrom: [] },
    { tie: "B2", side: "B", depth: 0, feedsFrom: [] },
    { tie: "AF", side: "A", depth: 1, feedsFrom: ["A1", "A2"] },
    { tie: "BF", side: "B", depth: 1, feedsFrom: ["B1", "B2"] },
    { tie: "GF", side: "FINAL", depth: 2, feedsFrom: ["AF", "BF"] },
  ];
  const plan = [];
  for (const t of ties) {
    for (const leg of /** @type {(1 | 2)[]} */ ([1, 2])) {
      plan.push(
        Object.freeze({
          slot: leg === 1 ? t.tie : `${t.tie}V`,
          tie: t.tie,
          leg,
          day: t.depth * 2 + leg,
          side: t.side,
          feedsFrom: Object.freeze([...t.feedsFrom]),
        }),
      );
    }
  }
  return Object.freeze(plan);
}

/** Gols de um clube num jogo. @param {any} leg @param {string} clubId */
function legGoalsFor(leg, clubId) {
  if (leg.homeClubId === clubId) return leg.homeScore ?? 0;
  if (leg.awayClubId === clubId) return leg.awayScore ?? 0;
  return 0;
}

/**
 * Resolve um confronto de ida e volta pelo agregado. Regra: maior agregado avança; empate no
 * agregado vai DIRETO para a decisão do 2º jogo (gol de ouro/pênaltis já garantem 1 vencedor por
 * partida), SEM regra de gols fora (decisão do projeto). Exige os dois jogos concluídos.
 * @param {{ homeClubId: string, awayClubId: string, homeScore: number|null, awayScore: number|null, winnerClubId: string|null }} firstLeg
 * @param {{ homeClubId: string, awayClubId: string, homeScore: number|null, awayScore: number|null, winnerClubId: string|null }} secondLeg
 * @returns {{ winnerClubId: string, aggregate: Record<string, number>, tiebreak: "AGGREGATE" | "SECOND_LEG" }}
 */
export function resolveTieAggregate(firstLeg, secondLeg) {
  for (const leg of [firstLeg, secondLeg]) {
    if (leg.homeScore == null || leg.awayScore == null) {
      throw new ChampionshipError(
        "TIE_INCOMPLETE",
        "Os dois jogos do confronto precisam estar concluídos.",
        409,
      );
    }
  }
  const x = firstLeg.homeClubId;
  const y = firstLeg.awayClubId;
  const aggX = legGoalsFor(firstLeg, x) + legGoalsFor(secondLeg, x);
  const aggY = legGoalsFor(firstLeg, y) + legGoalsFor(secondLeg, y);
  const aggregate = { [x]: aggX, [y]: aggY };
  if (aggX !== aggY) {
    return { winnerClubId: aggX > aggY ? x : y, aggregate, tiebreak: "AGGREGATE" };
  }
  // Empate no agregado → decide o vencedor do 2º jogo (sem gols fora).
  return {
    winnerClubId: /** @type {string} */ (secondLeg.winnerClubId),
    aggregate,
    tiebreak: "SECOND_LEG",
  };
}

/** Sufixo do slot do 2º jogo (volta) de um confronto de ida e volta. */
export const CHAMPIONSHIP_SECOND_LEG_SUFFIX = "V";

/**
 * Confronto (`tie`) a que um slot pertence: a volta carrega o sufixo "V", a ida é o próprio nome. Os
 * slots da liga (RxxMy) e os do mata-mata de jogo único legado devolvem a si mesmos.
 * @param {string} slot
 */
export function tieOfSlot(slot) {
  return slot.endsWith(CHAMPIONSHIP_SECOND_LEG_SUFFIX) ? slot.slice(0, -1) : slot;
}

/** Os dois slots de um confronto de ida e volta, na ordem [ida, volta]. @param {string} tie
 * @returns {[string, string]} */
export function legSlotsForTie(tie) {
  return [tie, `${tie}${CHAMPIONSHIP_SECOND_LEG_SUFFIX}`];
}

/**
 * Semeia a chave de ida e volta a partir do sorteio dos 8 clubes: as 14 posições, com os 4 confrontos
 * da 1ª rodada preenchidos (mando INVERTIDO na volta) e os dependentes (AF/BF/GF) a definir.
 * @param {ReadonlyArray<string | null>} entrantSlots @param {() => number} [rng]
 * @returns {ReadonlyArray<{ slot: string, homeClubId: string | null, awayClubId: string | null }>}
 */
export function seedTwoLeggedInitials(entrantSlots, rng = Math.random, { seeded = false } = {}) {
  const drawnByTie = new Map(
    seedBracket(entrantSlots, rng, { seeded }).map((seed) => [seed.slot, seed]),
  );
  return Object.freeze(
    buildTwoLeggedBracketPlan().map((fixture) => {
      const seed = drawnByTie.get(fixture.tie);
      if (!seed) return Object.freeze({ slot: fixture.slot, homeClubId: null, awayClubId: null });
      return Object.freeze(
        fixture.leg === 1
          ? { slot: fixture.slot, homeClubId: seed.homeClubId, awayClubId: seed.awayClubId }
          : { slot: fixture.slot, homeClubId: seed.awayClubId, awayClubId: seed.homeClubId },
      );
    }),
  );
}

/**
 * Quem avança num confronto de ida e volta, cobrindo também o W.O. Com os dois placares registrados,
 * decide pelo agregado (`resolveTieAggregate`). Se algum jogo foi W.O. — que dá vencedor mas NÃO
 * registra placar —, o agregado não existe: aí decide quem ganhou os dois jogos e, se cada clube
 * ganhou um, o vencedor do 2º jogo (mesma regra do empate no agregado).
 * @param {{ homeClubId: string, awayClubId: string, homeScore: number|null, awayScore: number|null, winnerClubId: string|null }} firstLeg
 * @param {{ homeClubId: string, awayClubId: string, homeScore: number|null, awayScore: number|null, winnerClubId: string|null }} secondLeg
 * @returns {{ winnerClubId: string, aggregate: Record<string, number> | null, tiebreak: "AGGREGATE" | "SECOND_LEG" | "WALKOVER_LEGS" }}
 */
export function resolveTieWinner(firstLeg, secondLeg) {
  if (!firstLeg.winnerClubId || !secondLeg.winnerClubId) {
    throw new ChampionshipError(
      "TIE_INCOMPLETE",
      "Os dois jogos do confronto precisam ter vencedor.",
      409,
    );
  }
  const bothScored = [firstLeg, secondLeg].every(
    (leg) => leg.homeScore != null && leg.awayScore != null,
  );
  if (bothScored) return resolveTieAggregate(firstLeg, secondLeg);
  if (firstLeg.winnerClubId === secondLeg.winnerClubId) {
    return { winnerClubId: firstLeg.winnerClubId, aggregate: null, tiebreak: "WALKOVER_LEGS" };
  }
  return { winnerClubId: secondLeg.winnerClubId, aggregate: null, tiebreak: "SECOND_LEG" };
}

/**
 * Agenda da chave de ida e volta (RF-CAM-007/009): as 14 posições precisam de dia e horário; o dia
 * precisa bater com o plano; a volta vem depois da ida do mesmo confronto; e a ida de um confronto
 * dependente vem depois dos DOIS jogos de cada confronto que o alimenta (o agregado só sai com os
 * dois). Devolve `{ ok, violations }` como a versão de jogo único.
 * @param {Array<{ slot: string, day: number | null, scheduledAtMs: number | null }>} schedules
 */
export function validateTwoLeggedSchedule(schedules) {
  const plan = buildTwoLeggedBracketPlan();
  const bySlot = new Map(schedules.map((entry) => [entry.slot, entry]));
  /** @type {string[]} */
  const violations = [];

  for (const planned of plan) {
    const entry = bySlot.get(planned.slot);
    if (!entry || entry.scheduledAtMs === null || entry.day === null) {
      violations.push(`O confronto ${planned.slot} ainda não tem dia e horário definidos.`);
      continue;
    }
    if (entry.day !== planned.day) {
      violations.push(`O confronto ${planned.slot} precisa acontecer no dia ${planned.day}.`);
    }
    // A volta vem depois da ida; e todo confronto dependente vem depois dos dois jogos dos que o alimentam.
    const earlierSlots = planned.leg === 2 ? [planned.tie] : [];
    for (const feeder of planned.feedsFrom) earlierSlots.push(...legSlotsForTie(feeder));
    for (const earlier of earlierSlots) {
      const before = bySlot.get(earlier);
      if (!before || before.scheduledAtMs === null) continue;
      const earliest =
        before.scheduledAtMs + CHAMPIONSHIP_MATCH_BLOCK_MS + CHAMPIONSHIP_MATCH_MIN_INTERVAL_MS;
      if (entry.scheduledAtMs < earliest) {
        violations.push(
          `O confronto ${planned.slot} precisa começar pelo menos 40 minutos depois do início de ${earlier}.`,
        );
      }
    }
  }
  return Object.freeze({ ok: violations.length === 0, violations: Object.freeze(violations) });
}

/**
 * Valida a agenda conforme o formato do campeonato (2.0.0), para o painel e a API terem um único
 * ponto de chamada. Na LIGA não há dependência entre rodadas (nenhuma partida espera outra) e são
 * dezenas de jogos, então o horário é opcional e combinado no canal dos fundadores — nada a validar.
 * No mata-mata, usa o plano de ida e volta quando a chave tem slots de volta, e o de jogo único nas
 * chaves legadas.
 * @param {"KNOCKOUT" | "ROUND_ROBIN"} format
 * @param {Array<{ slot: string, day: number | null, scheduledAtMs: number | null }>} schedules
 */
export function validateChampionshipSchedule(format, schedules) {
  if (assertChampionshipFormat(format) === "ROUND_ROBIN") {
    return Object.freeze({ ok: true, violations: Object.freeze([]) });
  }
  const isTwoLegged = schedules.some((entry) =>
    entry.slot.endsWith(CHAMPIONSHIP_SECOND_LEG_SUFFIX),
  );
  return isTwoLegged ? validateTwoLeggedSchedule(schedules) : validateBracketSchedule(schedules);
}
