import {
  calculateAppliedMmrChange,
  getLockoutUntil,
  GOALKEEPERS_PER_MATCH,
  isTerminalMatchState,
  MatchError,
  requiredParticipants,
  resolveMatchMmrOutcomes,
} from "@sopo/core";

/** Estados não terminais de uma fila/partida (tudo menos COMPLETED e CANCELLED). */
const NON_TERMINAL_STATES = /** @type {const} */ ([
  "FILLING",
  "CHECK_IN",
  "TEAM_FORMATION",
  "READY_CHECK",
  "IN_PROGRESS",
  "VOTING",
  "UNDER_REVIEW",
]);

const queueInclude = /** @type {const} */ ({
  participants: {
    orderBy: { joinedAt: "asc" },
    // `mmr` entra na projeção (1.15.20) para o controlador saber quem é o jogador de maior MMR da
    // partida — ele é quem reporta o resultado no Normal/Mix.
    include: {
      profile: { select: { id: true, discordUserId: true, displayName: true, status: true, mmr: true } },
    },
  },
  votes: true,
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

/**
 * Repositório PostgreSQL das partidas comuns (RF-PAR). Segue o mesmo padrão do
 * `player-repository`: transações Serializable, trava de linha com `FOR UPDATE` em ordem estável
 * de `profileId` (evita deadlock), idempotência por chave única no livro de MMR, e auditoria na
 * mesma transação. O contador `activeMatchLockCount` do perfil é incrementado ao entrar na fila e
 * decrementado (com piso zero) ao sair ou quando a fila chega a um estado terminal — nunca duas
 * vezes para o mesmo participante.
 * @param {import("./generated/prisma/client.ts").PrismaClient} client
 */
export function createMatchRepository(client) {
  /**
   * Trava as linhas de perfil em ordem de `id` (mesma ordem em toda operação) para evitar deadlock
   * entre transações concorrentes. @param {any} tx @param {string[]} profileIds
   */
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
   * Aceita campos extras do perfil (vitórias/derrotas, `lastCompletedMatchAt`, decremento da trava).
   * @param {any} tx
   * @param {{
   *   profile: any, amount: number, reason: "MATCH_RESULT" | "PENALTY" | "REVERSAL",
   *   action: string, sourceId: string, actorDiscordId?: string | null,
   *   idempotencyKey: string, reversalOfId?: string | null, metadata?: any,
   *   extraProfileData?: Record<string, unknown>, now: Date,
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
        sourceType: "match",
        sourceId: input.sourceId,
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
        entityType: "MatchQueue",
        entityId: input.sourceId,
        metadata: {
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

  /** @param {any} tx @param {string} discordUserId */
  async function findActiveParticipation(tx, discordUserId) {
    return tx.matchParticipant.findFirst({
      where: {
        discordUserId,
        queue: { state: { in: [...NON_TERMINAL_STATES] } },
      },
      include: { queue: true },
    });
  }

  /** @param {any} tx @param {string} discordUserId @param {Date} now */
  async function assertNotLockedOut(tx, discordUserId, now) {
    const lockout = await tx.matchPlayerLockout.findFirst({
      where: { discordUserId, until: { gt: now } },
      orderBy: { until: "desc" },
    });
    if (lockout) {
      throw new MatchError(
        "MATCH_LOCKED_OUT",
        "Você está temporariamente impedido de entrar em filas por ter faltado a uma partida.",
        429,
      );
    }
  }

  /**
   * Decremento com piso zero da trava de posição para uma lista de perfis já travados.
   * @param {any} tx @param {any[]} participants @param {Date} now
   */
  async function releaseLocks(tx, participants, now) {
    for (const participant of participants) {
      await tx.$executeRawUnsafe(
        'UPDATE "PlayerProfile" SET "activeMatchLockCount" = GREATEST(0, "activeMatchLockCount" - 1), "updatedAt" = $2 WHERE "id" = $1',
        participant.profileId,
        now,
      );
    }
  }

  /**
   * Cancela uma fila/partida não terminal, liberando as travas e — quando pedido — penalizando os
   * ausentes. `penalty` nulo = sem penalidade (timeout de fila, saída do criador, reinício do bot).
   * @param {any} tx
   * @param {{ queue: any, reason: string, penalty: { stage: "CHECK_IN" | "READY" | "ALL", amount: number } | null, now: Date }} input
   */
  async function cancelQueueInTx(tx, input) {
    const queue = input.queue;
    if (isTerminalMatchState(queue.state)) return queue;
    const participants = queue.participants ?? [];
    await lockProfilesInOrder(
      tx,
      participants.map((participant) => participant.profileId),
    );

    for (const participant of [...participants].sort((a, b) => a.profileId.localeCompare(b.profileId))) {
      const profile = await tx.playerProfile.findUnique({ where: { id: participant.profileId } });
      const shouldPenalize =
        input.penalty !== null &&
        (input.penalty.stage === "ALL" ||
          (input.penalty.stage === "CHECK_IN" && !participant.checkedInAt) ||
          (input.penalty.stage === "READY" && !participant.readyAt));

      if (profile && profile.status === "ACTIVE" && shouldPenalize && input.penalty) {
        await applyMmrInTx(tx, {
          profile,
          amount: -input.penalty.amount,
          reason: "PENALTY",
          action: "match.penalty",
          sourceId: queue.id,
          idempotencyKey: `match:${queue.id}:penalty:${input.penalty.stage}:${participant.profileId}`,
          metadata: { stage: input.penalty.stage, reason: input.reason },
          extraProfileData: {
            activeMatchLockCount: Math.max(0, profile.activeMatchLockCount - 1),
          },
          now: input.now,
        });
        await tx.matchPlayerLockout.create({
          data: {
            profileId: participant.profileId,
            discordUserId: participant.discordUserId,
            reason: input.penalty.stage,
            until: getLockoutUntil(input.now),
            createdAt: input.now,
          },
        });
      } else {
        await tx.$executeRawUnsafe(
          'UPDATE "PlayerProfile" SET "activeMatchLockCount" = GREATEST(0, "activeMatchLockCount" - 1), "updatedAt" = $2 WHERE "id" = $1',
          participant.profileId,
          input.now,
        );
      }
    }

    return tx.matchQueue.update({
      where: { id: queue.id },
      data: {
        state: "CANCELLED",
        cancelledReason: input.reason,
        cancelledAt: input.now,
        updatedAt: input.now,
      },
      include: queueInclude,
    });
  }

  /**
   * Item 3 (2.2.1): quando o check-in expira sem todos confirmarem, em vez de cancelar tudo, REMOVE e
   * penaliza só os ausentes (−MMR + bloqueio), MANTÉM quem confirmou (reiniciando o check-in deles) e
   * volta a fila para FILLING — abrindo para novos jogadores completarem as vagas.
   * @param {any} tx @param {{ queue: any, penalty: { stage: string, amount: number } | null, now: Date }} input
   */
  async function reopenQueueDroppingNoShowsInTx(tx, input) {
    const queue = input.queue;
    const participants = queue.participants ?? [];
    await lockProfilesInOrder(
      tx,
      participants.map((participant) => participant.profileId),
    );
    for (const participant of [...participants].sort((a, b) =>
      a.profileId.localeCompare(b.profileId),
    )) {
      if (participant.checkedInAt) {
        // Confirmou: fica na fila, mas o check-in reinicia (novo round quando ela reabrir e encher).
        await tx.matchParticipant.update({
          where: { id: participant.id },
          data: { checkedInAt: null, readyAt: null, team: null, updatedAt: input.now },
        });
        continue;
      }
      // Ausente: penaliza + bloqueia, solta a trava de fila e REMOVE da fila.
      const profile = await tx.playerProfile.findUnique({ where: { id: participant.profileId } });
      if (profile && profile.status === "ACTIVE" && input.penalty) {
        await applyMmrInTx(tx, {
          profile,
          amount: -input.penalty.amount,
          reason: "PENALTY",
          action: "match.penalty",
          sourceId: queue.id,
          idempotencyKey: `match:${queue.id}:noshow:${participant.profileId}`,
          metadata: { stage: input.penalty.stage, reason: "CHECK_IN_TIMEOUT" },
          extraProfileData: {
            activeMatchLockCount: Math.max(0, profile.activeMatchLockCount - 1),
          },
          now: input.now,
        });
        await tx.matchPlayerLockout.create({
          data: {
            profileId: participant.profileId,
            discordUserId: participant.discordUserId,
            reason: input.penalty.stage,
            until: getLockoutUntil(input.now),
            createdAt: input.now,
          },
        });
      } else {
        await tx.$executeRawUnsafe(
          'UPDATE "PlayerProfile" SET "activeMatchLockCount" = GREATEST(0, "activeMatchLockCount" - 1), "updatedAt" = $2 WHERE "id" = $1',
          participant.profileId,
          input.now,
        );
      }
      await tx.matchParticipant.delete({ where: { id: participant.id } });
    }
    return tx.matchQueue.update({
      where: { id: queue.id },
      data: { state: "FILLING", filledAt: null, updatedAt: input.now },
      include: queueInclude,
    });
  }

  return Object.freeze({
    /**
     * Cria a fila (RF-PAR-001), inscrevendo o criador como participante e travando sua posição.
     * @param {{ guildId: string, forumThreadId: string, teamSize: 5 | 6, mode: "MIX" | "NORMAL", creatorDiscordUserId: string, now: Date }} input
     */
    async createQueue(input) {
      try {
        return await client.$transaction(
          async (tx) => {
            const existing = await tx.matchQueue.findUnique({
              where: { forumThreadId: input.forumThreadId },
              include: queueInclude,
            });
            if (existing) return existing;

            const profile = await tx.playerProfile.findFirst({
              where: { discordUserId: input.creatorDiscordUserId, status: "ACTIVE" },
            });
            if (!profile) {
              throw new MatchError(
                "MATCH_PROFILE_REQUIRED",
                "Crie seu perfil de jogador no Score Mundial antes de organizar uma partida.",
                409,
              );
            }
            await assertNotLockedOut(tx, input.creatorDiscordUserId, input.now);
            const active = await findActiveParticipation(tx, input.creatorDiscordUserId);
            if (active) {
              throw new MatchError(
                "MATCH_ALREADY_IN_QUEUE",
                "Você já está em uma fila ou partida ativa.",
                409,
              );
            }

            await tx.$queryRawUnsafe(
              'SELECT "id" FROM "PlayerProfile" WHERE "id" = $1 FOR UPDATE',
              profile.id,
            );
            const queue = await tx.matchQueue.create({
              data: {
                guildId: input.guildId,
                forumThreadId: input.forumThreadId,
                teamSize: input.teamSize,
                mode: input.mode,
                durationMinutes: input.durationMinutes ?? 30,
                state: "FILLING",
                creatorDiscordUserId: input.creatorDiscordUserId,
                createdAt: input.now,
                participants: {
                  create: {
                    profileId: profile.id,
                    discordUserId: input.creatorDiscordUserId,
                    isCreator: true,
                    joinedAt: input.now,
                  },
                },
              },
              include: queueInclude,
            });
            await tx.playerProfile.update({
              where: { id: profile.id },
              data: { activeMatchLockCount: { increment: 1 }, updatedAt: input.now },
            });
            return queue;
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const existing = await client.matchQueue.findUnique({
            where: { forumThreadId: input.forumThreadId },
            include: queueInclude,
          });
          if (existing) return existing;
        }
        throw error;
      }
    },

    /**
     * Entra numa fila em preenchimento (RF-PAR-002), travando a posição. @param {{ forumThreadId: string, discordUserId: string, now: Date }} input
     */
    async joinQueue(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { forumThreadId: input.forumThreadId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          if (queue.state !== "FILLING") {
            throw new MatchError("MATCH_NOT_FILLING", "Esta fila não está mais aberta.", 409);
          }
          if (queue.participants.some((p) => p.discordUserId === input.discordUserId)) {
            return queue;
          }
          if (queue.participants.length >= requiredParticipants(queue.teamSize)) {
            throw new MatchError("MATCH_FULL", "A fila já está cheia.", 409);
          }
          const profile = await tx.playerProfile.findFirst({
            where: { discordUserId: input.discordUserId, status: "ACTIVE" },
          });
          if (!profile) {
            throw new MatchError(
              "MATCH_PROFILE_REQUIRED",
              "Crie seu perfil de jogador no Score Mundial antes de entrar em uma partida.",
              409,
            );
          }
          await assertNotLockedOut(tx, input.discordUserId, input.now);
          const active = await findActiveParticipation(tx, input.discordUserId);
          if (active) {
            throw new MatchError(
              "MATCH_ALREADY_IN_QUEUE",
              "Você já está em uma fila ou partida ativa.",
              409,
            );
          }

          await tx.$queryRawUnsafe(
            'SELECT "id" FROM "PlayerProfile" WHERE "id" = $1 FOR UPDATE',
            profile.id,
          );
          await tx.matchParticipant.create({
            data: {
              queueId: queue.id,
              profileId: profile.id,
              discordUserId: input.discordUserId,
              joinedAt: input.now,
            },
          });
          await tx.playerProfile.update({
            where: { id: profile.id },
            data: { activeMatchLockCount: { increment: 1 }, updatedAt: input.now },
          });
          return tx.matchQueue.findUnique({ where: { id: queue.id }, include: queueInclude });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Sai da fila. Se for o criador, cancela toda a fila (RF-PAR-003). @param {{ forumThreadId: string, discordUserId: string, now: Date }} input
     */
    async leaveQueue(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { forumThreadId: input.forumThreadId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          if (queue.state !== "FILLING") {
            throw new MatchError(
              "MATCH_NOT_FILLING",
              "Só é possível sair enquanto a fila ainda está aberta.",
              409,
            );
          }
          const participant = queue.participants.find(
            (p) => p.discordUserId === input.discordUserId,
          );
          if (!participant) {
            throw new MatchError("MATCH_NOT_PARTICIPANT", "Você não está nesta fila.", 409);
          }

          if (participant.isCreator) {
            const cancelled = await cancelQueueInTx(tx, {
              queue,
              reason: "CREATOR_LEFT",
              penalty: null,
              now: input.now,
            });
            return { queue: cancelled, cancelledByCreator: true };
          }

          await lockProfilesInOrder(tx, [participant.profileId]);
          await tx.matchParticipant.delete({ where: { id: participant.id } });
          await tx.$executeRawUnsafe(
            'UPDATE "PlayerProfile" SET "activeMatchLockCount" = GREATEST(0, "activeMatchLockCount" - 1), "updatedAt" = $2 WHERE "id" = $1',
            participant.profileId,
            input.now,
          );
          const refreshed = await tx.matchQueue.findUnique({
            where: { id: queue.id },
            include: queueInclude,
          });
          return { queue: refreshed, cancelledByCreator: false };
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Marca ou desmarca a vaga de goleiro (RF-PAR-002), respeitando o máximo de dois goleiros.
     * @param {{ forumThreadId: string, discordUserId: string, isGoalkeeper: boolean, now: Date }} input
     */
    async setGoalkeeper(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { forumThreadId: input.forumThreadId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          if (queue.state !== "FILLING") {
            throw new MatchError(
              "MATCH_NOT_FILLING",
              "As vagas de goleiro só mudam enquanto a fila está aberta.",
              409,
            );
          }
          const participant = queue.participants.find(
            (p) => p.discordUserId === input.discordUserId,
          );
          if (!participant) {
            throw new MatchError("MATCH_NOT_PARTICIPANT", "Você não está nesta fila.", 409);
          }
          if (input.isGoalkeeper === participant.isGoalkeeper) return queue;
          if (input.isGoalkeeper) {
            const goalkeepers = queue.participants.filter((p) => p.isGoalkeeper).length;
            if (goalkeepers >= GOALKEEPERS_PER_MATCH) {
              throw new MatchError(
                "MATCH_GOALKEEPERS_FULL",
                "As duas vagas de goleiro já estão ocupadas.",
                409,
              );
            }
          }
          await tx.matchParticipant.update({
            where: { id: participant.id },
            data: { isGoalkeeper: input.isGoalkeeper },
          });
          return tx.matchQueue.findUnique({ where: { id: queue.id }, include: queueInclude });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** Move FILLING → CHECK_IN quando cheia e com dois goleiros. @param {{ queueId: string, now: Date }} input */
    async beginCheckIn(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { id: input.queueId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "FILLING") return queue;
        const full = queue.participants.length === requiredParticipants(queue.teamSize);
        const goalkeepers = queue.participants.filter((p) => p.isGoalkeeper).length;
        if (!full || goalkeepers !== GOALKEEPERS_PER_MATCH) {
          throw new MatchError(
            "MATCH_NOT_READY_FOR_CHECK_IN",
            "A fila ainda não está cheia com dois goleiros.",
            409,
          );
        }
        return tx.matchQueue.update({
          where: { id: queue.id },
          data: { state: "CHECK_IN", filledAt: input.now, updatedAt: input.now },
          include: queueInclude,
        });
      });
    },

    /** Confirma o check-in de um participante (RF-PAR-004). @param {{ forumThreadId: string, discordUserId: string, now: Date }} input */
    async confirmCheckIn(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { forumThreadId: input.forumThreadId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "CHECK_IN") {
          throw new MatchError("MATCH_NOT_CHECK_IN", "O check-in não está aberto.", 409);
        }
        const participant = queue.participants.find((p) => p.discordUserId === input.discordUserId);
        if (!participant) {
          throw new MatchError("MATCH_NOT_PARTICIPANT", "Você não está nesta partida.", 409);
        }
        if (!participant.checkedInAt) {
          await tx.matchParticipant.update({
            where: { id: participant.id },
            data: { checkedInAt: input.now },
          });
        }
        return tx.matchQueue.findUnique({ where: { id: queue.id }, include: queueInclude });
      });
    },

    /**
     * Move CHECK_IN → TEAM_FORMATION. No MIX aplica a distribuição pronta (goleiros opostos); no
     * NORMAL deixa os times vazios para os jogadores escolherem. Exige todos com check-in.
     * @param {{ queueId: string, assignments?: Array<{ profileId: string, team: "TEAM_A" | "TEAM_B" }>, now: Date }} input
     */
    async beginTeamFormation(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { id: input.queueId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "CHECK_IN") return queue;
        const allCheckedIn = queue.participants.every((p) => p.checkedInAt);
        if (!allCheckedIn) {
          throw new MatchError(
            "MATCH_CHECK_IN_INCOMPLETE",
            "Nem todos confirmaram o check-in.",
            409,
          );
        }
        if (input.assignments) {
          for (const assignment of input.assignments) {
            await tx.matchParticipant.updateMany({
              where: { queueId: queue.id, profileId: assignment.profileId },
              data: { team: assignment.team },
            });
          }
        }
        return tx.matchQueue.update({
          where: { id: queue.id },
          data: { state: "TEAM_FORMATION", updatedAt: input.now },
          include: queueInclude,
        });
      });
    },

    /** NORMAL: registra a escolha de lado de um participante (RF-PAR-005). @param {{ forumThreadId: string, discordUserId: string, team: "TEAM_A" | "TEAM_B" | null, now: Date }} input */
    async pickTeam(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { forumThreadId: input.forumThreadId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "TEAM_FORMATION" || queue.mode !== "NORMAL") {
          throw new MatchError("MATCH_NOT_PICKING", "A escolha de time não está aberta.", 409);
        }
        const participant = queue.participants.find((p) => p.discordUserId === input.discordUserId);
        if (!participant) {
          throw new MatchError("MATCH_NOT_PARTICIPANT", "Você não está nesta partida.", 409);
        }
        await tx.matchParticipant.update({
          where: { id: participant.id },
          data: { team: input.team },
        });
        return tx.matchQueue.findUnique({ where: { id: queue.id }, include: queueInclude });
      });
    },

    /**
     * Move TEAM_FORMATION → READY_CHECK gravando a sala, a senha e os canais das equipes
     * (RF-PAR-006/007). @param {{ queueId: string, roomName: string, password: string, teamAChannelId: string | null, teamBChannelId: string | null, now: Date }} input
     */
    async setRoomReady(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { id: input.queueId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "TEAM_FORMATION") return queue;
        return tx.matchQueue.update({
          where: { id: queue.id },
          data: {
            state: "READY_CHECK",
            roomName: input.roomName,
            password: input.password,
            teamAChannelId: input.teamAChannelId,
            teamBChannelId: input.teamBChannelId,
            updatedAt: input.now,
          },
          include: queueInclude,
        });
      });
    },

    /** Confirma o PRONTO de um participante (RF-PAR-008). @param {{ forumThreadId: string, discordUserId: string, now: Date }} input */
    async confirmReady(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { forumThreadId: input.forumThreadId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "READY_CHECK") {
          throw new MatchError("MATCH_NOT_READY_CHECK", "A confirmação PRONTO não está aberta.", 409);
        }
        const participant = queue.participants.find((p) => p.discordUserId === input.discordUserId);
        if (!participant) {
          throw new MatchError("MATCH_NOT_PARTICIPANT", "Você não está nesta partida.", 409);
        }
        if (!participant.readyAt) {
          await tx.matchParticipant.update({
            where: { id: participant.id },
            data: { readyAt: input.now },
          });
        }
        return tx.matchQueue.findUnique({ where: { id: queue.id }, include: queueInclude });
      });
    },

    /** Move READY_CHECK → IN_PROGRESS quando todos ficaram prontos (RF-PAR-008). @param {{ queueId: string, now: Date }} input */
    async startMatch(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { id: input.queueId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "READY_CHECK") return queue;
        if (!queue.participants.every((p) => p.readyAt)) {
          throw new MatchError("MATCH_READY_INCOMPLETE", "Nem todos confirmaram PRONTO.", 409);
        }
        return tx.matchQueue.update({
          where: { id: queue.id },
          data: { state: "IN_PROGRESS", startedAt: input.now, updatedAt: input.now },
          include: queueInclude,
        });
      });
    },

    /** Abre a votação do resultado no quinto minuto (RF-PAR-008/009). @param {{ queueId: string, now: Date }} input */
    async openVoting(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { id: input.queueId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "IN_PROGRESS") return queue;
        return tx.matchQueue.update({
          where: { id: queue.id },
          data: { state: "VOTING", votingOpenedAt: input.now, updatedAt: input.now },
          include: queueInclude,
        });
      });
    },

    /** Registra/atualiza o voto de um participante (RF-PAR-009). @param {{ forumThreadId: string, discordUserId: string, votedTeam: "TEAM_A" | "TEAM_B", now: Date }} input */
    async castVote(input) {
      return client.$transaction(async (tx) => {
        const queue = await tx.matchQueue.findUnique({
          where: { forumThreadId: input.forumThreadId },
          include: queueInclude,
        });
        if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
        if (queue.state !== "VOTING") {
          throw new MatchError("MATCH_NOT_VOTING", "A votação não está aberta.", 409);
        }
        const participant = queue.participants.find((p) => p.discordUserId === input.discordUserId);
        if (!participant) {
          throw new MatchError("MATCH_NOT_PARTICIPANT", "Só participantes votam nesta partida.", 409);
        }
        await tx.matchVote.upsert({
          where: { queueId_profileId: { queueId: queue.id, profileId: participant.profileId } },
          create: {
            queueId: queue.id,
            profileId: participant.profileId,
            discordUserId: input.discordUserId,
            votedTeam: input.votedTeam,
            createdAt: input.now,
          },
          update: { votedTeam: input.votedTeam, updatedAt: input.now },
        });
        return tx.matchQueue.findUnique({ where: { id: queue.id }, include: queueInclude });
      });
    },

    /**
     * Conclui o resultado por maioria (RF-PAR-009/010): VOTING → COMPLETED, aplica MMR
     * (+roll/−roll), vitórias/derrotas, `lastCompletedMatchAt` e libera as travas — tudo atômico.
     * @param {{ queueId: string, winningTeam: "TEAM_A" | "TEAM_B", roll: number, now: Date }} input
     */
    async applyResult(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { id: input.queueId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          if (queue.state === "COMPLETED") return queue;
          if (queue.state !== "VOTING") {
            throw new MatchError("MATCH_NOT_VOTING", "A partida não está em votação.", 409);
          }
          const participants = queue.participants;
          await lockProfilesInOrder(tx, participants.map((p) => p.profileId));
          const outcomes = resolveMatchMmrOutcomes(
            participants.map((p) => ({
              profileId: p.profileId,
              discordUserId: p.discordUserId,
              team: p.team,
            })),
            input.winningTeam,
            input.roll,
          );

          for (const outcome of [...outcomes].sort((a, b) => a.profileId.localeCompare(b.profileId))) {
            const profile = await tx.playerProfile.findUnique({ where: { id: outcome.profileId } });
            if (profile && profile.status === "ACTIVE") {
              await applyMmrInTx(tx, {
                profile,
                amount: outcome.amount,
                reason: "MATCH_RESULT",
                action: "match.result",
                sourceId: queue.id,
                idempotencyKey: `match:${queue.id}:result:${outcome.profileId}`,
                metadata: { isWinner: outcome.isWinner, winningTeam: input.winningTeam },
                extraProfileData: {
                  ...(outcome.isWinner ? { wins: { increment: 1 } } : { losses: { increment: 1 } }),
                  lastCompletedMatchAt: input.now,
                  activeMatchLockCount: Math.max(0, profile.activeMatchLockCount - 1),
                },
                now: input.now,
              });
              await tx.playerActivityEvent.create({
                data: {
                  profileId: outcome.profileId,
                  type: "MATCH_COMPLETED",
                  idempotencyKey: `match:${queue.id}:activity:${outcome.profileId}`,
                  createdAt: input.now,
                },
              });
            } else if (profile) {
              await tx.$executeRawUnsafe(
                'UPDATE "PlayerProfile" SET "activeMatchLockCount" = GREATEST(0, "activeMatchLockCount" - 1), "updatedAt" = $2 WHERE "id" = $1',
                outcome.profileId,
                input.now,
              );
            }
          }

          return tx.matchQueue.update({
            where: { id: queue.id },
            data: {
              state: "COMPLETED",
              winningTeam: input.winningTeam,
              mmrRoll: input.roll,
              resultAppliedAt: input.now,
              updatedAt: input.now,
            },
            include: queueInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Penalidade fixa de −30 quando a votação termina sem maioria (RF-PAR-009): VOTING → CANCELLED.
     * @param {{ queueId: string, now: Date }} input
     */
    async applyNoMajority(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { id: input.queueId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          if (queue.state !== "VOTING") return queue;
          return cancelQueueInTx(tx, {
            queue,
            reason: "NO_MAJORITY",
            penalty: { stage: "ALL", amount: 30 },
            now: input.now,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Cancela uma fila/partida por thread. `penalty` decide quem perde MMR e leva bloqueio.
     * @param {{ forumThreadId: string, reason: string, penalty?: { stage: "CHECK_IN" | "READY" | "ALL", amount: number } | null, now: Date }} input
     */
    async cancelQueueByThread(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { forumThreadId: input.forumThreadId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          return cancelQueueInTx(tx, {
            queue,
            reason: input.reason,
            penalty: input.penalty ?? null,
            now: input.now,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** Cancela uma fila/partida por id (uso interno dos timers). @param {{ queueId: string, reason: string, penalty?: { stage: "CHECK_IN" | "READY" | "ALL", amount: number } | null, now: Date }} input */
    async cancelQueueById(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { id: input.queueId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          return cancelQueueInTx(tx, {
            queue,
            reason: input.reason,
            penalty: input.penalty ?? null,
            now: input.now,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** Item 3 (2.2.1): reabre a fila removendo/penalizando os ausentes do check-in e mantendo quem
     * confirmou (volta a FILLING). @param {{ queueId: string, penalty?: { stage: string, amount: number } | null, now: Date }} input */
    async reopenQueueDroppingNoShows(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { id: input.queueId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          if (queue.state !== "CHECK_IN") return queue;
          return reopenQueueDroppingNoShowsInTx(tx, {
            queue,
            penalty: input.penalty ?? null,
            now: input.now,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * RF-PAR-012: ao reiniciar, cancela toda fila/partida não terminal, sem penalidade nem
     * bloqueio, liberando as travas. Devolve as filas canceladas (com os ids dos canais e do post)
     * para o controlador limpar os recursos do Discord.
     * @param {{ now: Date }} input
     */
    async cancelAllActiveQueues(input) {
      const active = await client.matchQueue.findMany({
        where: { state: { in: [...NON_TERMINAL_STATES] } },
        select: { id: true },
      });
      /** @type {any[]} */
      const cancelled = [];
      for (const { id } of active) {
        const result = await client.$transaction(
          async (tx) => {
            const queue = await tx.matchQueue.findUnique({
              where: { id },
              include: queueInclude,
            });
            if (!queue || isTerminalMatchState(queue.state)) return null;
            return cancelQueueInTx(tx, {
              queue,
              reason: "BOT_RESTART",
              penalty: null,
              now: input.now,
            });
          },
          { isolationLevel: "Serializable" },
        );
        if (result) cancelled.push(result);
      }
      return cancelled;
    },

    /**
     * Correção administrativa de um resultado já concluído (RF-PAR-009): reverte integralmente os
     * lançamentos de MMR anteriores e aplica o novo resultado, tudo auditado. @param {{ queueId: string, winningTeam: "TEAM_A" | "TEAM_B", roll: number, actorDiscordId: string, justification: string, correctionId: string, now: Date }} input
     */
    async adminCorrectResult(input) {
      return client.$transaction(
        async (tx) => {
          const queue = await tx.matchQueue.findUnique({
            where: { id: input.queueId },
            include: queueInclude,
          });
          if (!queue) throw new MatchError("MATCH_NOT_FOUND", "Fila não encontrada.", 404);
          if (queue.state !== "COMPLETED") {
            throw new MatchError(
              "MATCH_NOT_CORRECTABLE",
              "Só um resultado já concluído pode ser corrigido.",
              409,
            );
          }
          const participants = queue.participants;
          await lockProfilesInOrder(tx, participants.map((p) => p.profileId));

          // 1. Reverte os lançamentos de resultado ainda em vigor (não revertidos).
          const priorEntries = await tx.mmrLedgerEntry.findMany({
            where: { sourceType: "match", sourceId: queue.id, reason: "MATCH_RESULT" },
          });
          const reversedIds = new Set(
            (
              await tx.mmrLedgerEntry.findMany({
                where: { reversalOfId: { in: priorEntries.map((entry) => entry.id) } },
                select: { reversalOfId: true },
              })
            ).map((entry) => entry.reversalOfId),
          );
          for (const entry of [...priorEntries].sort((a, b) => a.profileId.localeCompare(b.profileId))) {
            if (reversedIds.has(entry.id)) continue;
            const profile = await tx.playerProfile.findUnique({ where: { id: entry.profileId } });
            if (!profile || profile.status !== "ACTIVE") continue;
            const wasWin = entry.metadata && entry.metadata.isWinner === true;
            await applyMmrInTx(tx, {
              profile,
              amount: -entry.appliedAmount,
              reason: "REVERSAL",
              action: "match.result.reversal",
              sourceId: queue.id,
              actorDiscordId: input.actorDiscordId,
              idempotencyKey: `match:${queue.id}:reversal:${entry.id}`,
              reversalOfId: entry.id,
              metadata: { justification: input.justification, correctionId: input.correctionId },
              extraProfileData: wasWin
                ? { wins: { decrement: 1 } }
                : { losses: { decrement: 1 } },
              now: input.now,
            });
          }

          // 2. Aplica o resultado corrigido.
          const outcomes = resolveMatchMmrOutcomes(
            participants.map((p) => ({
              profileId: p.profileId,
              discordUserId: p.discordUserId,
              team: p.team,
            })),
            input.winningTeam,
            input.roll,
          );
          for (const outcome of [...outcomes].sort((a, b) => a.profileId.localeCompare(b.profileId))) {
            const profile = await tx.playerProfile.findUnique({ where: { id: outcome.profileId } });
            if (!profile || profile.status !== "ACTIVE") continue;
            await applyMmrInTx(tx, {
              profile,
              amount: outcome.amount,
              reason: "MATCH_RESULT",
              action: "match.result.correction",
              sourceId: queue.id,
              actorDiscordId: input.actorDiscordId,
              idempotencyKey: `match:${queue.id}:result:${outcome.profileId}:${input.correctionId}`,
              metadata: {
                isWinner: outcome.isWinner,
                winningTeam: input.winningTeam,
                correctionId: input.correctionId,
              },
              extraProfileData: outcome.isWinner
                ? { wins: { increment: 1 } }
                : { losses: { increment: 1 } },
              now: input.now,
            });
          }

          return tx.matchQueue.update({
            where: { id: queue.id },
            data: {
              winningTeam: input.winningTeam,
              mmrRoll: input.roll,
              updatedAt: input.now,
            },
            include: queueInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {string} forumThreadId */
    findQueueByThreadId(forumThreadId) {
      return client.matchQueue.findUnique({
        where: { forumThreadId },
        include: queueInclude,
      });
    },

    /** @param {string} queueId */
    findQueueById(queueId) {
      return client.matchQueue.findUnique({ where: { id: queueId }, include: queueInclude });
    },

    /** Filas/partidas não terminais — para o app web listar quem está em fila e deixar entrar. */
    listOpenQueues() {
      return client.matchQueue.findMany({
        where: { state: { in: [...NON_TERMINAL_STATES] } },
        include: queueInclude,
        orderBy: { queueNumber: "desc" },
      });
    },
  });
}
