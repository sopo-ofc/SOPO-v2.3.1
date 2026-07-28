import {
  isLeaguePromotionEligible,
  LEAGUE_MAX_CLUBS_PER_DIVISION,
  LEAGUE_MIN_ACTIVE_CLUBS_FOR_MOVEMENT,
  shouldRunBimonthlyPointsReset,
  shouldRunWeeklyReorganization,
} from "@sopo/core";

const BOUNDARIES = /** @type {const} */ ([
  ["LEAGUE_A", "LEAGUE_B"],
  ["LEAGUE_B", "LEAGUE_C"],
  ["LEAGUE_C", "LEAGUE_D"],
]);

/**
 * Ordena clubes pelo desempate de RF-CLB-004: pontos do mês, títulos do mês, vitórias de
 * campeonato do mês, saldo de gols do mês, gols marcados do mês e, por fim, sorteio automático
 * entre quem ainda estiver empatado em tudo isso. O sorteio é registrado (posição sorteada) para
 * ficar auditável, mesmo sem ser reproduzível determinística.
 * @param {any[]} clubs
 */
export function rankClubs(clubs) {
  const withGoalDifference = clubs.map((club) => ({
    ...club,
    goalDifference: club.monthlyGoalsFor - club.monthlyGoalsAgainst,
  }));

  withGoalDifference.sort(
    (a, b) =>
      b.clubPoints - a.clubPoints ||
      b.monthlyTitles - a.monthlyTitles ||
      b.monthlyMatchWins - a.monthlyMatchWins ||
      b.goalDifference - a.goalDifference ||
      b.monthlyGoalsFor - a.monthlyGoalsFor,
  );

  // Agrupa corridas totalmente empatadas (mesmos critérios acima) e sorteia a ordem só dentro de
  // cada grupo, preservando a ordem já decidida entre grupos diferentes.
  const ranked = [];
  const tieBreakClubIds = new Set();
  let index = 0;
  while (index < withGoalDifference.length) {
    let end = index + 1;
    while (
      end < withGoalDifference.length &&
      withGoalDifference[end].clubPoints === withGoalDifference[index].clubPoints &&
      withGoalDifference[end].monthlyTitles === withGoalDifference[index].monthlyTitles &&
      withGoalDifference[end].monthlyMatchWins === withGoalDifference[index].monthlyMatchWins &&
      withGoalDifference[end].goalDifference === withGoalDifference[index].goalDifference &&
      withGoalDifference[end].monthlyGoalsFor === withGoalDifference[index].monthlyGoalsFor
    ) {
      end += 1;
    }
    const group = withGoalDifference.slice(index, end);
    if (group.length > 1) {
      for (const club of group) tieBreakClubIds.add(club.id);
      for (let i = group.length - 1; i > 0; i -= 1) {
        const swapIndex = Math.floor(Math.random() * (i + 1));
        [group[i], group[swapIndex]] = [group[swapIndex], group[i]];
      }
    }
    ranked.push(...group);
    index = end;
  }

  return { ranked, tieBreakClubIds };
}

/**
 * Repositório da manutenção de ligas (RF-CLB-003/004, cadências ajustadas na 1.13.0). São duas
 * operações independentes: a **reorganização semanal** (1º de cada liga sobe, último desce — sem
 * zerar pontos) e o **reset de pontos bimestral** (zera pontos, clubes permanecem na liga). Cada
 * uma tem uma guarda em `SystemSetting` (`club-weekly-reorg:{guildId}` / `club-points-reset:{guildId}`)
 * lida e reescrita dentro da MESMA transação Serializable, guardando o instante da última execução:
 * a checagem de "já está na hora?" é refeita dentro da transação (autoritativa), então dois ticks
 * concorrentes ou uma queda no meio nunca aplicam duas vezes nem deixam estado parcial.
 * @param {import("./generated/prisma/client.ts").PrismaClient} client
 */
export function createLeagueRepository(client) {
  return Object.freeze({
    /**
     * Reorganização semanal das ligas (RF-CLB-003): promove o 1º e rebaixa o último em cada
     * fronteira e troca com a bacia de excedentes, SEM zerar pontos. Só roda se já se passou pelo
     * menos uma semana desde a última. @param {{ guildId: string, now: Date }} input
     */
    async runWeeklyReorganization(input) {
      return client.$transaction(
        async (transaction) => {
          const guardKey = `club-weekly-reorg:${input.guildId}`;
          const guard = await transaction.systemSetting.findUnique({ where: { key: guardKey } });
          const guardValue = /** @type {{ ranAt?: string } | null} */ (guard?.value ?? null);
          if (!shouldRunWeeklyReorganization(guardValue?.ranAt ?? null, input.now)) {
            return { ran: false, entries: [] };
          }
          const closingMonth = input.now.toISOString().slice(0, 10);

          const clubs = await transaction.club.findMany({
            where: { guildId: input.guildId, status: { in: ["PROVISIONING", "ACTIVE"] } },
            select: {
              id: true,
              league: true,
              clubPoints: true,
              monthlyTitles: true,
              monthlyMatchWins: true,
              monthlyGoalsFor: true,
              monthlyGoalsAgainst: true,
              approvedAt: true,
            },
          });

          /** @type {Map<string, any[]>} */
          const leagueClubs = new Map([
            ["LEAGUE_A", []],
            ["LEAGUE_B", []],
            ["LEAGUE_C", []],
            ["LEAGUE_D", []],
          ]);
          const waitlistClubs = [];
          for (const club of clubs) {
            if (club.league === "WAITING_LEAGUE_D") waitlistClubs.push(club);
            else leagueClubs.get(club.league)?.push(club);
          }

          /** @type {Map<string, { league: string, position: number, tieBreak: boolean }>} */
          const initialStanding = new Map();
          for (const [league, list] of leagueClubs) {
            const { ranked, tieBreakClubIds } = rankClubs(list);
            leagueClubs.set(league, ranked);
            ranked.forEach((club, position) => {
              initialStanding.set(club.id, {
                league,
                position: position + 1,
                tieBreak: tieBreakClubIds.has(club.id),
              });
            });
          }
          {
            const { ranked, tieBreakClubIds } = rankClubs(waitlistClubs);
            for (let i = 0; i < ranked.length; i += 1) {
              waitlistClubs[i] = ranked[i];
            }
            ranked.forEach((club, position) => {
              initialStanding.set(club.id, {
                league: "WAITING_LEAGUE_D",
                position: position + 1,
                tieBreak: tieBreakClubIds.has(club.id),
              });
            });
          }

          /** @type {Map<string, { league: string, movement: string }>} */
          const movements = new Map();
          const moveClub = (club, newLeague, movement) => {
            club.league = newLeague;
            movements.set(club.id, { league: newLeague, movement });
          };

          for (const [upper, lower] of BOUNDARIES) {
            const { ranked: upperRanked } = rankClubs(leagueClubs.get(upper) ?? []);
            const { ranked: lowerRanked } = rankClubs(leagueClubs.get(lower) ?? []);
            leagueClubs.set(upper, upperRanked);
            leagueClubs.set(lower, lowerRanked);

            if (upperRanked.length < LEAGUE_MIN_ACTIVE_CLUBS_FOR_MOVEMENT) {
              const candidate = lowerRanked.find((club) =>
                isLeaguePromotionEligible(club.approvedAt, input.now),
              );
              if (candidate) {
                moveClub(candidate, upper, "FILL_PROMOTED");
                leagueClubs.set(
                  lower,
                  lowerRanked.filter((club) => club.id !== candidate.id),
                );
                leagueClubs.set(upper, [...upperRanked, candidate]);
              }
              continue;
            }

            if (lowerRanked.length < LEAGUE_MIN_ACTIVE_CLUBS_FOR_MOVEMENT) {
              continue;
            }

            const candidate = lowerRanked.find((club) =>
              isLeaguePromotionEligible(club.approvedAt, input.now),
            );
            if (!candidate) continue;

            const relegated = upperRanked[upperRanked.length - 1];
            moveClub(candidate, upper, "PROMOTED");
            moveClub(relegated, lower, "RELEGATED");
            leagueClubs.set(upper, [
              ...upperRanked.filter((club) => club.id !== relegated.id),
              candidate,
            ]);
            leagueClubs.set(lower, [
              ...lowerRanked.filter((club) => club.id !== candidate.id),
              relegated,
            ]);
          }

          const { ranked: finalD } = rankClubs(leagueClubs.get("LEAGUE_D") ?? []);
          const { ranked: rankedWaitlist } = rankClubs(waitlistClubs);
          if (finalD.length >= LEAGUE_MAX_CLUBS_PER_DIVISION) {
            const waitlistCandidate = rankedWaitlist.find((club) =>
              isLeaguePromotionEligible(club.approvedAt, input.now),
            );
            if (waitlistCandidate) {
              const relegatedFromD = finalD[finalD.length - 1];
              moveClub(relegatedFromD, "WAITING_LEAGUE_D", "RELEGATED_TO_WAITLIST");
              moveClub(waitlistCandidate, "LEAGUE_D", "PROMOTED_FROM_WAITLIST");
            }
          } else {
            let slots = LEAGUE_MAX_CLUBS_PER_DIVISION - finalD.length;
            for (const candidate of rankedWaitlist) {
              if (slots <= 0) break;
              if (!isLeaguePromotionEligible(candidate.approvedAt, input.now)) continue;
              moveClub(candidate, "LEAGUE_D", "PROMOTED_FROM_WAITLIST");
              slots -= 1;
            }
          }

          const entries = clubs.map((club) => {
            const initial = initialStanding.get(club.id);
            const movement = movements.get(club.id);
            const leagueBefore = initial?.league ?? club.league;
            const leagueAfter = movement?.league ?? leagueBefore;
            const movementType =
              movement?.movement ??
              (leagueBefore === "WAITING_LEAGUE_D" ? "WAITLIST_STAYED" : "STAYED");
            return {
              guildId: input.guildId,
              closingMonth,
              clubId: club.id,
              leagueBefore,
              leagueAfter,
              movement: movementType,
              pointsFinal: club.clubPoints,
              positionInLeague: initial?.position ?? 0,
              titles: club.monthlyTitles,
              matchWins: club.monthlyMatchWins,
              goalsFor: club.monthlyGoalsFor,
              goalsAgainst: club.monthlyGoalsAgainst,
              tieBreakNote: initial?.tieBreak
                ? "Empate em pontos, títulos, vitórias e saldo de gols resolvido por sorteio automático."
                : null,
              createdAt: input.now,
            };
          });

          await transaction.clubMonthlyClosing.createMany({ data: entries });

          // Reorganização semanal: só muda a LIGA. Os pontos e as estatísticas mensais são
          // preservados (o zeramento acontece separadamente, a cada 2 meses, em `runPointsReset`).
          for (const club of clubs) {
            const leagueAfter = movements.get(club.id)?.league ?? club.league;
            if (leagueAfter === club.league) continue;
            await transaction.club.update({
              where: { id: club.id },
              data: { league: leagueAfter, updatedAt: input.now },
            });
          }

          const guardWrite = { ranAt: input.now.toISOString() };
          await transaction.systemSetting.upsert({
            where: { key: guardKey },
            create: { key: guardKey, value: guardWrite, createdAt: input.now, updatedAt: input.now },
            update: { value: guardWrite, updatedAt: input.now },
          });

          await transaction.auditLog.create({
            data: {
              action: "club.league.weekly-reorg",
              entityType: "SystemSetting",
              entityId: guardKey,
              metadata: { reorgDate: closingMonth, clubCount: clubs.length },
              createdAt: input.now,
            },
          });

          return { ran: true, reorgDate: closingMonth, entries };
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Reset de pontos bimestral (1.13.0): zera pontos e estatísticas mensais de todos os clubes
     * ativos, mantendo cada um na LIGA atual — evita pontos infinitos e um líder inalcançável. Só
     * roda se já se passaram pelo menos 2 meses desde o último. @param {{ guildId: string, now: Date }} input
     */
    async runPointsReset(input) {
      return client.$transaction(
        async (transaction) => {
          const guardKey = `club-points-reset:${input.guildId}`;
          const guard = await transaction.systemSetting.findUnique({ where: { key: guardKey } });
          const guardValue = /** @type {{ ranAt?: string } | null} */ (guard?.value ?? null);
          if (!shouldRunBimonthlyPointsReset(guardValue?.ranAt ?? null, input.now)) {
            return { ran: false, resetCount: 0 };
          }

          const result = await transaction.club.updateMany({
            where: { guildId: input.guildId, status: { in: ["PROVISIONING", "ACTIVE"] } },
            data: {
              clubPoints: 0,
              monthlyTitles: 0,
              monthlyMatchWins: 0,
              monthlyGoalsFor: 0,
              monthlyGoalsAgainst: 0,
              updatedAt: input.now,
            },
          });

          const guardWrite = { ranAt: input.now.toISOString() };
          await transaction.systemSetting.upsert({
            where: { key: guardKey },
            create: { key: guardKey, value: guardWrite, createdAt: input.now, updatedAt: input.now },
            update: { value: guardWrite, updatedAt: input.now },
          });

          await transaction.auditLog.create({
            data: {
              action: "club.points.reset",
              entityType: "SystemSetting",
              entityId: guardKey,
              metadata: { resetCount: result.count },
              createdAt: input.now,
            },
          });

          return { ran: true, resetCount: result.count };
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {string} guildId */
    getLastReorganization(guildId) {
      return client.systemSetting.findUnique({ where: { key: `club-weekly-reorg:${guildId}` } });
    },

    /** @param {string} guildId */
    getLastPointsReset(guildId) {
      return client.systemSetting.findUnique({ where: { key: `club-points-reset:${guildId}` } });
    },

    /** @param {string} clubId */
    listMonthlyClosingsForClub(clubId) {
      return client.clubMonthlyClosing.findMany({
        where: { clubId },
        orderBy: { closingMonth: "desc" },
      });
    },

    /** @param {string} guildId */
    getRankingPanel(guildId) {
      return client.clubRankingPanel.findUnique({ where: { guildId } });
    },

    /** @param {{ guildId: string, channelId: string, messageId: string, recovered: boolean, now: Date }} input */
    saveRankingPanel(input) {
      return client.clubRankingPanel.upsert({
        where: { guildId: input.guildId },
        create: {
          guildId: input.guildId,
          channelId: input.channelId,
          messageId: input.messageId,
          recoveredAt: input.recovered ? input.now : null,
          createdAt: input.now,
        },
        update: {
          channelId: input.channelId,
          messageId: input.messageId,
          ...(input.recovered ? { recoveredAt: input.now } : {}),
          updatedAt: input.now,
        },
      });
    },

    /** @param {string} guildId */
    listActiveClubsForRanking(guildId) {
      return client.club.findMany({
        where: { guildId, status: { in: ["PROVISIONING", "ACTIVE"] } },
        include: {
          memberships: {
            where: { leftAt: null, OR: [{ isFounder: true }, { isDirector: true }] },
            include: { profile: true },
            orderBy: { joinedAt: "asc" },
          },
        },
        // Aproxima a mesma cadeia de desempate do fechamento mensal (RF-CLB-004) — pontos,
        // títulos, vitórias de campeonato e gols marcados no mês, nessa ordem. O saldo de gols
        // (gols marcados menos sofridos) fica de fora aqui por ser um campo calculado que o
        // `orderBy` do Prisma não expressa diretamente; o painel público aceita essa aproximação,
        // já que o desempate oficial e imutável de cada mês continua sendo feito por `rankClubs`
        // no fechamento, não por esta listagem de exibição.
        orderBy: [
          { clubPoints: "desc" },
          { monthlyTitles: "desc" },
          { monthlyMatchWins: "desc" },
          { monthlyGoalsFor: "desc" },
          { name: "asc" },
        ],
      });
    },
  });
}
