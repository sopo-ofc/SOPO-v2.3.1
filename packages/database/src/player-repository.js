import { calculateAppliedMmrChange, PlayerError } from "@sopo/core";

const MMR_REASONS = new Set([
  "MATCH_RESULT",
  "TOURNAMENT_RESULT",
  "PENALTY",
  "ADMIN_ADJUSTMENT",
  "REVERSAL",
]);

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
 * Repositório PostgreSQL. Toda alteração sensível gera histórico e auditoria na mesma transação.
 * @param {import("./generated/prisma/client.ts").PrismaClient} client
 */
export function createPlayerRepository(client) {
  return Object.freeze({
    /**
     * @param {{ discordUserId: string, displayName: string, position: string, initialMmr: number, idempotencyKey: string, now: Date }} input
     */
    async createProfile(input) {
      try {
        return await client.$transaction(
          async (transaction) => {
            const repeated = await transaction.playerProfile.findUnique({
              where: { creationIdempotencyKey: input.idempotencyKey },
            });
            if (repeated) return repeated;

            const existing = await transaction.playerProfile.findUnique({
              where: { discordUserId: input.discordUserId },
            });
            if (existing) {
              throw new PlayerError("PLAYER_ALREADY_EXISTS", "Você já possui um perfil.", 409);
            }

            const profile = await transaction.playerProfile.create({
              data: {
                discordUserId: input.discordUserId,
                displayName: input.displayName,
                discordAvatarUrl: input.discordAvatarUrl ?? null,
                position: /** @type {"GOALKEEPER" | "DEFENDER" | "MIDFIELDER" | "FORWARD"} */ (
                  input.position
                ),
                mmr: input.initialMmr,
                creationIdempotencyKey: input.idempotencyKey,
                createdAt: input.now,
              },
            });

            await Promise.all([
              transaction.mmrLedgerEntry.create({
                data: {
                  profileId: profile.id,
                  requestedAmount: 0,
                  appliedAmount: 0,
                  balanceBefore: input.initialMmr,
                  balanceAfter: input.initialMmr,
                  reason: "PROFILE_CREATED",
                  idempotencyKey: `${input.idempotencyKey}:mmr`,
                  createdAt: input.now,
                },
              }),
              transaction.playerPositionChange.create({
                data: {
                  profileId: profile.id,
                  toPosition: profile.position,
                  reason: "PROFILE_CREATED",
                  actorDiscordId: input.discordUserId,
                  idempotencyKey: `${input.idempotencyKey}:position`,
                  createdAt: input.now,
                },
              }),
              transaction.playerActivityEvent.create({
                data: {
                  profileId: profile.id,
                  type: "PROFILE_CREATED",
                  idempotencyKey: `${input.idempotencyKey}:activity`,
                  createdAt: input.now,
                },
              }),
              transaction.auditLog.create({
                data: {
                  action: "player.profile.created",
                  actorDiscordId: input.discordUserId,
                  entityType: "PlayerProfile",
                  entityId: profile.id,
                  metadata: { position: profile.position, initialMmr: input.initialMmr },
                  createdAt: input.now,
                },
              }),
            ]);

            return profile;
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const repeated = await client.playerProfile.findUnique({
            where: { creationIdempotencyKey: input.idempotencyKey },
          });
          if (repeated) return repeated;
          throw new PlayerError("PLAYER_ALREADY_EXISTS", "Você já possui um perfil.", 409);
        }
        throw error;
      }
    },

    /** @param {{ discordUserId: string, position: string, idempotencyKey: string, now: Date }} input */
    async changePosition(input) {
      try {
        return await client.$transaction(
          async (transaction) => {
            const repeated = await transaction.playerPositionChange.findUnique({
              where: { idempotencyKey: input.idempotencyKey },
            });
            if (repeated) {
              const repeatedProfile = await transaction.playerProfile.findUnique({
                where: { id: repeated.profileId },
              });
              if (repeatedProfile) return repeatedProfile;
            }

            await transaction.$queryRawUnsafe(
              'SELECT "id" FROM "PlayerProfile" WHERE "discordUserId" = $1 FOR UPDATE',
              input.discordUserId,
            );
            const profile = await transaction.playerProfile.findUnique({
              where: { discordUserId: input.discordUserId },
            });
            if (profile?.status !== "ACTIVE") {
              throw new PlayerError("PLAYER_NOT_FOUND", "Perfil de jogador não encontrado.", 404);
            }
            if (profile.activeMatchLockCount > 0) {
              throw new PlayerError(
                "PLAYER_POSITION_LOCKED",
                "A posição não pode ser alterada durante uma partida ativa.",
                409,
              );
            }
            if (profile.position === input.position) return profile;

            const updated = await transaction.playerProfile.update({
              where: { id: profile.id },
              data: {
                position: /** @type {"GOALKEEPER" | "DEFENDER" | "MIDFIELDER" | "FORWARD"} */ (
                  input.position
                ),
                updatedAt: input.now,
              },
            });

            await Promise.all([
              transaction.playerPositionChange.create({
                data: {
                  profileId: profile.id,
                  fromPosition: profile.position,
                  toPosition: updated.position,
                  reason: "SELF_SERVICE",
                  actorDiscordId: input.discordUserId,
                  idempotencyKey: input.idempotencyKey,
                  createdAt: input.now,
                },
              }),
              transaction.playerActivityEvent.create({
                data: {
                  profileId: profile.id,
                  type: "POSITION_CHANGED",
                  idempotencyKey: `${input.idempotencyKey}:activity`,
                  metadata: { from: profile.position, to: updated.position },
                  createdAt: input.now,
                },
              }),
              transaction.auditLog.create({
                data: {
                  action: "player.position.changed",
                  actorDiscordId: input.discordUserId,
                  entityType: "PlayerProfile",
                  entityId: profile.id,
                  metadata: { from: profile.position, to: updated.position },
                  createdAt: input.now,
                },
              }),
            ]);

            return updated;
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const repeated = await client.playerPositionChange.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
          });
          if (repeated) {
            const profile = await client.playerProfile.findUnique({
              where: { id: repeated.profileId },
            });
            if (profile) return profile;
          }
        }
        throw error;
      }
    },

    /** @param {string} discordUserId */
    findActiveByDiscordUserId(discordUserId) {
      return client.playerProfile.findFirst({
        where: { discordUserId, status: "ACTIVE" },
      });
    },

    /** @param {string} steamId */
    findActiveBySteamId(steamId) {
      return client.playerProfile.findFirst({ where: { steamId, status: "ACTIVE" } });
    },

    /**
     * Vincula um SteamID64 ao perfil ativo do jogador. Se o SteamID já pertence a OUTRO jogador,
     * lança um erro `STEAM_ALREADY_LINKED` (a mesma pessoa revincular é permitido = atualização).
     * @param {{ discordUserId: string, steamId: string, personaName?: string | null, avatarUrl?: string | null, profileUrl?: string | null, now: Date }} input
     */
    async linkSteam(input) {
      const owner = await client.playerProfile.findUnique({ where: { steamId: input.steamId } });
      if (owner && owner.discordUserId !== input.discordUserId) {
        const error = new Error("Este Steam já está vinculado a outro jogador.");
        /** @type {any} */ (error).code = "STEAM_ALREADY_LINKED";
        throw error;
      }
      const profile = await client.playerProfile.findFirst({
        where: { discordUserId: input.discordUserId, status: "ACTIVE" },
      });
      if (!profile) return null;
      try {
        return await client.playerProfile.update({
          where: { id: profile.id },
          data: {
            steamId: input.steamId,
            steamPersonaName: input.personaName ?? null,
            steamAvatarUrl: input.avatarUrl ?? null,
            steamProfileUrl: input.profileUrl ?? null,
            steamLinkedAt: input.now,
            updatedAt: input.now,
          },
        });
      } catch (error) {
        // Corrida: outro jogador vinculou o mesmo SteamID entre a checagem de dono acima e este
        // update. O índice único barra o segundo; traduzimos o P2002 para o erro coerente.
        if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
          const conflict = new Error("Este Steam já está vinculado a outro jogador.");
          /** @type {any} */ (conflict).code = "STEAM_ALREADY_LINKED";
          throw conflict;
        }
        throw error;
      }
    },

    /** @param {{ discordUserId: string, now: Date }} input */
    async unlinkSteam(input) {
      const result = await client.playerProfile.updateMany({
        where: { discordUserId: input.discordUserId, status: "ACTIVE" },
        data: {
          steamId: null,
          steamPersonaName: null,
          steamAvatarUrl: null,
          steamProfileUrl: null,
          steamLinkedAt: null,
          steamData: null,
          steamFetchedAt: null,
          updatedAt: input.now,
        },
      });
      return result.count > 0;
    },

    /**
     * Atualiza o cache de dados Steam (jogando agora, conquistas, totais) do perfil ativo.
     * @param {{ discordUserId: string, steamData: unknown, personaName?: string | null, avatarUrl?: string | null, profileUrl?: string | null, now: Date }} input
     */
    async saveSteamData(input) {
      /** @type {Record<string, unknown>} */
      const data = { steamData: input.steamData, steamFetchedAt: input.now, updatedAt: input.now };
      if (input.personaName !== undefined) data.steamPersonaName = input.personaName;
      if (input.avatarUrl !== undefined) data.steamAvatarUrl = input.avatarUrl;
      if (input.profileUrl !== undefined) data.steamProfileUrl = input.profileUrl;
      await client.playerProfile.updateMany({
        where: { discordUserId: input.discordUserId, status: "ACTIVE" },
        data,
      });
    },

    /**
     * Atualiza (ou limpa) o avatar do Discord do perfil ativo (item 3a, v2.2.1). Chamado de forma
     * oportunista quando o bot vê o usuário, para manter a foto do placar atualizada. Idempotente.
     * @param {{ discordUserId: string, discordAvatarUrl: string | null, now: Date }} input
     */
    async setDiscordAvatar(input) {
      await client.playerProfile.updateMany({
        where: { discordUserId: input.discordUserId, status: "ACTIVE" },
        data: { discordAvatarUrl: input.discordAvatarUrl ?? null, updatedAt: input.now },
      });
    },

    listVisiblePlayers() {
      return client.playerProfile.findMany({
        where: { status: "ACTIVE", rankingVisible: true },
      });
    },

    /** @param {{ cutoff: Date, now: Date }} input */
    async refreshInactivity(input) {
      return client.$transaction(async (transaction) => {
        const toHide = await transaction.playerProfile.findMany({
          where: {
            status: "ACTIVE",
            rankingVisible: true,
            OR: [
              { lastCompletedMatchAt: { lte: input.cutoff } },
              { lastCompletedMatchAt: null, createdAt: { lte: input.cutoff } },
            ],
          },
          select: { id: true },
        });
        const toRestore = await transaction.playerProfile.findMany({
          where: {
            status: "ACTIVE",
            rankingVisible: false,
            lastCompletedMatchAt: { gt: input.cutoff },
          },
          select: { id: true, lastCompletedMatchAt: true },
        });

        if (toHide.length > 0) {
          await transaction.playerProfile.updateMany({
            where: { id: { in: toHide.map(({ id }) => id) } },
            data: { rankingVisible: false, inactiveSince: input.now, updatedAt: input.now },
          });
          await transaction.playerActivityEvent.createMany({
            data: toHide.map(({ id }) => ({
              profileId: id,
              type: /** @type {const} */ ("RANKING_HIDDEN"),
              idempotencyKey: `inactivity:hidden:${id}:${input.cutoff.toISOString()}`,
              createdAt: input.now,
            })),
            skipDuplicates: true,
          });
        }

        if (toRestore.length > 0) {
          await transaction.playerProfile.updateMany({
            where: { id: { in: toRestore.map(({ id }) => id) } },
            data: { rankingVisible: true, inactiveSince: null, updatedAt: input.now },
          });
          await transaction.playerActivityEvent.createMany({
            data: toRestore.map(({ id, lastCompletedMatchAt }) => ({
              profileId: id,
              type: /** @type {const} */ ("RANKING_RESTORED"),
              idempotencyKey: `inactivity:restored:${id}:${lastCompletedMatchAt?.toISOString()}`,
              createdAt: input.now,
            })),
            skipDuplicates: true,
          });
        }

        return { hidden: toHide.length, restored: toRestore.length };
      });
    },

    /** @param {{ discordUserId: string, idempotencyKey: string, now: Date }} input */
    async anonymizeByDiscordUserId(input) {
      try {
        return await client.$transaction(
          async (transaction) => {
            const repeated = await transaction.playerActivityEvent.findUnique({
              where: { idempotencyKey: input.idempotencyKey },
            });
            if (repeated) return true;

            await transaction.$queryRawUnsafe(
              'SELECT "id" FROM "PlayerProfile" WHERE "discordUserId" = $1 FOR UPDATE',
              input.discordUserId,
            );
            const profile = await transaction.playerProfile.findUnique({
              where: { discordUserId: input.discordUserId },
            });
            if (profile?.status !== "ACTIVE") return false;

            await transaction.playerProfile.update({
              where: { id: profile.id },
              data: {
                discordUserId: null,
                displayName: null,
                status: "ANONYMIZED",
                rankingVisible: false,
                inactiveSince: input.now,
                anonymizedAt: input.now,
                // Vínculo Steam também é apagado na anonimização (LGPD): sem SteamID nem cache.
                steamId: null,
                steamPersonaName: null,
                steamAvatarUrl: null,
                steamProfileUrl: null,
                steamLinkedAt: null,
                steamData: null,
                steamFetchedAt: null,
                updatedAt: input.now,
              },
            });
            await Promise.all([
              transaction.playerActivityEvent.create({
                data: {
                  profileId: profile.id,
                  type: "PROFILE_ANONYMIZED",
                  idempotencyKey: input.idempotencyKey,
                  createdAt: input.now,
                },
              }),
              transaction.playerPositionChange.updateMany({
                where: { actorDiscordId: input.discordUserId },
                data: { actorDiscordId: null },
              }),
              transaction.mmrLedgerEntry.updateMany({
                where: { actorDiscordId: input.discordUserId },
                data: { actorDiscordId: null },
              }),
              transaction.auditLog.updateMany({
                where: { actorDiscordId: input.discordUserId },
                data: { actorDiscordId: null },
              }),
            ]);
            await transaction.auditLog.create({
              data: {
                action: "player.profile.anonymized",
                entityType: "PlayerProfile",
                entityId: profile.id,
                createdAt: input.now,
              },
            });

            return true;
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const repeated = await client.playerActivityEvent.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
          });
          if (repeated) return true;
        }
        throw error;
      }
    },

    /** @param {{ discordUserId: string, amount: number, reason: string, sourceType?: string, sourceId?: string, actorDiscordId?: string, idempotencyKey: string, now: Date }} input */
    async applyMmrChange(input) {
      if (!MMR_REASONS.has(input.reason)) {
        throw new PlayerError("INVALID_MMR_REASON", "O motivo da alteração de MMR não é válido.");
      }

      try {
        return await client.$transaction(
          async (transaction) => {
            const repeated = await transaction.mmrLedgerEntry.findUnique({
              where: { idempotencyKey: input.idempotencyKey },
            });
            if (repeated) {
              const repeatedProfile = await transaction.playerProfile.findUnique({
                where: { id: repeated.profileId },
              });
              if (repeatedProfile) return repeatedProfile;
            }

            await transaction.$queryRawUnsafe(
              'SELECT "id" FROM "PlayerProfile" WHERE "discordUserId" = $1 FOR UPDATE',
              input.discordUserId,
            );
            const profile = await transaction.playerProfile.findUnique({
              where: { discordUserId: input.discordUserId },
            });
            if (profile?.status !== "ACTIVE") {
              throw new PlayerError("PLAYER_NOT_FOUND", "Perfil de jogador não encontrado.", 404);
            }

            const change = calculateAppliedMmrChange(profile.mmr, input.amount);
            const updated = await transaction.playerProfile.update({
              where: { id: profile.id },
              data: { mmr: change.balanceAfter, updatedAt: input.now },
            });
            await Promise.all([
              transaction.mmrLedgerEntry.create({
                data: {
                  profileId: profile.id,
                  ...change,
                  reason:
                    /** @type {"MATCH_RESULT" | "TOURNAMENT_RESULT" | "PENALTY" | "ADMIN_ADJUSTMENT" | "REVERSAL"} */ (
                      input.reason
                    ),
                  sourceType: input.sourceType ?? null,
                  sourceId: input.sourceId ?? null,
                  actorDiscordId: input.actorDiscordId ?? null,
                  idempotencyKey: input.idempotencyKey,
                  createdAt: input.now,
                },
              }),
              transaction.auditLog.create({
                data: {
                  action: "player.mmr.changed",
                  actorDiscordId: input.actorDiscordId ?? null,
                  entityType: "PlayerProfile",
                  entityId: profile.id,
                  metadata: {
                    requestedAmount: change.requestedAmount,
                    appliedAmount: change.appliedAmount,
                    balanceBefore: change.balanceBefore,
                    balanceAfter: change.balanceAfter,
                    reason: input.reason,
                    sourceType: input.sourceType ?? null,
                    sourceId: input.sourceId ?? null,
                  },
                  createdAt: input.now,
                },
              }),
            ]);

            return updated;
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const repeated = await client.mmrLedgerEntry.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
          });
          if (repeated) {
            const profile = await client.playerProfile.findUnique({
              where: { id: repeated.profileId },
            });
            if (profile) return profile;
          }
        }
        throw error;
      }
    },

    /** @param {string} guildId */
    getRankingPanel(guildId) {
      return client.playerRankingPanel.findUnique({ where: { guildId } });
    },

    /** @param {{ guildId: string, channelId: string, messageId: string, recovered: boolean, now: Date }} input */
    saveRankingPanel(input) {
      return client.playerRankingPanel.upsert({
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
  });
}
