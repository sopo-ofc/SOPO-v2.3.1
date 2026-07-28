import {
  CHAMPIONSHIP_KNOCKOUT_LEGS,
  CHAMPIONSHIP_LOSS_MMR,
  CHAMPIONSHIP_TITLE_BONUS,
  CHAMPIONSHIP_WIN_MMR,
  CHAMPIONSHIP_WIN_POINTS,
  ChampionshipError,
  calculateAppliedMmrChange,
  championshipMaxClubs,
  computeLeagueStandings,
  isTerminalChampionshipState,
  legSlotsForTie,
  nextSlotFor,
  resolveTieWinner,
  shouldFreezeEnrollmentsForFormat,
  submissionsAgree,
  tieOfSlot,
} from "@sopo/core";

/** Estados terminais de um confronto (nada mais muda). */
const TERMINAL_MATCH_STATES = /** @type {const} */ (["COMPLETED", "WALKOVER"]);
/** @param {string} state */
function isTerminalMatch(state) {
  return TERMINAL_MATCH_STATES.includes(/** @type {never} */ (state));
}

const championshipInclude = /** @type {const} */ ({
  entries: { orderBy: { createdAt: "asc" } },
  matches: {
    orderBy: { slot: "asc" },
    include: { lineups: true, submissions: true },
  },
});

/** @param {unknown} error */
function isUniqueConstraintError(error) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    /** @type {{ code?: unknown }} */ (error).code === "P2002"
  );
}

/** @param {{ profileId: string }} a @param {{ profileId: string }} b */
function byProfile(a, b) {
  return a.profileId.localeCompare(b.profileId);
}

/**
 * Repositório PostgreSQL do campeonato (RF-CAM). Mesmo padrão do `match-repository`: transações
 * Serializable, travas `FOR UPDATE` em ordem estável de `profileId` (evita deadlock), idempotência
 * por chave única no livro de MMR e auditoria na mesma transação. Os Pontos de Clube (+1 por vitória,
 * +3 pelo título) e o MMR de campeonato (+40/−20, piso zero) só se movem aqui — nunca nas partidas
 * comuns. `activeMatchLockCount` NÃO é tocado: quem joga campeonato não passa pela fila de partidas.
 * @param {import("./generated/prisma/client.ts").PrismaClient} client
 */
export function createChampionshipRepository(client) {
  /** @param {any} tx @param {string[]} profileIds */
  async function lockProfilesInOrder(tx, profileIds) {
    const ordered = [...new Set(profileIds)].sort();
    for (const profileId of ordered) {
      await tx.$queryRawUnsafe(
        'SELECT "id" FROM "PlayerProfile" WHERE "id" = $1 FOR UPDATE',
        profileId,
      );
    }
  }

  /**
   * Aplica uma variação de MMR a UM perfil já travado, com piso zero, gravando livro + auditoria.
   * @param {any} tx
   * @param {{
   *   profile: any, amount: number, reason: "TOURNAMENT_RESULT" | "REVERSAL", action: string,
   *   championshipId: string, matchId: string, idempotencyKey: string, actorDiscordId?: string | null,
   *   reversalOfId?: string | null, metadata?: any, extraProfileData?: Record<string, unknown>, now: Date,
   * }} input
   */
  async function applyMmrInTx(tx, input) {
    const change = calculateAppliedMmrChange(input.profile.mmr, input.amount);
    const updated = await tx.playerProfile.update({
      where: { id: input.profile.id },
      data: { mmr: change.balanceAfter, updatedAt: input.now, ...(input.extraProfileData ?? {}) },
    });
    await tx.mmrLedgerEntry.create({
      data: {
        profileId: input.profile.id,
        requestedAmount: change.requestedAmount,
        appliedAmount: change.appliedAmount,
        balanceBefore: change.balanceBefore,
        balanceAfter: change.balanceAfter,
        reason: input.reason,
        sourceType: "championship",
        sourceId: input.matchId,
        actorDiscordId: input.actorDiscordId ?? null,
        idempotencyKey: input.idempotencyKey,
        reversalOfId: input.reversalOfId ?? null,
        metadata: input.metadata ?? null,
        createdAt: input.now,
      },
    });
    await tx.auditLog.create({
      data: {
        action: input.action,
        actorDiscordId: input.actorDiscordId ?? null,
        entityType: "Championship",
        entityId: input.championshipId,
        metadata: {
          matchId: input.matchId,
          profileId: input.profile.id,
          requestedAmount: change.requestedAmount,
          appliedAmount: change.appliedAmount,
          reason: input.reason,
        },
        createdAt: input.now,
      },
    });
    return updated;
  }

  /**
   * Aplica os efeitos de um confronto disputado (RF-CAM-005): +40 aos elegíveis do vencedor, −20 aos
   * do perdedor (só quem confirmou presença), +1 Ponto de Clube ao vencedor, avanço na chave e, na
   * grande final, +3 de bônus de título e coroação do campeão. Chamado uma única vez por confronto,
   * sempre com o estado saindo de não terminal para COMPLETED na mesma transação (idempotente).
   * @param {any} tx
   * @param {{
   *   match: any, championship: any, winnerClubId: string, loserClubId: string | null,
   *   homeScore: number, awayScore: number, decisionType: string,
   *   actorDiscordId?: string | null, correctionId?: string | null, now: Date,
   * }} input
   */
  /**
   * Conclusão de uma LIGA (formato ROUND_ROBIN, 2.0.0): a liga não tem avanço de chave; ela termina
   * quando TODA partida com os dois clubes definidos já tem vencedor. Aí o campeão é o líder da tabela
   * (computeLeagueStandings) e recebe o bônus de título (+3, troféu permanente). Idempotente: se ainda
   * faltam jogos, não faz nada; chamada a cada resultado de um campeonato-liga.
   * @param {any} tx
   * @param {{ championshipId: string, actorDiscordId?: string | null, now: Date }} input
   */
  /**
   * Coroa o campeão (RF-CAM-005): +3 de bônus de título, `monthlyTitles` (entra no ranque bimestral,
   * é resetado), `championshipTitles` (troféu permanente e cumulativo, nunca resetado) e o campeonato
   * em COMPLETED. Único ponto de coroação — usado pela liga, pelo mata-mata e pelo W.O. da final.
   * @param {any} tx
   * @param {{ championshipId: string, clubId: string, actorDiscordId?: string | null, metadata?: any, now: Date }} input
   */
  async function crownChampionInTx(tx, input) {
    await tx.club.update({
      where: { id: input.clubId },
      data: {
        clubPoints: { increment: CHAMPIONSHIP_TITLE_BONUS },
        monthlyTitles: { increment: 1 },
        championshipTitles: { increment: 1 },
        updatedAt: input.now,
      },
    });
    await tx.auditLog.create({
      data: {
        action: "championship.title",
        actorDiscordId: input.actorDiscordId ?? null,
        entityType: "Championship",
        entityId: input.championshipId,
        metadata: {
          clubId: input.clubId,
          bonus: CHAMPIONSHIP_TITLE_BONUS,
          ...(input.metadata ?? {}),
        },
        createdAt: input.now,
      },
    });
    await tx.championship.update({
      where: { id: input.championshipId },
      data: {
        state: "COMPLETED",
        championClubId: input.clubId,
        completedAt: input.now,
        updatedAt: input.now,
      },
    });
  }

  /**
   * Avanço de um confronto de IDA E VOLTA (mata-mata de 2 jogos, 2.0.0). Chamado sempre que um dos
   * jogos termina. Devolve `true` quando o confronto realmente tem dois jogos — aí o chamador NÃO
   * deve seguir para o avanço de jogo único — e `false` na chave legada de jogo único (1 jogo por
   * confronto), que continua avançando por `nextSlotFor(slot)` exatamente como antes.
   *
   * Só decide com os DOIS jogos vencidos: o vencedor do AGREGADO (`resolveTieWinner`, que também
   * cobre W.O. sem placar) entra nos dois jogos do confronto seguinte com o mando invertido, ou é
   * coroado campeão se o confronto era a grande final.
   * @param {any} tx
   * @param {{ championshipId: string, match: any, actorDiscordId?: string | null, now: Date }} input
   * @returns {Promise<boolean>}
   */
  async function advanceTwoLeggedTieInTx(tx, input) {
    const tie = tieOfSlot(input.match.slot);
    const [firstSlot, secondSlot] = legSlotsForTie(tie);
    const legs = await tx.championshipMatch.findMany({
      where: { championshipId: input.championshipId, slot: { in: [firstSlot, secondSlot] } },
    });
    const firstLeg = legs.find(/** @param {any} leg */ (leg) => leg.slot === firstSlot);
    const secondLeg = legs.find(/** @param {any} leg */ (leg) => leg.slot === secondSlot);
    if (!firstLeg || !secondLeg) return false;

    const next = nextSlotFor(tie);
    if (!firstLeg.winnerClubId || !secondLeg.winnerClubId) {
      // Falta o outro jogo (espera), ou houve duplo W.O. e o confronto não tem vencedor. Igual ao
      // jogo único: só o duplo W.O. da grande final encerra o campeonato sem campeão.
      const bothClosed = [firstLeg, secondLeg].every(
        /** @param {any} leg */ (leg) => isTerminalMatch(leg.state),
      );
      if (bothClosed && !next) {
        await tx.championship.update({
          where: { id: input.championshipId },
          data: { state: "COMPLETED", completedAt: input.now, updatedAt: input.now },
        });
      }
      return true;
    }

    const outcome = resolveTieWinner(firstLeg, secondLeg);
    await tx.auditLog.create({
      data: {
        action: "championship.tie.resolved",
        actorDiscordId: input.actorDiscordId ?? null,
        entityType: "Championship",
        entityId: input.championshipId,
        metadata: {
          tie,
          winnerClubId: outcome.winnerClubId,
          aggregate: outcome.aggregate,
          tiebreak: outcome.tiebreak,
        },
        createdAt: input.now,
      },
    });

    if (!next) {
      await crownChampionInTx(tx, {
        championshipId: input.championshipId,
        clubId: outcome.winnerClubId,
        actorDiscordId: input.actorDiscordId ?? null,
        metadata: { tie, tiebreak: outcome.tiebreak },
        now: input.now,
      });
      return true;
    }

    // O vencedor entra na ida do confronto seguinte no lado que lhe cabe e na volta no lado oposto
    // (o mando se inverte entre os dois jogos).
    const [nextFirst, nextSecond] = legSlotsForTie(next.slot);
    const firstField = next.as === "home" ? "homeClubId" : "awayClubId";
    const secondField = next.as === "home" ? "awayClubId" : "homeClubId";
    await tx.championshipMatch.updateMany({
      where: { championshipId: input.championshipId, slot: nextFirst },
      data: { [firstField]: outcome.winnerClubId, updatedAt: input.now },
    });
    await tx.championshipMatch.updateMany({
      where: { championshipId: input.championshipId, slot: nextSecond },
      data: { [secondField]: outcome.winnerClubId, updatedAt: input.now },
    });
    // Com os dois clubes conhecidos, os dois jogos do confronto seguinte ficam prontos para o check-in.
    await tx.championshipMatch.updateMany({
      where: {
        championshipId: input.championshipId,
        slot: { in: [nextFirst, nextSecond] },
        state: "PENDING",
        homeClubId: { not: null },
        awayClubId: { not: null },
      },
      data: { state: "SCHEDULED", updatedAt: input.now },
    });
    return true;
  }

  async function settleLeagueIfComplete(tx, input) {
    const matches = await tx.championshipMatch.findMany({
      where: { championshipId: input.championshipId },
    });
    const relevant = matches.filter(/** @param {any} m */ (m) => m.homeClubId && m.awayClubId);
    const allDecided =
      relevant.length > 0 && relevant.every(/** @param {any} m */ (m) => m.winnerClubId);
    if (!allDecided) return;
    const clubIds = [
      ...new Set(relevant.flatMap(/** @param {any} m */ (m) => [m.homeClubId, m.awayClubId])),
    ];
    const standings = computeLeagueStandings(clubIds, relevant);
    const championClubId = standings.length > 0 ? standings[0].clubId : null;
    if (!championClubId) return;
    await crownChampionInTx(tx, {
      championshipId: input.championshipId,
      clubId: championClubId,
      actorDiscordId: input.actorDiscordId ?? null,
      metadata: { format: "ROUND_ROBIN" },
      now: input.now,
    });
  }

  async function applyMatchResultInTx(tx, input) {
    const match = input.match;
    const suffix = input.correctionId ? `:${input.correctionId}` : "";
    const lineups =
      match.lineups ?? (await tx.championshipLineup.findMany({ where: { matchId: match.id } }));
    const eligible = lineups.filter(/** @param {any} l */ (l) => l.confirmed);
    const winners = eligible.filter(/** @param {any} l */ (l) => l.clubId === input.winnerClubId);
    const losers = input.loserClubId
      ? eligible.filter(/** @param {any} l */ (l) => l.clubId === input.loserClubId)
      : [];
    await lockProfilesInOrder(
      tx,
      eligible.map(/** @param {any} l */ (l) => l.profileId),
    );

    for (const lineup of [...winners].sort(byProfile)) {
      const profile = await tx.playerProfile.findUnique({ where: { id: lineup.profileId } });
      if (!profile || profile.status !== "ACTIVE") continue;
      await applyMmrInTx(tx, {
        profile,
        amount: CHAMPIONSHIP_WIN_MMR,
        reason: "TOURNAMENT_RESULT",
        action: "championship.result",
        championshipId: input.championship.id,
        matchId: match.id,
        actorDiscordId: input.actorDiscordId ?? null,
        idempotencyKey: `championship:${match.id}:result:${lineup.profileId}${suffix}`,
        metadata: { isWinner: true, slot: match.slot, correctionId: input.correctionId ?? null },
        extraProfileData: { wins: { increment: 1 }, lastCompletedMatchAt: input.now },
        now: input.now,
      });
      // Correções não emitem novo evento de atividade (o original permanece), igual ao match-repository.
      if (!input.correctionId) {
        await tx.playerActivityEvent.create({
          data: {
            profileId: lineup.profileId,
            type: "MATCH_COMPLETED",
            idempotencyKey: `championship:${match.id}:activity:${lineup.profileId}`,
            createdAt: input.now,
          },
        });
      }
    }
    for (const lineup of [...losers].sort(byProfile)) {
      const profile = await tx.playerProfile.findUnique({ where: { id: lineup.profileId } });
      if (!profile || profile.status !== "ACTIVE") continue;
      await applyMmrInTx(tx, {
        profile,
        amount: -CHAMPIONSHIP_LOSS_MMR,
        reason: "TOURNAMENT_RESULT",
        action: "championship.result",
        championshipId: input.championship.id,
        matchId: match.id,
        actorDiscordId: input.actorDiscordId ?? null,
        idempotencyKey: `championship:${match.id}:result:${lineup.profileId}${suffix}`,
        metadata: { isWinner: false, slot: match.slot, correctionId: input.correctionId ?? null },
        extraProfileData: { losses: { increment: 1 }, lastCompletedMatchAt: input.now },
        now: input.now,
      });
      // Correções não emitem novo evento de atividade (o original permanece), igual ao match-repository.
      if (!input.correctionId) {
        await tx.playerActivityEvent.create({
          data: {
            profileId: lineup.profileId,
            type: "MATCH_COMPLETED",
            idempotencyKey: `championship:${match.id}:activity:${lineup.profileId}`,
            createdAt: input.now,
          },
        });
      }
    }

    // +1 Ponto de Clube ao vencedor (RF-CAM-005), somado à estatística mensal de vitórias.
    await tx.club.update({
      where: { id: input.winnerClubId },
      data: {
        clubPoints: { increment: CHAMPIONSHIP_WIN_POINTS },
        monthlyMatchWins: { increment: 1 },
        updatedAt: input.now,
      },
    });
    await tx.auditLog.create({
      data: {
        action: "championship.clubPoints",
        actorDiscordId: input.actorDiscordId ?? null,
        entityType: "Championship",
        entityId: input.championship.id,
        metadata: {
          matchId: match.id,
          clubId: input.winnerClubId,
          points: CHAMPIONSHIP_WIN_POINTS,
        },
        createdAt: input.now,
      },
    });

    const updatedMatch = await tx.championshipMatch.update({
      where: { id: match.id },
      data: {
        state: "COMPLETED",
        winnerClubId: input.winnerClubId,
        homeScore: input.homeScore,
        awayScore: input.awayScore,
        decisionType: input.decisionType,
        resultAppliedAt: input.now,
        updatedAt: input.now,
      },
    });

    // Liga (ROUND_ROBIN, 2.0.0): sem avanço de chave. Ao concluir a última partida, o campeão sai
    // da tabela de classificação (não de uma "grande final"). Só afeta campeonatos-liga; o mata-mata
    // segue exatamente como antes logo abaixo.
    if ((input.championship.format ?? "KNOCKOUT") === "ROUND_ROBIN") {
      await settleLeagueIfComplete(tx, {
        championshipId: input.championship.id,
        actorDiscordId: input.actorDiscordId ?? null,
        now: input.now,
      });
      return updatedMatch;
    }

    // Formato HÍBRIDO (item 7, 2.2.1) — FASE DE LIGA: os jogos de liga (slots RxMy) são só a
    // qualificação. Não avançam chave nem coroam campeão; os 8 primeiros vão ao mata-mata quando o
    // organizador aciona a transição. Já os jogos do mata-mata do híbrido (slots A1/AF/GF…) seguem
    // exatamente pela lógica de ida e volta abaixo, como um KNOCKOUT normal.
    if (
      (input.championship.format ?? "KNOCKOUT") === "HYBRID" &&
      /^R\d+M\d+$/.test(updatedMatch.slot)
    ) {
      return updatedMatch;
    }

    // Mata-mata de IDA E VOLTA (2.0.0): quem avança é o vencedor do AGREGADO do confronto, não o de
    // um jogo isolado. Na chave legada de jogo único o helper devolve false e o avanço clássico
    // abaixo continua valendo, intacto.
    const handledAsTie = await advanceTwoLeggedTieInTx(tx, {
      championshipId: input.championship.id,
      match: updatedMatch,
      actorDiscordId: input.actorDiscordId ?? null,
      now: input.now,
    });
    if (handledAsTie) return updatedMatch;

    const next = nextSlotFor(match.slot);
    if (next) {
      const field = next.as === "home" ? "homeClubId" : "awayClubId";
      await tx.championshipMatch.updateMany({
        where: { championshipId: input.championship.id, slot: next.slot },
        data: { [field]: input.winnerClubId, updatedAt: input.now },
      });
      // Assim que os DOIS clubes do confronto seguinte são conhecidos, ele fica pronto para o
      // check-in (PENDING → SCHEDULED). Sem isso, as semifinais e a final nunca abririam check-in.
      await tx.championshipMatch.updateMany({
        where: {
          championshipId: input.championship.id,
          slot: next.slot,
          state: "PENDING",
          homeClubId: { not: null },
          awayClubId: { not: null },
        },
        data: { state: "SCHEDULED", updatedAt: input.now },
      });
    } else {
      // Grande final de jogo único: o vencedor é campeão e recebe o bônus de título (RF-CAM-005).
      await crownChampionInTx(tx, {
        championshipId: input.championship.id,
        clubId: input.winnerClubId,
        actorDiscordId: input.actorDiscordId ?? null,
        now: input.now,
      });
    }
    return updatedMatch;
  }

  return Object.freeze({
    /**
     * Cria um campeonato (RF-CAM-001/010). Garante no máximo um ativo por (guildId, language): a
     * checagem transacional + o índice único parcial no banco fecham a corrida.
     * @param {{ guildId: string, language: "EN" | "ES_BR" | "EU", teamSize: 5 | 6, name?: string | null, prize?: string | null, format?: "KNOCKOUT" | "ROUND_ROBIN", createdByDiscordUserId: string, now: Date }} input
     */
    async createChampionship(input) {
      try {
        return await client.$transaction(
          async (tx) => {
            const existing = await tx.championship.findFirst({
              where: {
                guildId: input.guildId,
                language: input.language,
                state: { notIn: ["COMPLETED", "CANCELLED"] },
              },
            });
            if (existing) {
              throw new ChampionshipError(
                "CHAMPIONSHIP_LANGUAGE_TAKEN",
                "Já existe um campeonato ativo para este idioma. Conclua ou cancele o atual antes de abrir outro.",
                409,
              );
            }
            const championship = await tx.championship.create({
              data: {
                guildId: input.guildId,
                language: input.language,
                name: input.name ?? null,
                prize: input.prize ?? null,
                format: input.format ?? "KNOCKOUT",
                teamSize: input.teamSize,
                state: "ENROLLING",
                createdByDiscordUserId: input.createdByDiscordUserId,
                createdAt: input.now,
              },
              include: championshipInclude,
            });
            await tx.auditLog.create({
              data: {
                action: "championship.create",
                actorDiscordId: input.createdByDiscordUserId,
                entityType: "Championship",
                entityId: championship.id,
                metadata: {
                  language: input.language,
                  teamSize: input.teamSize,
                  name: input.name ?? null,
                },
                createdAt: input.now,
              },
            });
            return championship;
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ChampionshipError(
            "CHAMPIONSHIP_LANGUAGE_TAKEN",
            "Já existe um campeonato ativo para este idioma. Conclua ou cancele o atual antes de abrir outro.",
            409,
          );
        }
        throw error;
      }
    },

    /**
     * Registra a inscrição de um clube (RF-CAM-002). A elegibilidade do fundador (cargos, banco,
     * membros) é validada no controlador antes de chamar; aqui reconfirmamos os fatos do banco
     * (clube ativo, sem regularização) e a fase ENROLLING. Idempotente por (championship, club).
     * @param {{ championshipId: string, clubId: string, enrolledByDiscordUserId: string, now: Date }} input
     */
    async enrollClub(input) {
      return client.$transaction(
        async (tx) => {
          const championship = await tx.championship.findUnique({
            where: { id: input.championshipId },
            include: { entries: true },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );
          if (championship.state !== "ENROLLING") {
            throw new ChampionshipError(
              "CHAMPIONSHIP_ENROLLMENT_CLOSED",
              "As inscrições deste campeonato não estão abertas.",
              409,
            );
          }
          const approved = championship.entries.filter(
            (entry) => entry.status === "APPROVED",
          ).length;
          // Teto por formato (2.0.0): 8 no mata-mata, 16 na liga.
          const maxClubs = championshipMaxClubs(championship.format ?? "KNOCKOUT");
          if (shouldFreezeEnrollmentsForFormat(championship.format ?? "KNOCKOUT", approved)) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_VACANCIES_FILLED",
              `As ${maxClubs} vagas já foram preenchidas.`,
              409,
            );
          }
          const club = await tx.club.findUnique({ where: { id: input.clubId } });
          if (!club || club.status !== "ACTIVE") {
            throw new ChampionshipError(
              "CHAMPIONSHIP_CLUB_NOT_ELIGIBLE",
              "O clube precisa estar ativo para se inscrever.",
              409,
            );
          }
          if (club.memberRegularizationDueAt || club.leadershipRegularizationDueAt) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_CLUB_NOT_ELIGIBLE",
              "O clube está em período de regularização e não pode se inscrever.",
              409,
            );
          }
          const existing = championship.entries.find((entry) => entry.clubId === input.clubId);
          if (existing) {
            if (existing.status === "WITHDRAWN") {
              throw new ChampionshipError(
                "CHAMPIONSHIP_ENTRY_WITHDRAWN",
                "Este clube desistiu do campeonato e não pode ser reinscrito.",
                409,
              );
            }
            if (existing.status === "PENDING" || existing.status === "APPROVED") return existing;
            // Reprovado antes: reabre como PENDENTE para nova análise.
            return tx.championshipEntry.update({
              where: { id: existing.id },
              data: {
                status: "PENDING",
                enrolledByDiscordUserId: input.enrolledByDiscordUserId,
                decidedByDiscordUserId: null,
                decisionReason: null,
                decidedAt: null,
                updatedAt: input.now,
              },
            });
          }
          return tx.championshipEntry.create({
            data: {
              championshipId: championship.id,
              clubId: input.clubId,
              status: "PENDING",
              enrolledByDiscordUserId: input.enrolledByDiscordUserId,
              createdAt: input.now,
            },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Aprova ou reprova uma inscrição (RF-CAM-002). Ao aprovar a oitava, congela: marca `frozenAt`,
     * move para SCHEDULING e encerra as pendentes restantes como reprovadas (`VAGAS_PREENCHIDAS`).
     * @param {{ entryId: string, approve: boolean, decidedByDiscordUserId: string, reason?: string | null, now: Date }} input
     */
    async decideEntry(input) {
      return client.$transaction(
        async (tx) => {
          const entry = await tx.championshipEntry.findUnique({ where: { id: input.entryId } });
          if (!entry)
            throw new ChampionshipError(
              "CHAMPIONSHIP_ENTRY_NOT_FOUND",
              "Inscrição não encontrada.",
              404,
            );
          const championship = await tx.championship.findUnique({
            where: { id: entry.championshipId },
            include: { entries: true },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );
          if (championship.state !== "ENROLLING") {
            throw new ChampionshipError(
              "CHAMPIONSHIP_ENROLLMENT_CLOSED",
              "As inscrições já foram encerradas.",
              409,
            );
          }
          if (entry.status !== "PENDING") {
            throw new ChampionshipError(
              "CHAMPIONSHIP_ENTRY_DECIDED",
              "Esta inscrição já foi decidida.",
              409,
            );
          }

          if (!input.approve) {
            const rejected = await tx.championshipEntry.update({
              where: { id: entry.id },
              data: {
                status: "REJECTED",
                decidedByDiscordUserId: input.decidedByDiscordUserId,
                decisionReason: input.reason ?? null,
                decidedAt: input.now,
                updatedAt: input.now,
              },
            });
            await tx.auditLog.create({
              data: {
                action: "championship.entry.reject",
                actorDiscordId: input.decidedByDiscordUserId,
                entityType: "Championship",
                entityId: championship.id,
                metadata: { entryId: entry.id, clubId: entry.clubId, reason: input.reason ?? null },
                createdAt: input.now,
              },
            });
            return { entry: rejected, championship, frozen: false };
          }

          const format = championship.format ?? "KNOCKOUT";
          const approvedCount = championship.entries.filter((e) => e.status === "APPROVED").length;
          if (shouldFreezeEnrollmentsForFormat(format, approvedCount)) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_VACANCIES_FILLED",
              `As ${championshipMaxClubs(format)} vagas já foram preenchidas.`,
              409,
            );
          }
          const approved = await tx.championshipEntry.update({
            where: { id: entry.id },
            data: {
              status: "APPROVED",
              decidedByDiscordUserId: input.decidedByDiscordUserId,
              decidedAt: input.now,
              updatedAt: input.now,
            },
          });
          await tx.auditLog.create({
            data: {
              action: "championship.entry.approve",
              actorDiscordId: input.decidedByDiscordUserId,
              entityType: "Championship",
              entityId: championship.id,
              metadata: { entryId: entry.id, clubId: entry.clubId },
              createdAt: input.now,
            },
          });

          const nowApproved = approvedCount + 1;
          let frozen = false;
          let updatedChampionship = championship;
          if (shouldFreezeEnrollmentsForFormat(format, nowApproved)) {
            frozen = true;
            await tx.championshipEntry.updateMany({
              where: { championshipId: championship.id, status: "PENDING" },
              data: {
                status: "REJECTED",
                decidedByDiscordUserId: input.decidedByDiscordUserId,
                decisionReason: "VAGAS_PREENCHIDAS",
                decidedAt: input.now,
                updatedAt: input.now,
              },
            });
            updatedChampionship = await tx.championship.update({
              where: { id: championship.id },
              data: { state: "SCHEDULING", frozenAt: input.now, updatedAt: input.now },
              include: { entries: true },
            });
            await tx.auditLog.create({
              data: {
                action: "championship.freeze",
                actorDiscordId: input.decidedByDiscordUserId,
                entityType: "Championship",
                entityId: championship.id,
                metadata: { approved: nowApproved },
                createdAt: input.now,
              },
            });
          }
          return { entry: approved, championship: updatedChampionship, frozen };
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Desistência de um clube antes da montagem/publicação da chave (RF-CAM-002). Marca a inscrição
     * como DESISTENTE; a vaga é tratada pelas regras de W.O. no sorteio da chave. Depois da
     * publicação, a desistência é resolvida pelo organizador aplicando W.O. no confronto.
     * @param {{ championshipId: string, clubId: string, requestedByDiscordUserId: string, now: Date }} input
     */
    async withdrawEntry(input) {
      return client.$transaction(
        async (tx) => {
          const championship = await tx.championship.findUnique({
            where: { id: input.championshipId },
            include: { entries: true },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );
          const entry = championship.entries.find((e) => e.clubId === input.clubId);
          if (!entry || (entry.status !== "APPROVED" && entry.status !== "PENDING")) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_ENTRY_NOT_ACTIVE",
              "Este clube não tem uma inscrição ativa neste campeonato.",
              409,
            );
          }
          const withdrawn = await tx.championshipEntry.update({
            where: { id: entry.id },
            data: {
              status: "WITHDRAWN",
              decidedByDiscordUserId: input.requestedByDiscordUserId,
              decisionReason: "DESISTENCIA",
              decidedAt: input.now,
              updatedAt: input.now,
            },
          });
          await tx.auditLog.create({
            data: {
              action: "championship.entry.withdraw",
              actorDiscordId: input.requestedByDiscordUserId,
              entityType: "Championship",
              entityId: championship.id,
              metadata: { entryId: entry.id, clubId: entry.clubId },
              createdAt: input.now,
            },
          });
          return withdrawn;
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Monta a chave (RF-CAM-003) a partir do sorteio já feito no controlador: cria os 7 confrontos
     * (4 iniciais com clubes, 3 dependentes vazios) com o dia do plano. Idempotente: se a chave já
     * existir, recusa para não sortear de novo.
     * @param {{ championshipId: string, plan: Array<{ slot: string, day: number }>, seededInitials: Array<{ slot: string, homeClubId: string | null, awayClubId: string | null }>, now: Date }} input
     */
    async buildBracket(input) {
      return client.$transaction(
        async (tx) => {
          const championship = await tx.championship.findUnique({
            where: { id: input.championshipId },
            include: { matches: true, entries: true },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );
          if (championship.state !== "SCHEDULING") {
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_SCHEDULING",
              "A chave só pode ser montada depois de congelar as inscrições.",
              409,
            );
          }
          if (championship.matches.length > 0) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_BRACKET_EXISTS",
              "A chave deste campeonato já foi montada.",
              409,
            );
          }
          const initialsBySlot = new Map(input.seededInitials.map((s) => [s.slot, s]));
          for (const planned of input.plan) {
            const seed = initialsBySlot.get(planned.slot);
            await tx.championshipMatch.create({
              data: {
                championshipId: championship.id,
                slot: planned.slot,
                day: planned.day,
                homeClubId: seed?.homeClubId ?? null,
                awayClubId: seed?.awayClubId ?? null,
                state: "PENDING",
                createdAt: input.now,
              },
            });
          }
          await tx.auditLog.create({
            data: {
              action: "championship.bracket",
              entityType: "Championship",
              entityId: championship.id,
              metadata: { seededInitials: input.seededInitials },
              createdAt: input.now,
            },
          });
          return tx.championship.findUnique({
            where: { id: championship.id },
            include: championshipInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Define o horário de um confronto (RF-CAM-007/009). Só na fase SCHEDULING (antes de publicar).
     * @param {{ matchId: string, scheduledAt: Date, actorDiscordId: string, now: Date }} input
     */
    async scheduleMatch(input) {
      return client.$transaction(async (tx) => {
        const match = await tx.championshipMatch.findUnique({ where: { id: input.matchId } });
        if (!match)
          throw new ChampionshipError(
            "CHAMPIONSHIP_MATCH_NOT_FOUND",
            "Confronto não encontrado.",
            404,
          );
        const championship = await tx.championship.findUnique({
          where: { id: match.championshipId },
        });
        if (!championship || championship.state !== "SCHEDULING") {
          throw new ChampionshipError(
            "CHAMPIONSHIP_NOT_SCHEDULING",
            "Os horários só podem ser definidos antes da publicação da chave.",
            409,
          );
        }
        const updated = await tx.championshipMatch.update({
          where: { id: match.id },
          data: { scheduledAt: input.scheduledAt, updatedAt: input.now },
        });
        await tx.auditLog.create({
          data: {
            action: "championship.schedule",
            actorDiscordId: input.actorDiscordId,
            entityType: "Championship",
            entityId: match.championshipId,
            metadata: {
              matchId: match.id,
              slot: match.slot,
              scheduledAt: input.scheduledAt.toISOString(),
            },
            createdAt: input.now,
          },
        });
        return updated;
      });
    },

    /**
     * Publica a chave oficial (RF-CAM-009): confere que os 7 confrontos têm horário e passa o
     * campeonato para IN_PROGRESS, deixando os confrontos iniciais SCHEDULED. A validação de
     * intervalo/antecedência é feita no controlador (domínio) antes de chamar.
     * @param {{ championshipId: string, actorDiscordId: string, now: Date }} input
     */
    async publishBracket(input) {
      return client.$transaction(
        async (tx) => {
          const championship = await tx.championship.findUnique({
            where: { id: input.championshipId },
            include: { matches: true },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );
          if (championship.state !== "SCHEDULING") {
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_SCHEDULING",
              "A chave já foi publicada ou não está pronta.",
              409,
            );
          }
          if (championship.matches.length === 0) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_NO_BRACKET",
              "Monte a chave antes de publicar.",
              409,
            );
          }
          // Na LIGA (ROUND_ROBIN, 2.0.0) nenhuma rodada espera outra e são dezenas de jogos, então o
          // horário é opcional — os fundadores combinam no canal deles. No mata-mata (jogo único ou
          // ida e volta) todo confronto precisa de horário, porque a chave tem dependência.
          const missing =
            (championship.format ?? "KNOCKOUT") === "ROUND_ROBIN"
              ? []
              : championship.matches.filter((m) => !m.scheduledAt);
          if (missing.length > 0) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_SCHEDULE_INCOMPLETE",
              `Todos os ${championship.matches.length} confrontos precisam de horário antes da publicação.`,
              409,
            );
          }
          for (const match of championship.matches) {
            const isInitial = match.homeClubId && match.awayClubId;
            await tx.championshipMatch.update({
              where: { id: match.id },
              data: { state: isInitial ? "SCHEDULED" : "PENDING", updatedAt: input.now },
            });
          }
          const updated = await tx.championship.update({
            where: { id: championship.id },
            data: { state: "IN_PROGRESS", startedAt: input.now, updatedAt: input.now },
            include: championshipInclude,
          });
          await tx.auditLog.create({
            data: {
              action: "championship.publish",
              actorDiscordId: input.actorDiscordId,
              entityType: "Championship",
              entityId: championship.id,
              metadata: {},
              createdAt: input.now,
            },
          });
          return updated;
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Grava/atualiza a escalação de um clube num confronto (RF-CAM-010). Só antes de o check-in ser
     * aberto. A validação de contagem/duplicidade é feita no controlador (domínio). Substitui a
     * escalação anterior daquele clube naquele confronto.
     * @param {{ matchId: string, clubId: string, players: Array<{ profileId: string, discordUserId: string, role: "STARTER" | "RESERVE" }>, actorDiscordId: string, now: Date }} input
     */
    async registerLineup(input) {
      return client.$transaction(
        async (tx) => {
          const match = await tx.championshipMatch.findUnique({ where: { id: input.matchId } });
          if (!match)
            throw new ChampionshipError(
              "CHAMPIONSHIP_MATCH_NOT_FOUND",
              "Confronto não encontrado.",
              404,
            );
          if (match.checkInOpenedAt) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_LINEUP_LOCKED",
              "A escalação está bloqueada: o check-in deste confronto já foi aberto.",
              409,
            );
          }
          if (input.clubId !== match.homeClubId && input.clubId !== match.awayClubId) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_CLUB_NOT_IN_MATCH",
              "Este clube não joga este confronto.",
              409,
            );
          }
          await tx.championshipLineup.deleteMany({
            where: { matchId: match.id, clubId: input.clubId },
          });
          for (const player of input.players) {
            await tx.championshipLineup.create({
              data: {
                matchId: match.id,
                clubId: input.clubId,
                profileId: player.profileId,
                discordUserId: player.discordUserId,
                role: player.role,
                confirmed: false,
                createdAt: input.now,
              },
            });
          }
          await tx.auditLog.create({
            data: {
              action: "championship.lineup",
              actorDiscordId: input.actorDiscordId,
              entityType: "Championship",
              entityId: match.championshipId,
              metadata: { matchId: match.id, clubId: input.clubId, size: input.players.length },
              createdAt: input.now,
            },
          });
          return tx.championshipMatch.findUnique({
            where: { id: match.id },
            include: { lineups: true, submissions: true },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Abre o check-in de um confronto (RF-CAM-007): bloqueia a escalação e passa o confronto para
     * IN_PROGRESS. Exige os dois clubes conhecidos; uma vaga vazia é resolvida por W.O. pelo painel.
     * @param {{ matchId: string, now: Date }} input
     */
    async openCheckIn(input) {
      return client.$transaction(async (tx) => {
        const match = await tx.championshipMatch.findUnique({ where: { id: input.matchId } });
        if (!match)
          throw new ChampionshipError(
            "CHAMPIONSHIP_MATCH_NOT_FOUND",
            "Confronto não encontrado.",
            404,
          );
        if (match.state !== "SCHEDULED") {
          throw new ChampionshipError(
            "CHAMPIONSHIP_MATCH_NOT_SCHEDULED",
            "Este confronto não está pronto para o check-in.",
            409,
          );
        }
        if (!match.homeClubId || !match.awayClubId) {
          throw new ChampionshipError(
            "CHAMPIONSHIP_MATCH_INCOMPLETE",
            "Os dois clubes precisam estar definidos. Se uma vaga ficou vazia, aplique W.O.",
            409,
          );
        }
        return tx.championshipMatch.update({
          where: { id: match.id },
          data: { state: "IN_PROGRESS", checkInOpenedAt: input.now, updatedAt: input.now },
          include: { lineups: true, submissions: true },
        });
      });
    },

    /**
     * Confirma a presença de um jogador escalado durante o check-in (RF-CAM-010). Só os confirmados
     * recebem/perdem MMR. @param {{ matchId: string, discordUserId: string, now: Date }} input
     */
    async confirmPresence(input) {
      return client.$transaction(async (tx) => {
        const match = await tx.championshipMatch.findUnique({
          where: { id: input.matchId },
          include: { lineups: true },
        });
        if (!match)
          throw new ChampionshipError(
            "CHAMPIONSHIP_MATCH_NOT_FOUND",
            "Confronto não encontrado.",
            404,
          );
        if (match.state !== "IN_PROGRESS" || !match.checkInOpenedAt) {
          throw new ChampionshipError(
            "CHAMPIONSHIP_CHECK_IN_CLOSED",
            "O check-in deste confronto não está aberto.",
            409,
          );
        }
        const lineup = match.lineups.find((l) => l.discordUserId === input.discordUserId);
        if (!lineup) {
          throw new ChampionshipError(
            "CHAMPIONSHIP_NOT_IN_LINEUP",
            "Você não está escalado para este confronto.",
            409,
          );
        }
        if (!lineup.confirmed) {
          await tx.championshipLineup.update({
            where: { id: lineup.id },
            data: { confirmed: true, confirmedAt: input.now, updatedAt: input.now },
          });
        }
        return tx.championshipMatch.findUnique({
          where: { id: match.id },
          include: { lineups: true, submissions: true },
        });
      });
    },

    /**
     * Grava a sala do jogo (RF-CAM-006): nome fixo e senha de duas letras, geradas no controlador.
     * @param {{ matchId: string, roomName: string, roomPassword: string, actorDiscordId: string, now: Date }} input
     */
    async setRoom(input) {
      return client.$transaction(async (tx) => {
        const match = await tx.championshipMatch.findUnique({ where: { id: input.matchId } });
        if (!match)
          throw new ChampionshipError(
            "CHAMPIONSHIP_MATCH_NOT_FOUND",
            "Confronto não encontrado.",
            404,
          );
        if (isTerminalMatch(match.state)) {
          throw new ChampionshipError(
            "CHAMPIONSHIP_MATCH_DONE",
            "Este confronto já foi encerrado.",
            409,
          );
        }
        const updated = await tx.championshipMatch.update({
          where: { id: match.id },
          data: {
            roomName: input.roomName,
            roomPassword: input.roomPassword,
            updatedAt: input.now,
          },
        });
        await tx.auditLog.create({
          data: {
            action: "championship.room",
            actorDiscordId: input.actorDiscordId,
            entityType: "Championship",
            entityId: match.championshipId,
            metadata: { matchId: match.id, roomName: input.roomName },
            createdAt: input.now,
          },
        });
        return updated;
      });
    },

    /**
     * Registro oficial de resultado por um clube (RF-CAM-011). Aceita uma submissão por clube; quando
     * as duas coincidem, aplica o resultado; se divergem, marca RESULTADO DIVERGENTE. A validação de
     * clube/vencedor pertencerem ao confronto é feita aqui.
     * @param {{ matchId: string, reportingClubId: string, winnerClubId: string, homeScore: number, awayScore: number, decisionType: string, submittedByDiscordUserId: string, now: Date }} input
     * @returns {Promise<{ status: "AWAITING" | "DISPUTED" | "APPLIED", match: any }>}
     */
    async submitResult(input) {
      return client.$transaction(
        async (tx) => {
          const match = await tx.championshipMatch.findUnique({
            where: { id: input.matchId },
            include: { lineups: true, submissions: true },
          });
          if (!match)
            throw new ChampionshipError(
              "CHAMPIONSHIP_MATCH_NOT_FOUND",
              "Confronto não encontrado.",
              404,
            );
          if (isTerminalMatch(match.state)) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_MATCH_DONE",
              "Este confronto já foi encerrado.",
              409,
            );
          }
          if (!match.checkInOpenedAt) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_CHECK_IN_NOT_OPENED",
              "Abra o check-in do confronto antes de registrar o resultado.",
              409,
            );
          }
          if (
            input.reportingClubId !== match.homeClubId &&
            input.reportingClubId !== match.awayClubId
          ) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_CLUB_NOT_IN_MATCH",
              "Este clube não joga este confronto.",
              409,
            );
          }
          if (input.winnerClubId !== match.homeClubId && input.winnerClubId !== match.awayClubId) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_WINNER_NOT_IN_MATCH",
              "O vencedor precisa ser um dos dois clubes.",
              409,
            );
          }
          const championship = await tx.championship.findUnique({
            where: { id: match.championshipId },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );

          await tx.championshipResultSubmission.upsert({
            where: {
              matchId_reportingClubId: {
                matchId: match.id,
                reportingClubId: input.reportingClubId,
              },
            },
            create: {
              matchId: match.id,
              reportingClubId: input.reportingClubId,
              winnerClubId: input.winnerClubId,
              homeScore: input.homeScore,
              awayScore: input.awayScore,
              decisionType: input.decisionType,
              submittedByDiscordUserId: input.submittedByDiscordUserId,
              createdAt: input.now,
            },
            update: {
              winnerClubId: input.winnerClubId,
              homeScore: input.homeScore,
              awayScore: input.awayScore,
              decisionType: input.decisionType,
              submittedByDiscordUserId: input.submittedByDiscordUserId,
              updatedAt: input.now,
            },
          });

          const submissions = await tx.championshipResultSubmission.findMany({
            where: { matchId: match.id },
          });
          if (submissions.length < 2) {
            const updated = await tx.championshipMatch.update({
              where: { id: match.id },
              data: { state: "AWAITING_RESULT", updatedAt: input.now },
              include: { lineups: true, submissions: true },
            });
            return { status: "AWAITING", match: updated };
          }
          const [first, second] = submissions;
          if (!submissionsAgree(first, second)) {
            const disputed = await tx.championshipMatch.update({
              where: { id: match.id },
              data: { state: "RESULT_DISPUTED", updatedAt: input.now },
              include: { lineups: true, submissions: true },
            });
            return { status: "DISPUTED", match: disputed };
          }
          const loserClubId =
            first.winnerClubId === match.homeClubId ? match.awayClubId : match.homeClubId;
          const applied = await applyMatchResultInTx(tx, {
            match,
            championship,
            winnerClubId: first.winnerClubId,
            loserClubId,
            homeScore: first.homeScore,
            awayScore: first.awayScore,
            decisionType: first.decisionType,
            now: input.now,
          });
          return { status: "APPLIED", match: applied };
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * O organizador decide um confronto em RESULTADO DIVERGENTE (RF-CAM-011) ou força o registro.
     * Aplica o mesmo fluxo de efeitos.
     * @param {{ matchId: string, winnerClubId: string, homeScore: number, awayScore: number, decisionType: string, actorDiscordId: string, justification: string, now: Date }} input
     */
    async resolveDispute(input) {
      return client.$transaction(
        async (tx) => {
          const match = await tx.championshipMatch.findUnique({
            where: { id: input.matchId },
            include: { lineups: true, submissions: true },
          });
          if (!match)
            throw new ChampionshipError(
              "CHAMPIONSHIP_MATCH_NOT_FOUND",
              "Confronto não encontrado.",
              404,
            );
          if (isTerminalMatch(match.state)) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_MATCH_DONE",
              "Este confronto já foi encerrado.",
              409,
            );
          }
          if (!match.checkInOpenedAt) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_CHECK_IN_NOT_OPENED",
              "Abra o check-in do confronto antes de registrar o resultado.",
              409,
            );
          }
          if (input.winnerClubId !== match.homeClubId && input.winnerClubId !== match.awayClubId) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_WINNER_NOT_IN_MATCH",
              "O vencedor precisa ser um dos dois clubes.",
              409,
            );
          }
          const championship = await tx.championship.findUnique({
            where: { id: match.championshipId },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );
          const loserClubId =
            input.winnerClubId === match.homeClubId ? match.awayClubId : match.homeClubId;
          await tx.auditLog.create({
            data: {
              action: "championship.dispute.resolve",
              actorDiscordId: input.actorDiscordId,
              entityType: "Championship",
              entityId: championship.id,
              metadata: {
                matchId: match.id,
                winnerClubId: input.winnerClubId,
                justification: input.justification,
              },
              createdAt: input.now,
            },
          });
          const applied = await applyMatchResultInTx(tx, {
            match,
            championship,
            winnerClubId: input.winnerClubId,
            loserClubId,
            homeScore: input.homeScore,
            awayScore: input.awayScore,
            decisionType: input.decisionType,
            actorDiscordId: input.actorDiscordId,
            now: input.now,
          });
          return applied;
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Aplica um W.O. (RF-CAM-007). Com `advancingClubId`, o clube presente avança, recebe +1 Ponto de
     * Clube e nenhum MMR; na grande final vira campeão (+3). Com `advancingClubId` nulo (os dois
     * falharam), o confronto vira sem-vencedor: ninguém pontua e a vaga seguinte fica vazia para o
     * organizador resolver; na final, não há campeão.
     * @param {{ matchId: string, advancingClubId: string | null, actorDiscordId: string, reason: string, now: Date }} input
     */
    async applyWalkover(input) {
      return client.$transaction(
        async (tx) => {
          const match = await tx.championshipMatch.findUnique({ where: { id: input.matchId } });
          if (!match)
            throw new ChampionshipError(
              "CHAMPIONSHIP_MATCH_NOT_FOUND",
              "Confronto não encontrado.",
              404,
            );
          if (isTerminalMatch(match.state)) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_MATCH_DONE",
              "Este confronto já foi encerrado.",
              409,
            );
          }
          const championship = await tx.championship.findUnique({
            where: { id: match.championshipId },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );
          if (
            input.advancingClubId &&
            input.advancingClubId !== match.homeClubId &&
            input.advancingClubId !== match.awayClubId
          ) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_CLUB_NOT_IN_MATCH",
              "O clube que avança precisa ser um dos dois.",
              409,
            );
          }

          const updatedMatch = await tx.championshipMatch.update({
            where: { id: match.id },
            data: {
              state: "WALKOVER",
              winnerClubId: input.advancingClubId,
              decisionType: "WALKOVER",
              resultAppliedAt: input.now,
              updatedAt: input.now,
            },
          });
          await tx.auditLog.create({
            data: {
              action: "championship.walkover",
              actorDiscordId: input.actorDiscordId,
              entityType: "Championship",
              entityId: championship.id,
              metadata: {
                matchId: match.id,
                advancingClubId: input.advancingClubId,
                reason: input.reason,
              },
              createdAt: input.now,
            },
          });

          if (!input.advancingClubId) {
            // Duplo W.O.: ninguém avança. Numa liga, um confronto sem vencedor não coroa ninguém — a
            // tabela decide no fim, então apenas segue. No mata-mata, só a grande final sem vencedor
            // encerra o campeonato sem campeão (no ida e volta, com os DOIS jogos dela fechados —
            // quem confere isso é o `advanceTwoLeggedTieInTx`).
            if ((championship.format ?? "KNOCKOUT") === "ROUND_ROBIN") return updatedMatch;
            const handledAsTie = await advanceTwoLeggedTieInTx(tx, {
              championshipId: championship.id,
              match: updatedMatch,
              actorDiscordId: input.actorDiscordId,
              now: input.now,
            });
            if (handledAsTie) return updatedMatch;
            if (!nextSlotFor(match.slot)) {
              await tx.championship.update({
                where: { id: championship.id },
                data: { state: "COMPLETED", completedAt: input.now, updatedAt: input.now },
              });
            }
            return updatedMatch;
          }

          // +1 Ponto de Clube ao que avança (sem MMR).
          await tx.club.update({
            where: { id: input.advancingClubId },
            data: {
              clubPoints: { increment: CHAMPIONSHIP_WIN_POINTS },
              monthlyMatchWins: { increment: 1 },
              updatedAt: input.now,
            },
          });
          // Liga (ROUND_ROBIN, 2.0.0): sem avanço; ao concluir tudo, campeão sai da tabela.
          if ((championship.format ?? "KNOCKOUT") === "ROUND_ROBIN") {
            await settleLeagueIfComplete(tx, {
              championshipId: championship.id,
              actorDiscordId: input.actorDiscordId,
              now: input.now,
            });
            return updatedMatch;
          }

          // Ida e volta: o W.O. dá o jogo (e o +1) ao presente, mas quem avança sai do confronto
          // inteiro — o outro jogo ainda pode virar o agregado.
          const handledAsTie = await advanceTwoLeggedTieInTx(tx, {
            championshipId: championship.id,
            match: updatedMatch,
            actorDiscordId: input.actorDiscordId,
            now: input.now,
          });
          if (handledAsTie) return updatedMatch;

          const next = nextSlotFor(match.slot);
          if (next) {
            const field = next.as === "home" ? "homeClubId" : "awayClubId";
            await tx.championshipMatch.updateMany({
              where: { championshipId: championship.id, slot: next.slot },
              data: { [field]: input.advancingClubId, updatedAt: input.now },
            });
            await tx.championshipMatch.updateMany({
              where: {
                championshipId: championship.id,
                slot: next.slot,
                state: "PENDING",
                homeClubId: { not: null },
                awayClubId: { not: null },
              },
              data: { state: "SCHEDULED", updatedAt: input.now },
            });
          } else {
            // W.O. na grande final de jogo único: o presente é campeão (+3) e ganha o troféu permanente.
            await crownChampionInTx(tx, {
              championshipId: championship.id,
              clubId: input.advancingClubId,
              actorDiscordId: input.actorDiscordId,
              metadata: { walkover: true },
              now: input.now,
            });
          }
          return updatedMatch;
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Correção administrativa de um confronto já resolvido (RF-CAM-010/011): reverte integralmente os
     * lançamentos de MMR anteriores e os Pontos de Clube do vencedor anterior, e aplica o novo
     * resultado — tudo auditado, numa única transação. Se o confronto dependente ainda não abriu o
     * check-in, a chave é atualizada; se já abriu, a progressão fica congelada (só placar/MMR/pontos).
     * @param {{ matchId: string, winnerClubId: string, homeScore: number, awayScore: number, decisionType: string, actorDiscordId: string, justification: string, correctionId: string, now: Date }} input
     */
    async adminCorrectResult(input) {
      return client.$transaction(
        async (tx) => {
          const match = await tx.championshipMatch.findUnique({
            where: { id: input.matchId },
            include: { lineups: true },
          });
          if (!match)
            throw new ChampionshipError(
              "CHAMPIONSHIP_MATCH_NOT_FOUND",
              "Confronto não encontrado.",
              404,
            );
          if (match.state !== "COMPLETED" && match.state !== "WALKOVER") {
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_CORRECTABLE",
              "Só um confronto já concluído pode ser corrigido.",
              409,
            );
          }
          if (input.winnerClubId !== match.homeClubId && input.winnerClubId !== match.awayClubId) {
            throw new ChampionshipError(
              "CHAMPIONSHIP_WINNER_NOT_IN_MATCH",
              "O vencedor precisa ser um dos dois clubes.",
              409,
            );
          }
          const championship = await tx.championship.findUnique({
            where: { id: match.championshipId },
          });
          if (!championship)
            throw new ChampionshipError(
              "CHAMPIONSHIP_NOT_FOUND",
              "Campeonato não encontrado.",
              404,
            );

          const previousWinnerClubId = match.winnerClubId;
          // Ida e volta (2.0.0): o que decide a chave é o CONFRONTO, não o jogo. `tie` é o confronto
          // deste jogo (a volta perde o "V"); `isTwoLegged` distingue a chave nova da legada.
          const tie = tieOfSlot(match.slot);
          const [firstSlot, secondSlot] = legSlotsForTie(tie);
          const tieLegs = await tx.championshipMatch.findMany({
            where: { championshipId: championship.id, slot: { in: [firstSlot, secondSlot] } },
            select: { slot: true },
          });
          const isTwoLegged = tieLegs.length === CHAMPIONSHIP_KNOCKOUT_LEGS;
          const isDecider = !nextSlotFor(tie);
          // No jogo único, o vencedor da final levou o +1 E o +3 juntos, então a reversão do título
          // sai do mesmo clube. No ida e volta o +3 foi para o campeão do AGREGADO, que pode não ser
          // o vencedor deste jogo — esse caso é revertido separadamente logo abaixo.
          const isFinal = isDecider && !isTwoLegged;

          // 1. Reverte o MMR ainda em vigor (não revertido) deste confronto.
          const priorEntries = await tx.mmrLedgerEntry.findMany({
            where: { sourceType: "championship", sourceId: match.id, reason: "TOURNAMENT_RESULT" },
          });
          const reversedIds = new Set(
            (
              await tx.mmrLedgerEntry.findMany({
                where: { reversalOfId: { in: priorEntries.map((e) => e.id) } },
                select: { reversalOfId: true },
              })
            ).map((e) => e.reversalOfId),
          );
          await lockProfilesInOrder(
            tx,
            priorEntries.map((e) => e.profileId),
          );
          for (const entry of [...priorEntries].sort(byProfile)) {
            if (reversedIds.has(entry.id)) continue;
            const profile = await tx.playerProfile.findUnique({ where: { id: entry.profileId } });
            if (!profile || profile.status !== "ACTIVE") continue;
            const wasWin = entry.metadata && entry.metadata.isWinner === true;
            await applyMmrInTx(tx, {
              profile,
              amount: -entry.appliedAmount,
              reason: "REVERSAL",
              action: "championship.result.reversal",
              championshipId: championship.id,
              matchId: match.id,
              actorDiscordId: input.actorDiscordId,
              idempotencyKey: `championship:${match.id}:reversal:${entry.id}`,
              reversalOfId: entry.id,
              metadata: { justification: input.justification, correctionId: input.correctionId },
              extraProfileData: wasWin ? { wins: { decrement: 1 } } : { losses: { decrement: 1 } },
              now: input.now,
            });
          }

          // 2. Reverte os Pontos de Clube do vencedor anterior (e o bônus de título, se era a final).
          if (previousWinnerClubId) {
            await tx.club.update({
              where: { id: previousWinnerClubId },
              data: {
                clubPoints: {
                  decrement: CHAMPIONSHIP_WIN_POINTS + (isFinal ? CHAMPIONSHIP_TITLE_BONUS : 0),
                },
                monthlyMatchWins: { decrement: 1 },
                ...(isFinal
                  ? { monthlyTitles: { decrement: 1 }, championshipTitles: { decrement: 1 } }
                  : {}),
                updatedAt: input.now,
              },
            });
          }
          if (isFinal) {
            await tx.championship.update({
              where: { id: championship.id },
              data: { championClubId: null, updatedAt: input.now },
            });
          }
          // Ida e volta: corrigir qualquer um dos dois jogos da grande final reabre o título — o +3
          // volta do campeão registrado (o do agregado) e a decisão do confronto é refeita adiante.
          if (isDecider && isTwoLegged && championship.championClubId) {
            await tx.club.update({
              where: { id: championship.championClubId },
              data: {
                clubPoints: { decrement: CHAMPIONSHIP_TITLE_BONUS },
                monthlyTitles: { decrement: 1 },
                championshipTitles: { decrement: 1 },
                updatedAt: input.now,
              },
            });
            await tx.championship.update({
              where: { id: championship.id },
              data: { championClubId: null, updatedAt: input.now },
            });
          }

          // 3. Coloca o confronto de volta em estado não terminal e reaplica com chaves idempotentes novas.
          const reopened = await tx.championshipMatch.update({
            where: { id: match.id },
            data: {
              state: "IN_PROGRESS",
              winnerClubId: null,
              resultAppliedAt: null,
              updatedAt: input.now,
            },
            include: { lineups: true },
          });
          const loserClubId =
            input.winnerClubId === match.homeClubId ? match.awayClubId : match.homeClubId;

          // A progressão só é atualizada se o confronto seguinte ainda não abriu o check-in. No ida e
          // volta, basta um dos dois jogos do confronto seguinte ter aberto para congelar.
          const next = nextSlotFor(tie);
          const nextSlots = next ? (isTwoLegged ? legSlotsForTie(next.slot) : [next.slot]) : [];
          let freezeProgression = false;
          /** Quem já estava no confronto seguinte por este lado, para restaurar se congelar. */
          let advancedClubIdBefore = null;
          if (next) {
            const opened = await tx.championshipMatch.findFirst({
              where: {
                championshipId: championship.id,
                slot: { in: nextSlots },
                checkInOpenedAt: { not: null },
              },
            });
            if (opened) freezeProgression = true;
            const nextFirstLeg = await tx.championshipMatch.findFirst({
              where: { championshipId: championship.id, slot: next.slot },
            });
            advancedClubIdBefore = nextFirstLeg
              ? next.as === "home"
                ? nextFirstLeg.homeClubId
                : nextFirstLeg.awayClubId
              : null;
          }

          await tx.auditLog.create({
            data: {
              action: "championship.result.correct",
              actorDiscordId: input.actorDiscordId,
              entityType: "Championship",
              entityId: championship.id,
              metadata: {
                matchId: match.id,
                previousWinnerClubId,
                winnerClubId: input.winnerClubId,
                justification: input.justification,
                correctionId: input.correctionId,
                freezeProgression,
              },
              createdAt: input.now,
            },
          });

          const applied = await applyMatchResultInTx(tx, {
            match: reopened,
            championship,
            winnerClubId: input.winnerClubId,
            loserClubId,
            homeScore: input.homeScore,
            awayScore: input.awayScore,
            decisionType: input.decisionType,
            actorDiscordId: input.actorDiscordId,
            correctionId: input.correctionId,
            now: input.now,
          });

          // Se a progressão está congelada, desfaz a atualização de clube no confronto seguinte que
          // applyMatchResultInTx acabou de fazer (mantém quem já avançou). No ida e volta são os dois
          // jogos do confronto seguinte, com o mando invertido na volta.
          if (freezeProgression && next && advancedClubIdBefore) {
            const firstField = next.as === "home" ? "homeClubId" : "awayClubId";
            await tx.championshipMatch.updateMany({
              where: { championshipId: championship.id, slot: next.slot },
              data: { [firstField]: advancedClubIdBefore, updatedAt: input.now },
            });
            if (isTwoLegged) {
              const secondField = next.as === "home" ? "awayClubId" : "homeClubId";
              await tx.championshipMatch.updateMany({
                where: { championshipId: championship.id, slot: legSlotsForTie(next.slot)[1] },
                data: { [secondField]: advancedClubIdBefore, updatedAt: input.now },
              });
            }
          }
          return applied;
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Cancela um campeonato (RF-CAM). Não reverte resultados já aplicados — partidas passadas
     * continuam válidas. @param {{ championshipId: string, reason: string, actorDiscordId: string, now: Date }} input
     */
    async cancelChampionship(input) {
      return client.$transaction(async (tx) => {
        const championship = await tx.championship.findUnique({
          where: { id: input.championshipId },
        });
        if (!championship)
          throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.", 404);
        if (isTerminalChampionshipState(championship.state)) return championship;
        const updated = await tx.championship.update({
          where: { id: championship.id },
          data: {
            state: "CANCELLED",
            cancelledReason: input.reason,
            cancelledAt: input.now,
            updatedAt: input.now,
          },
          include: championshipInclude,
        });
        await tx.auditLog.create({
          data: {
            action: "championship.cancel",
            actorDiscordId: input.actorDiscordId,
            entityType: "Championship",
            entityId: championship.id,
            metadata: { reason: input.reason },
            createdAt: input.now,
          },
        });
        return updated;
      });
    },

    /**
     * RF-CAM-012: ao reiniciar, os confrontos em check-in (IN_PROGRESS sem resultado aplicado) voltam
     * para SCHEDULED com o check-in reaberto do zero (confirmações limpas). Resultados já aplicados,
     * a chave e os campeonatos permanecem. Devolve os campeonatos afetados para o painel reeditar.
     * @param {{ now: Date }} input
     */
    async recoverActiveMatches(input) {
      const inFlight = await client.championshipMatch.findMany({
        where: { state: "IN_PROGRESS", resultAppliedAt: null },
        select: { id: true, championshipId: true },
      });
      /** @type {Set<string>} */
      const affected = new Set();
      for (const { id, championshipId } of inFlight) {
        await client.$transaction(async (tx) => {
          const match = await tx.championshipMatch.findUnique({ where: { id } });
          if (!match || match.state !== "IN_PROGRESS" || match.resultAppliedAt) return;
          await tx.championshipLineup.updateMany({
            where: { matchId: id, confirmed: true },
            data: { confirmed: false, confirmedAt: null, updatedAt: input.now },
          });
          await tx.championshipMatch.update({
            where: { id },
            data: { state: "SCHEDULED", checkInOpenedAt: null, updatedAt: input.now },
          });
          await tx.auditLog.create({
            data: {
              action: "championship.match.pausedByRestart",
              entityType: "Championship",
              entityId: championshipId,
              metadata: { matchId: id },
              createdAt: input.now,
            },
          });
        });
        affected.add(championshipId);
      }
      if (affected.size === 0) return [];
      return client.championship.findMany({
        where: { id: { in: [...affected] } },
        include: championshipInclude,
      });
    },

    // ─────────────────────────────── Consultas (painel e app web) ───────────────────────────────

    /**
     * Guarda o id do canal só-de-fundadores criado para este campeonato (RF-CAM-009).
     * @param {{ championshipId: string, foundersChannelId: string | null, now: Date }} input
     */
    async setFoundersChannel(input) {
      return client.championship.update({
        where: { id: input.championshipId },
        data: { foundersChannelId: input.foundersChannelId, updatedAt: input.now },
        include: championshipInclude,
      });
    },

    /** @param {string} championshipId */
    getChampionshipById(championshipId) {
      return client.championship.findUnique({
        where: { id: championshipId },
        include: championshipInclude,
      });
    },

    /** @param {string} matchId */
    getMatchById(matchId) {
      return client.championshipMatch.findUnique({
        where: { id: matchId },
        include: { lineups: true, submissions: true },
      });
    },

    /** @param {{ guildId: string, language: "EN" | "ES_BR" | "EU" }} input */
    getActiveChampionship(input) {
      return client.championship.findFirst({
        where: {
          guildId: input.guildId,
          language: input.language,
          state: { notIn: ["COMPLETED", "CANCELLED"] },
        },
        include: championshipInclude,
      });
    },

    /** @param {{ guildId: string }} input */
    listActiveChampionships(input) {
      return client.championship.findMany({
        where: { guildId: input.guildId, state: { notIn: ["COMPLETED", "CANCELLED"] } },
        include: championshipInclude,
        orderBy: { createdAt: "asc" },
      });
    },

    /** @param {{ guildId: string, limit?: number }} input */
    listRecentChampionships(input) {
      return client.championship.findMany({
        where: { guildId: input.guildId },
        include: championshipInclude,
        orderBy: { createdAt: "desc" },
        take: input.limit ?? 10,
      });
    },

    /**
     * Resolve nome/recursos dos clubes referenciados por um campeonato (a chave guarda ids sem FK).
     * Usado pelo painel e pelo app web para exibir nomes. @param {string[]} clubIds
     */
    async getClubsByIds(clubIds) {
      const ids = [...new Set(clubIds.filter(Boolean))];
      if (ids.length === 0) return new Map();
      const clubs = await client.club.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          name: true,
          colorHex: true,
          crestUrl: true,
          league: true,
          discordRoleId: true,
          discordTextChannelId: true,
        },
      });
      return new Map(clubs.map((club) => [club.id, club]));
    },

    /**
     * Partidas de campeonato já encerradas (COMPLETED/WALKOVER) de que um clube participou, das mais
     * recentes para as mais antigas. Usado pelo app web para calcular aproveitamento, V×D e histórico
     * recente do clube. A chave guarda ids de clube sem FK, então filtramos por mandante/visitante.
     * @param {string} clubId @param {{ limit?: number }} [options]
     */
    async listTerminalMatchesForClub(clubId, options = {}) {
      return client.championshipMatch.findMany({
        where: {
          state: { in: [...TERMINAL_MATCH_STATES] },
          OR: [{ homeClubId: clubId }, { awayClubId: clubId }],
        },
        orderBy: [{ resultAppliedAt: "desc" }, { scheduledAt: "desc" }],
        ...(options.limit ? { take: options.limit } : {}),
      });
    },
  });
}
