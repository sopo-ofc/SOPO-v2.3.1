import {
  CLUB_BOARD_SIZE,
  CLUB_MIN_MEMBERS,
  CLUB_ORIGIN_LANGUAGE_CAPS,
  ClubError,
  getClubBoardVoteDeadline,
  getClubRegularizationDeadline,
} from "@sopo/core";

const creationRequestInclude = /** @type {const} */ ({
  founderProfile: true,
  invitations: {
    include: { profile: true },
    orderBy: { createdAt: "asc" },
  },
  club: {
    include: {
      memberships: {
        where: { leftAt: null },
        include: { profile: true },
        orderBy: { joinedAt: "asc" },
      },
    },
  },
});

const clubInclude = /** @type {const} */ ({
  memberships: {
    where: { leftAt: null },
    include: { profile: true },
    orderBy: { joinedAt: "asc" },
  },
  creationRequest: {
    include: {
      founderProfile: true,
      invitations: {
        include: { profile: true },
        orderBy: { createdAt: "asc" },
      },
    },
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

/**
 * @param {string | null | undefined} actualDiscordUserId
 * @param {string} actorDiscordUserId
 */
function assertFounder(actualDiscordUserId, actorDiscordUserId) {
  if (actualDiscordUserId !== actorDiscordUserId) {
    throw new ClubError(
      "CLUB_CREATION_FORBIDDEN",
      "Somente o autor pode continuar esta criação.",
      403,
    );
  }
}

/** @param {string} status @param {readonly string[]} allowed */
function assertCreationStatus(status, allowed) {
  if (!allowed.includes(status)) {
    throw new ClubError(
      "INVALID_CLUB_CREATION_STATE",
      "Esta etapa da criação já foi encerrada ou ainda não está disponível.",
      409,
    );
  }
}

/**
 * @param {import("./generated/prisma/client.ts").Prisma.TransactionClient} transaction
 * @param {string} requestId
 */
async function lockCreationRequest(transaction, requestId) {
  await transaction.$queryRawUnsafe(
    'SELECT "id" FROM "ClubCreationRequest" WHERE "id" = $1 FOR UPDATE',
    requestId,
  );
  const request = await transaction.clubCreationRequest.findUnique({
    where: { id: requestId },
    include: creationRequestInclude,
  });
  if (!request) {
    throw new ClubError("CLUB_CREATION_NOT_FOUND", "Solicitação de clube não encontrada.", 404);
  }
  return request;
}

/**
 * @param {import("./generated/prisma/client.ts").Prisma.TransactionClient} transaction
 * @param {string[]} profileIds
 */
async function findEligibilityConflict(transaction, profileIds) {
  const activeProfiles = await transaction.playerProfile.count({
    where: { id: { in: profileIds }, status: "ACTIVE", discordUserId: { not: null } },
  });
  if (activeProfiles !== profileIds.length) return "Um dos jogadores não possui perfil ativo.";

  const membership = await transaction.clubMembership.findFirst({
    where: { profileId: { in: profileIds }, leftAt: null },
    include: { profile: true, club: true },
  });
  if (membership) {
    return `${membership.profile.displayName ?? "Um jogador"} já pertence a outro clube.`;
  }
  return null;
}

const leadershipCaseInclude = /** @type {const} */ ({ approvals: true });

/**
 * @param {import("./generated/prisma/client.ts").Prisma.TransactionClient} transaction
 * @param {string} clubId
 */
async function lockActiveClub(transaction, clubId) {
  await transaction.$queryRawUnsafe('SELECT "id" FROM "Club" WHERE "id" = $1 FOR UPDATE', clubId);
  const club = await transaction.club.findUnique({ where: { id: clubId }, include: clubInclude });
  if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
  if (club.status !== "ACTIVE") {
    throw new ClubError("INVALID_CLUB_STATE", "O clube não está ativo.", 409);
  }
  return club;
}

/** @param {any} club @param {string} discordUserId */
function activeMembershipByDiscordId(club, discordUserId) {
  return club.memberships.find(
    (/** @type {any} */ membership) => membership.profile.discordUserId === discordUserId,
  );
}

/**
 * Liga ou desliga o prazo de regularização por quantidade insuficiente de membros, comparando a
 * contagem de vínculos ativos restantes com o mínimo exigido (RF-DIS-004). Uma nova queda depois
 * de um contador já cancelado (`memberRegularizationDueAt` nulo) sempre abre um prazo novo e
 * completo, como pede o requisito.
 * @param {import("./generated/prisma/client.ts").Prisma.TransactionClient} transaction
 * @param {{ id: string, memberRegularizationDueAt: Date | null }} club
 * @param {number} remainingActiveMembers
 * @param {Date} now
 */
async function recalculateMemberRegularization(transaction, club, remainingActiveMembers, now) {
  if (remainingActiveMembers < CLUB_MIN_MEMBERS) {
    if (!club.memberRegularizationDueAt) {
      await transaction.club.update({
        where: { id: club.id },
        data: {
          memberRegularizationStartedAt: now,
          memberRegularizationDueAt: getClubRegularizationDeadline(now),
          updatedAt: now,
        },
      });
    }
  } else if (club.memberRegularizationDueAt) {
    await transaction.club.update({
      where: { id: club.id },
      data: {
        memberRegularizationStartedAt: null,
        memberRegularizationDueAt: null,
        updatedAt: now,
      },
    });
  }
}

/**
 * Inicia o prazo de regularização da liderança (5 dias) se ainda não houver um em andamento —
 * as substituições/sucessões obrigatórias compartilham o mesmo prazo do clube quando abertas em
 * sequência (RF-DIS-008).
 * @param {import("./generated/prisma/client.ts").Prisma.TransactionClient} transaction
 * @param {{ id: string, leadershipRegularizationDueAt: Date | null }} club
 * @param {Date} expiresAt
 * @param {Date} now
 */
async function ensureLeadershipRegularizationStarted(transaction, club, expiresAt, now) {
  if (!club.leadershipRegularizationDueAt) {
    await transaction.club.update({
      where: { id: club.id },
      data: {
        leadershipRegularizationStartedAt: now,
        leadershipRegularizationDueAt: expiresAt,
        updatedAt: now,
      },
    });
  }
}

/**
 * Limpa o prazo de regularização da liderança quando não houver mais nenhum caso obrigatório
 * pendente para o clube.
 * @param {import("./generated/prisma/client.ts").Prisma.TransactionClient} transaction
 * @param {string} clubId
 * @param {Date} now
 */
async function recalculateLeadershipRegularization(transaction, clubId, now) {
  const stillPending = await transaction.clubLeadershipCase.count({
    where: { clubId, mandatory: true, status: "PENDING" },
  });
  if (stillPending === 0) {
    await transaction.club.update({
      where: { id: clubId },
      data: {
        leadershipRegularizationStartedAt: null,
        leadershipRegularizationDueAt: null,
        updatedAt: now,
      },
    });
  }
}

/**
 * Repositório transacional de clubes. Recursos do Discord só são criados depois que o estado
 * PROVISIONING estiver persistido, permitindo retomada segura após reinicializações.
 * @param {import("./generated/prisma/client.ts").PrismaClient} client
 */
export function createClubRepository(client) {
  return Object.freeze({
    /**
     * @param {{ guildId: string, threadId: string, founderDiscordUserId: string, idempotencyKey: string, draftExpiresAt: Date, now: Date }} input
     */
    async beginCreationDraft(input) {
      try {
        return await client.$transaction(
          async (transaction) => {
            const repeated = await transaction.clubCreationRequest.findUnique({
              where: { idempotencyKey: input.idempotencyKey },
              include: creationRequestInclude,
            });
            if (repeated) return repeated;

            const founder = await transaction.playerProfile.findFirst({
              where: { discordUserId: input.founderDiscordUserId, status: "ACTIVE" },
            });
            if (!founder) {
              throw new ClubError(
                "PLAYER_PROFILE_REQUIRED",
                "Crie seu perfil de jogador antes de criar um clube.",
                409,
              );
            }

            const membership = await transaction.clubMembership.findFirst({
              where: { profileId: founder.id, leftAt: null },
            });
            if (membership) {
              throw new ClubError("PLAYER_ALREADY_IN_CLUB", "Você já pertence a um clube.", 409);
            }

            const activeDraft = await transaction.clubCreationRequest.findUnique({
              where: { activeFounderProfileId: founder.id },
              include: creationRequestInclude,
            });
            if (activeDraft) {
              throw new ClubError(
                "CLUB_CREATION_ALREADY_OPEN",
                "Você já possui uma criação de clube em andamento.",
                409,
              );
            }

            return transaction.clubCreationRequest.create({
              data: {
                guildId: input.guildId,
                threadId: input.threadId,
                founderProfileId: founder.id,
                activeFounderProfileId: founder.id,
                idempotencyKey: input.idempotencyKey,
                draftExpiresAt: input.draftExpiresAt,
                createdAt: input.now,
              },
              include: creationRequestInclude,
            });
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const repeated = await client.clubCreationRequest.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
            include: creationRequestInclude,
          });
          if (repeated) return repeated;
          throw new ClubError(
            "CLUB_CREATION_ALREADY_OPEN",
            "Você já possui uma criação de clube em andamento.",
            409,
          );
        }
        throw error;
      }
    },

    /**
     * @param {{ requestId: string, actorDiscordUserId: string, name: string, normalizedName: string, colorHex: string, now: Date }} input
     */
    async setCreationDetails(input) {
      try {
        return await client.$transaction(
          async (transaction) => {
            const request = await lockCreationRequest(transaction, input.requestId);
            assertFounder(request.founderProfile.discordUserId, input.actorDiscordUserId);
            assertCreationStatus(request.status, ["DRAFT", "SELECTING_MEMBERS"]);
            if (request.draftExpiresAt <= input.now) {
              throw new ClubError("CLUB_CREATION_EXPIRED", "O prazo desta criação terminou.", 409);
            }

            const activeNameKey = `${request.guildId}:${input.normalizedName}`;
            const existingClub = await transaction.club.findUnique({ where: { activeNameKey } });
            if (existingClub) {
              throw new ClubError(
                "CLUB_NAME_UNAVAILABLE",
                "Já existe um clube ativo com esse nome.",
                409,
              );
            }

            return transaction.clubCreationRequest.update({
              where: { id: request.id },
              data: {
                name: input.name,
                normalizedName: input.normalizedName,
                activeNameKey,
                colorHex: input.colorHex,
                status: "SELECTING_MEMBERS",
                updatedAt: input.now,
              },
              include: creationRequestInclude,
            });
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ClubError(
            "CLUB_NAME_UNAVAILABLE",
            "Esse nome já está reservado por outra criação.",
            409,
          );
        }
        throw error;
      }
    },

    /**
     * País do clube (2.0.0): passo entre nome/cor e a seleção de membros. Atualiza só a coluna
     * `country` do rascunho e mantém o status (é o mesmo estágio SELECTING_MEMBERS).
     * @param {{ requestId: string, actorDiscordUserId: string, country: string, now: Date }} input
     */
    async setCreationCountry(input) {
      return client.$transaction(
        async (transaction) => {
          const request = await lockCreationRequest(transaction, input.requestId);
          assertFounder(request.founderProfile.discordUserId, input.actorDiscordUserId);
          assertCreationStatus(request.status, ["DRAFT", "SELECTING_MEMBERS"]);
          if (request.draftExpiresAt <= input.now) {
            throw new ClubError("CLUB_CREATION_EXPIRED", "O prazo desta criação terminou.", 409);
          }
          return transaction.clubCreationRequest.update({
            where: { id: request.id },
            data: { country: input.country, updatedAt: input.now },
            include: creationRequestInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Cancela um rascunho de criação a pedido do próprio fundador (botão "Cancelar criação").
     * Espelha a transição para CANCELLED já usada quando um convidado recusa; só o fundador cancela e
     * só antes de o clube existir de fato (estados de rascunho/seleção/consentimento/pendente).
     * @param {{ requestId: string, actorDiscordUserId: string, now: Date }} input
     */
    async cancelCreationRequest(input) {
      return client.$transaction(
        async (transaction) => {
          const request = await lockCreationRequest(transaction, input.requestId);
          assertFounder(request.founderProfile.discordUserId, input.actorDiscordUserId);
          // Cancelável só ENQUANTO ainda não foi para a Administração. Depois de PENDING_ADMIN existe
          // uma mensagem de aprovação no canal de admin, que só o admin encerra (aprovar/reprovar).
          assertCreationStatus(request.status, [
            "DRAFT",
            "SELECTING_MEMBERS",
            "SELECTING_DIRECTORS",
            "AWAITING_CONSENT",
          ]);
          return transaction.clubCreationRequest.update({
            where: { id: request.id },
            data: {
              status: "CANCELLED",
              // Libera os índices únicos do fundador e do nome (idêntico à recusa de convite), senão o
              // fundador ficaria travado sem conseguir abrir uma nova criação e o nome ficaria preso.
              activeFounderProfileId: null,
              activeNameKey: null,
              updatedAt: input.now,
              cancellationReason: "O fundador cancelou a criação do clube.",
            },
            include: creationRequestInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * @param {{ requestId: string, actorDiscordUserId: string, memberDiscordUserIds: string[], now: Date }} input
     */
    async setCreationMembers(input) {
      return client.$transaction(
        async (transaction) => {
          const request = await lockCreationRequest(transaction, input.requestId);
          assertFounder(request.founderProfile.discordUserId, input.actorDiscordUserId);
          assertCreationStatus(request.status, ["SELECTING_MEMBERS", "SELECTING_DIRECTORS"]);
          if (request.draftExpiresAt <= input.now) {
            throw new ClubError("CLUB_CREATION_EXPIRED", "O prazo desta criação terminou.", 409);
          }

          const profiles = await transaction.playerProfile.findMany({
            where: {
              discordUserId: { in: input.memberDiscordUserIds },
              status: "ACTIVE",
            },
          });
          if (profiles.length !== input.memberDiscordUserIds.length) {
            const eligibleIds = new Set(profiles.map((profile) => profile.discordUserId));
            const ineligibleMentions = input.memberDiscordUserIds
              .filter((discordUserId) => !eligibleIds.has(discordUserId))
              .map((discordUserId) => `<@${discordUserId}>`)
              .join(", ");
            throw new ClubError(
              "CLUB_MEMBER_INELIGIBLE",
              `Sem perfil ativo no SOPO: ${ineligibleMentions}. Crie (ou recrie, se a pessoa saiu do servidor) o perfil pelo canal de ranque antes de convidar novamente.`,
              409,
            );
          }

          const conflict = await findEligibilityConflict(transaction, [
            request.founderProfileId,
            ...profiles.map(({ id }) => id),
          ]);
          if (conflict) throw new ClubError("CLUB_MEMBER_INELIGIBLE", conflict, 409);

          await transaction.clubCreationInvitation.deleteMany({
            where: { requestId: request.id },
          });
          await transaction.clubCreationInvitation.createMany({
            data: input.memberDiscordUserIds.map((discordUserId) => {
              const profile = profiles.find(
                (candidate) => candidate.discordUserId === discordUserId,
              );
              if (!profile) {
                throw new ClubError(
                  "CLUB_MEMBER_INELIGIBLE",
                  "Um dos jogadores selecionados não está disponível.",
                  409,
                );
              }
              return {
                requestId: request.id,
                profileId: profile.id,
                createdAt: input.now,
              };
            }),
          });

          return transaction.clubCreationRequest.update({
            where: { id: request.id },
            data: { status: "SELECTING_DIRECTORS", updatedAt: input.now },
            include: creationRequestInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * @param {{ requestId: string, actorDiscordUserId: string, directorDiscordUserIds: string[], consentExpiresAt: Date, now: Date }} input
     */
    async openCreationConsent(input) {
      return client.$transaction(
        async (transaction) => {
          const request = await lockCreationRequest(transaction, input.requestId);
          assertFounder(request.founderProfile.discordUserId, input.actorDiscordUserId);
          assertCreationStatus(request.status, ["SELECTING_DIRECTORS"]);
          if (request.draftExpiresAt <= input.now) {
            throw new ClubError("CLUB_CREATION_EXPIRED", "O prazo desta criação terminou.", 409);
          }

          const invitees = request.invitations.map(({ profile }) => profile.discordUserId);
          if (
            request.invitations.length !== 4 ||
            input.directorDiscordUserIds.some((discordUserId) => !invitees.includes(discordUserId))
          ) {
            throw new ClubError(
              "INVALID_CLUB_DIRECTORS",
              "Os diretores precisam estar entre os quatro convidados.",
              409,
            );
          }

          const conflict = await findEligibilityConflict(transaction, [
            request.founderProfileId,
            ...request.invitations.map(({ profileId }) => profileId),
          ]);
          if (conflict) throw new ClubError("CLUB_MEMBER_INELIGIBLE", conflict, 409);

          await transaction.clubCreationInvitation.updateMany({
            where: { requestId: request.id },
            data: { isDirector: false, status: "PENDING", respondedAt: null },
          });
          await transaction.clubCreationInvitation.updateMany({
            where: {
              requestId: request.id,
              profile: { discordUserId: { in: input.directorDiscordUserIds } },
            },
            data: { isDirector: true },
          });

          return transaction.clubCreationRequest.update({
            where: { id: request.id },
            data: {
              status: "AWAITING_CONSENT",
              consentExpiresAt: input.consentExpiresAt,
              updatedAt: input.now,
            },
            include: creationRequestInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * @param {{ requestId: string, discordUserId: string, accepted: boolean, now: Date }} input
     */
    async respondCreationConsent(input) {
      return client.$transaction(
        async (transaction) => {
          const request = await lockCreationRequest(transaction, input.requestId);
          const invitation = request.invitations.find(
            ({ profile }) => profile.discordUserId === input.discordUserId,
          );
          if (!invitation) {
            throw new ClubError(
              "CLUB_INVITATION_FORBIDDEN",
              "Este convite pertence a outro jogador.",
              403,
            );
          }
          if (request.status === "PENDING_ADMIN" && invitation.status === "ACCEPTED") {
            return request;
          }
          assertCreationStatus(request.status, ["AWAITING_CONSENT"]);

          if (!request.consentExpiresAt || request.consentExpiresAt <= input.now) {
            return transaction.clubCreationRequest.update({
              where: { id: request.id },
              data: {
                status: "EXPIRED",
                activeFounderProfileId: null,
                activeNameKey: null,
                cancellationReason: "Prazo de consentimento encerrado.",
                updatedAt: input.now,
              },
              include: creationRequestInclude,
            });
          }

          if (invitation.status !== "PENDING") return request;

          await transaction.clubCreationInvitation.update({
            where: { id: invitation.id },
            data: {
              status: input.accepted ? "ACCEPTED" : "DECLINED",
              respondedAt: input.now,
              updatedAt: input.now,
            },
          });

          if (!input.accepted) {
            return transaction.clubCreationRequest.update({
              where: { id: request.id },
              data: {
                status: "CANCELLED",
                activeFounderProfileId: null,
                activeNameKey: null,
                cancellationReason: `${invitation.profile.displayName ?? "Um jogador"} recusou o convite.`,
                updatedAt: input.now,
              },
              include: creationRequestInclude,
            });
          }

          const conflict = await findEligibilityConflict(transaction, [
            request.founderProfileId,
            ...request.invitations.map(({ profileId }) => profileId),
          ]);
          if (conflict) {
            return transaction.clubCreationRequest.update({
              where: { id: request.id },
              data: {
                status: "CANCELLED",
                activeFounderProfileId: null,
                activeNameKey: null,
                cancellationReason: conflict,
                updatedAt: input.now,
              },
              include: creationRequestInclude,
            });
          }

          const acceptedCount = request.invitations.filter(
            ({ status, id }) => status === "ACCEPTED" || id === invitation.id,
          ).length;
          if (acceptedCount === 4) {
            return transaction.clubCreationRequest.update({
              where: { id: request.id },
              data: { status: "PENDING_ADMIN", updatedAt: input.now },
              include: creationRequestInclude,
            });
          }

          return transaction.clubCreationRequest.findUniqueOrThrow({
            where: { id: request.id },
            include: creationRequestInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {{ requestId: string, adminDiscordUserId: string, reason: string, now: Date }} input */
    async rejectCreationRequest(input) {
      return client.$transaction(
        async (transaction) => {
          const request = await lockCreationRequest(transaction, input.requestId);
          assertCreationStatus(request.status, ["PENDING_ADMIN"]);
          await transaction.auditLog.create({
            data: {
              action: "club.creation.rejected",
              actorDiscordId: input.adminDiscordUserId,
              entityType: "ClubCreationRequest",
              entityId: request.id,
              metadata: { reason: input.reason, name: request.name },
              createdAt: input.now,
            },
          });
          return transaction.clubCreationRequest.update({
            where: { id: request.id },
            data: {
              status: "REJECTED",
              activeFounderProfileId: null,
              activeNameKey: null,
              adminDiscordUserId: input.adminDiscordUserId,
              decisionReason: input.reason,
              decidedAt: input.now,
              updatedAt: input.now,
            },
            include: creationRequestInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * @param {{ requestId: string, adminDiscordUserId: string, originLanguage: "ENGLISH" | "PORTUGUESE_SPANISH", now: Date }} input
     */
    async approveCreationRequest(input) {
      try {
        return await client.$transaction(
          async (transaction) => {
            const request = await lockCreationRequest(transaction, input.requestId);
            assertCreationStatus(request.status, ["PENDING_ADMIN"]);
            if (
              !request.name ||
              !request.normalizedName ||
              !request.colorHex ||
              request.invitations.length !== 4 ||
              request.invitations.some(({ status }) => status !== "ACCEPTED")
            ) {
              throw new ClubError(
                "CLUB_CREATION_INCOMPLETE",
                "A solicitação ainda não possui todos os dados e aceites.",
                409,
              );
            }

            const profileIds = [
              request.founderProfileId,
              ...request.invitations.map(({ profileId }) => profileId),
            ];
            const conflict = await findEligibilityConflict(transaction, profileIds);
            if (conflict) {
              throw new ClubError("CLUB_MEMBER_INELIGIBLE", conflict, 409);
            }

            const activeNameKey = `${request.guildId}:${request.normalizedName}`;
            const existingClub = await transaction.club.findUnique({ where: { activeNameKey } });
            if (existingClub) {
              throw new ClubError(
                "CLUB_NAME_UNAVAILABLE",
                "Já existe um clube ativo com esse nome.",
                409,
              );
            }

            const originLanguageCount = await transaction.club.count({
              where: {
                guildId: request.guildId,
                status: { in: ["PROVISIONING", "ACTIVE"] },
                originLanguage: input.originLanguage,
              },
            });
            if (originLanguageCount >= CLUB_ORIGIN_LANGUAGE_CAPS[input.originLanguage]) {
              throw new ClubError(
                "CLUB_ORIGIN_LANGUAGE_CAP_REACHED",
                "O limite de clubes para essa origem de idioma já foi atingido.",
                409,
              );
            }

            const leagueDCount = await transaction.club.count({
              where: {
                guildId: request.guildId,
                status: { in: ["PROVISIONING", "ACTIVE"] },
                league: "LEAGUE_D",
              },
            });
            const club = await transaction.club.create({
              data: {
                guildId: request.guildId,
                name: request.name,
                normalizedName: request.normalizedName,
                activeNameKey,
                colorHex: request.colorHex,
                country: request.country,
                status: "PROVISIONING",
                league: leagueDCount < 8 ? "LEAGUE_D" : "WAITING_LEAGUE_D",
                originLanguage: input.originLanguage,
                approvedAt: input.now,
                createdAt: input.now,
                memberships: {
                  create: [
                    {
                      profileId: request.founderProfileId,
                      isFounder: true,
                      isDirector: true,
                      joinedAt: input.now,
                      createdAt: input.now,
                    },
                    ...request.invitations.map((invitation) => ({
                      profileId: invitation.profileId,
                      isDirector: invitation.isDirector,
                      joinedAt: input.now,
                      createdAt: input.now,
                    })),
                  ],
                },
              },
            });

            await Promise.all([
              transaction.clubCreationRequest.update({
                where: { id: request.id },
                data: {
                  status: "PROVISIONING",
                  activeFounderProfileId: null,
                  activeNameKey: null,
                  adminDiscordUserId: input.adminDiscordUserId,
                  decidedAt: input.now,
                  clubId: club.id,
                  updatedAt: input.now,
                },
              }),
              transaction.auditLog.create({
                data: {
                  action: "club.creation.approved",
                  actorDiscordId: input.adminDiscordUserId,
                  entityType: "Club",
                  entityId: club.id,
                  metadata: { requestId: request.id, name: request.name, league: club.league },
                  createdAt: input.now,
                },
              }),
              transaction.outboxEvent.create({
                data: {
                  type: "club.provisioning.requested",
                  payload: { clubId: club.id, requestId: request.id },
                  createdAt: input.now,
                  updatedAt: input.now,
                },
              }),
            ]);

            return transaction.clubCreationRequest.findUniqueOrThrow({
              where: { id: request.id },
              include: creationRequestInclude,
            });
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ClubError(
            "CLUB_CREATION_CONFLICT",
            "O nome ou um dos jogadores deixou de estar disponível.",
            409,
          );
        }
        throw error;
      }
    },

    /** @param {string} requestId */
    getCreationRequest(requestId) {
      return client.clubCreationRequest.findUnique({
        where: { id: requestId },
        include: creationRequestInclude,
      });
    },

    /** @param {string} threadId */
    findCreationRequestByThreadId(threadId) {
      return client.clubCreationRequest.findUnique({
        where: { threadId },
        include: creationRequestInclude,
      });
    },

    /** @param {{ now: Date }} input */
    async expireCreationRequests(input) {
      const candidates = await client.clubCreationRequest.findMany({
        where: {
          // Item (2.2.1): só o RASCUNHO expira por tempo (o criador preenchendo os dados). O
          // AWAITING_CONSENT NÃO expira mais — o tópico fica aberto até alguém recusar o convite ou o
          // criador cancelar (ou todos aceitarem).
          status: { in: ["DRAFT", "SELECTING_MEMBERS", "SELECTING_DIRECTORS"] },
          draftExpiresAt: { lte: input.now },
        },
        select: { id: true },
      });
      const expired = [];
      for (const candidate of candidates) {
        const result = await client.$transaction(async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "ClubCreationRequest" WHERE "id" = $1 FOR UPDATE',
            candidate.id,
          );
          const changed = await transaction.clubCreationRequest.updateMany({
            where: {
              id: candidate.id,
              status: { in: ["DRAFT", "SELECTING_MEMBERS", "SELECTING_DIRECTORS"] },
              draftExpiresAt: { lte: input.now },
            },
            data: {
              status: "EXPIRED",
              activeFounderProfileId: null,
              activeNameKey: null,
              cancellationReason: "Prazo da criação encerrado.",
              updatedAt: input.now,
            },
          });
          if (changed.count === 0) return null;
          return transaction.clubCreationRequest.findUnique({
            where: { id: candidate.id },
            include: creationRequestInclude,
          });
        });
        if (result) expired.push(result);
      }
      return expired;
    },

    listAwaitingConsentRequests() {
      return client.clubCreationRequest.findMany({
        where: { status: "AWAITING_CONSENT" },
        include: creationRequestInclude,
        orderBy: { createdAt: "asc" },
      });
    },

    /** @param {{ invitationId: string, channelId: string, messageId: string, now: Date }} input */
    saveInvitationDelivery(input) {
      return client.clubCreationInvitation.update({
        where: { id: input.invitationId },
        data: {
          deliveryChannelId: input.channelId,
          deliveryMessageId: input.messageId,
          deliveredAt: input.now,
          updatedAt: input.now,
        },
        include: { profile: true, request: true },
      });
    },

    listPendingAdminRequests() {
      return client.clubCreationRequest.findMany({
        where: { status: "PENDING_ADMIN" },
        include: creationRequestInclude,
        orderBy: { createdAt: "asc" },
      });
    },

    /** @param {{ requestId: string, adminMessageId: string, now: Date }} input */
    saveAdminMessage(input) {
      return client.clubCreationRequest.update({
        where: { id: input.requestId },
        data: { adminMessageId: input.adminMessageId, updatedAt: input.now },
        include: creationRequestInclude,
      });
    },

    listProvisioningClubs() {
      return client.club.findMany({
        where: { status: "PROVISIONING" },
        include: clubInclude,
        orderBy: { approvedAt: "asc" },
      });
    },

    /** @param {{ clubId: string, resource: string, discordId: string, now: Date }} input */
    saveProvisioningResource(input) {
      return client.club.update({
        where: { id: input.clubId },
        data: /** @type {Record<string, string | Date>} */ ({
          [input.resource]: input.discordId,
          updatedAt: input.now,
        }),
        include: clubInclude,
      });
    },

    /** @param {{ clubId: string, now: Date }} input */
    async completeProvisioning(input) {
      return client.$transaction(async (transaction) => {
        await transaction.$queryRawUnsafe(
          'SELECT "id" FROM "Club" WHERE "id" = $1 FOR UPDATE',
          input.clubId,
        );
        const club = await transaction.club.findUnique({
          where: { id: input.clubId },
          include: clubInclude,
        });
        if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
        if (club.status === "ACTIVE") return club;
        if (club.status !== "PROVISIONING") {
          throw new ClubError(
            "INVALID_CLUB_STATE",
            "O clube não está aguardando provisionamento.",
            409,
          );
        }
        if (
          !club.discordRoleId ||
          !club.discordCategoryId ||
          !club.discordTextChannelId ||
          !club.discordVoiceChannelId
        ) {
          throw new ClubError(
            "CLUB_PROVISIONING_INCOMPLETE",
            "Ainda faltam recursos do Discord para ativar o clube.",
            409,
          );
        }

        await Promise.all([
          transaction.club.update({
            where: { id: club.id },
            data: {
              status: "ACTIVE",
              provisioningLastError: null,
              updatedAt: input.now,
            },
          }),
          transaction.clubCreationRequest.updateMany({
            where: { clubId: club.id, status: "PROVISIONING" },
            data: { status: "COMPLETED", updatedAt: input.now },
          }),
          transaction.auditLog.create({
            data: {
              action: "club.provisioning.completed",
              entityType: "Club",
              entityId: club.id,
              metadata: {
                roleId: club.discordRoleId,
                categoryId: club.discordCategoryId,
                textChannelId: club.discordTextChannelId,
                voiceChannelId: club.discordVoiceChannelId,
              },
              createdAt: input.now,
            },
          }),
        ]);

        return transaction.club.findUniqueOrThrow({
          where: { id: club.id },
          include: clubInclude,
        });
      });
    },

    /** @param {{ clubId: string, errorMessage: string, now: Date }} input */
    recordProvisioningFailure(input) {
      return client.club.update({
        where: { id: input.clubId },
        data: {
          provisioningAttempts: { increment: 1 },
          provisioningLastError: input.errorMessage,
          updatedAt: input.now,
        },
        include: clubInclude,
      });
    },

    listActiveClubs() {
      return client.club.findMany({
        where: { status: "ACTIVE" },
        include: clubInclude,
        orderBy: [{ league: "asc" }, { clubPoints: "desc" }, { approvedAt: "asc" }],
      });
    },

    /** @param {string} clubId */
    findActiveClubById(clubId) {
      return client.club.findFirst({
        where: { id: clubId, status: "ACTIVE" },
        include: clubInclude,
      });
    },

    /** @param {string} discordTextChannelId */
    findActiveClubByTextChannelId(discordTextChannelId) {
      return client.club.findFirst({
        where: { discordTextChannelId, status: "ACTIVE" },
        include: clubInclude,
      });
    },

    /**
     * Usado para apontar o canal certo quando um comando de clube é usado fora do canal do
     * próprio clube: encontra o clube ativo de quem chamou o comando pelo vínculo de associação,
     * não pelo canal — o inverso de {@link findActiveClubByTextChannelId}.
     * @param {string} discordUserId
     */
    findActiveClubByMemberDiscordUserId(discordUserId) {
      return client.club.findFirst({
        where: {
          status: "ACTIVE",
          memberships: { some: { leftAt: null, profile: { discordUserId } } },
        },
        include: clubInclude,
      });
    },

    /**
     * Define (ou limpa) o escudo do clube por URL (item 3c, v2.2.1). Só o fundador do clube ATIVO de
     * quem chamou pode fazer isso. `crestUrl` já vem validado pelo domínio (ou null para remover).
     * @param {{ actorDiscordUserId: string, crestUrl: string | null, now: Date }} input
     */
    /** Ajuste manual de pontos de clube pelo admin (item 17, 2.2.1): soma/subtrai pontos (piso 0) e
     * registra auditoria. @param {{ clubId: string, amount: number, actorDiscordId?: string, now: Date }} input */
    async adjustClubPoints(input) {
      return client.$transaction(async (tx) => {
        const club = await tx.club.findUnique({ where: { id: input.clubId } });
        if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
        const before = club.clubPoints ?? 0;
        const after = Math.max(0, before + input.amount);
        const updated = await tx.club.update({ where: { id: club.id }, data: { clubPoints: after } });
        await tx.auditLog.create({
          data: {
            action: "admin.clubPoints",
            actorDiscordId: input.actorDiscordId ?? null,
            entityType: "Club",
            entityId: club.id,
            metadata: { before, after, amount: input.amount },
            createdAt: input.now,
          },
        });
        return updated;
      });
    },

    async setCrestForFounder(input) {
      const club = await client.club.findFirst({
        where: {
          status: "ACTIVE",
          memberships: {
            some: { leftAt: null, isFounder: true, profile: { discordUserId: input.actorDiscordUserId } },
          },
        },
        include: clubInclude,
      });
      if (!club) {
        throw new ClubError(
          "NOT_CLUB_FOUNDER",
          "Somente o fundador de um clube ativo pode definir o escudo.",
          403,
        );
      }
      return client.club.update({
        where: { id: club.id },
        data: { crestUrl: input.crestUrl, updatedAt: input.now },
        include: clubInclude,
      });
    },

    /**
     * Move o clube de ACTIVE para DISSOLVING. Nenhum recurso do Discord é removido aqui; a
     * remoção incremental acontece depois, fora da transação, seguindo o mesmo padrão de
     * retomada usado no provisionamento.
     * @param {{ clubId: string, actorDiscordUserId: string, now: Date }} input
     */
    async beginDissolution(input) {
      return client.$transaction(
        async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "Club" WHERE "id" = $1 FOR UPDATE',
            input.clubId,
          );
          const club = await transaction.club.findUnique({
            where: { id: input.clubId },
            include: clubInclude,
          });
          if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);

          // A verificação do fundador roda antes de qualquer retorno adiantado por estado, para
          // que o atalho de idempotência abaixo (clube já em DISSOLVING) nunca deixe passar um
          // autor sem autorização.
          const founderMembership = club.memberships.find((membership) => membership.isFounder);
          if (
            !founderMembership ||
            founderMembership.profile.discordUserId !== input.actorDiscordUserId
          ) {
            throw new ClubError(
              "CLUB_DISSOLUTION_FORBIDDEN",
              "Somente o fundador pode dissolver o clube.",
              403,
            );
          }

          if (club.status === "DISSOLVING") return club;
          if (club.status !== "ACTIVE") {
            throw new ClubError("INVALID_CLUB_STATE", "O clube não está ativo.", 409);
          }

          await transaction.club.update({
            where: { id: club.id },
            data: { status: "DISSOLVING", updatedAt: input.now },
          });
          await transaction.auditLog.create({
            data: {
              action: "club.dissolution.requested",
              actorDiscordId: input.actorDiscordUserId,
              entityType: "Club",
              entityId: club.id,
              metadata: { name: club.name },
              createdAt: input.now,
            },
          });

          return transaction.club.findUniqueOrThrow({
            where: { id: club.id },
            include: clubInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    listDissolvingClubs() {
      return client.club.findMany({
        where: { status: "DISSOLVING" },
        include: clubInclude,
        orderBy: { updatedAt: "asc" },
      });
    },

    /**
     * Encerra os vínculos ativos e apaga a identidade do clube. Só deve ser chamada depois que
     * todos os recursos do Discord já tiverem sido removidos, para respeitar `Club_identity_check`.
     * @param {{ clubId: string, now: Date }} input
     */
    async completeDissolution(input) {
      return client.$transaction(async (transaction) => {
        await transaction.$queryRawUnsafe(
          'SELECT "id" FROM "Club" WHERE "id" = $1 FOR UPDATE',
          input.clubId,
        );
        const club = await transaction.club.findUnique({
          where: { id: input.clubId },
          include: clubInclude,
        });
        if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
        if (club.status === "DISSOLVED") return club;
        if (club.status !== "DISSOLVING") {
          throw new ClubError("INVALID_CLUB_STATE", "O clube não está em dissolução.", 409);
        }

        await Promise.all([
          transaction.clubMembership.updateMany({
            where: { clubId: club.id, leftAt: null },
            data: {
              leftAt: input.now,
              departureReason: "Clube dissolvido.",
              updatedAt: input.now,
            },
          }),
          transaction.club.update({
            where: { id: club.id },
            data: {
              status: "DISSOLVED",
              name: null,
              normalizedName: null,
              activeNameKey: null,
              colorHex: null,
              discordRoleId: null,
              discordCategoryId: null,
              discordTextChannelId: null,
              discordVoiceChannelId: null,
              dissolvedAt: input.now,
              updatedAt: input.now,
            },
          }),
          transaction.auditLog.create({
            data: {
              action: "club.dissolution.completed",
              entityType: "Club",
              entityId: club.id,
              metadata: { anonymousId: club.anonymousId, memberCount: club.memberships.length },
              createdAt: input.now,
            },
          }),
        ]);

        return transaction.club.findUniqueOrThrow({
          where: { id: club.id },
          include: clubInclude,
        });
      });
    },

    /**
     * Saída voluntária de um jogador comum (RF-DIS-005). Fundador e diretores (que não sejam o
     * fundador) precisam concluir a sucessão ou a substituição da Diretoria antes de poder sair.
     * @param {{ clubId: string, actorDiscordUserId: string, now: Date }} input
     */
    async leaveClub(input) {
      return client.$transaction(
        async (transaction) => {
          const club = await lockActiveClub(transaction, input.clubId);
          const membership = activeMembershipByDiscordId(club, input.actorDiscordUserId);
          if (!membership) {
            throw new ClubError("CLUB_MEMBERSHIP_NOT_FOUND", "Você não pertence a este clube.", 404);
          }
          if (membership.isFounder) {
            throw new ClubError(
              "CLUB_LEAVE_FOUNDER_FORBIDDEN",
              "O fundador não pode sair pelo botão. Dissolva o clube com `/clube dissolver` ou saia do servidor para iniciar a sucessão.",
              409,
            );
          }
          if (membership.isDirector) {
            throw new ClubError(
              "CLUB_LEAVE_DIRECTOR_FORBIDDEN",
              "Peça ao fundador para substituir você na Diretoria antes de sair do clube.",
              409,
            );
          }

          await transaction.clubMembership.update({
            where: { id: membership.id },
            data: { leftAt: input.now, departureReason: "Saída voluntária.", updatedAt: input.now },
          });
          await recalculateMemberRegularization(
            transaction,
            club,
            club.memberships.length - 1,
            input.now,
          );
          await transaction.auditLog.create({
            data: {
              action: "club.membership.left",
              actorDiscordId: input.actorDiscordUserId,
              entityType: "Club",
              entityId: club.id,
              metadata: { profileId: membership.profileId },
              createdAt: input.now,
            },
          });

          return transaction.club.findUniqueOrThrow({ where: { id: club.id }, include: clubInclude });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Abre uma votação da Diretoria para remover um jogador comum (RF-DIS-006).
     * @param {{ clubId: string, proposerDiscordUserId: string, targetDiscordUserId: string, reason: string, now: Date }} input
     */
    async proposeBoardRemoval(input) {
      return client.$transaction(
        async (transaction) => {
          const club = await lockActiveClub(transaction, input.clubId);
          if (club.leadershipRegularizationDueAt) {
            // RF-DIS-008: enquanto a liderança está irregular (sucessão de fundador ou
            // substituição de diretor pendente), a maioria das operações do clube fica bloqueada
            // — a prioridade é resolver a liderança primeiro.
            throw new ClubError(
              "CLUB_LEADERSHIP_IRREGULAR",
              "A liderança do clube está irregular. Resolva a sucessão ou substituição pendente antes de propor remoções.",
              409,
            );
          }
          const proposer = activeMembershipByDiscordId(club, input.proposerDiscordUserId);
          if (!proposer?.isDirector) {
            throw new ClubError(
              "CLUB_BOARD_ACTION_FORBIDDEN",
              "Somente a Diretoria pode propor a remoção de um integrante.",
              403,
            );
          }
          const target = activeMembershipByDiscordId(club, input.targetDiscordUserId);
          if (!target) {
            throw new ClubError(
              "CLUB_MEMBERSHIP_NOT_FOUND",
              "Esse jogador não pertence ao clube.",
              404,
            );
          }
          if (target.isFounder || target.isDirector) {
            throw new ClubError(
              "CLUB_BOARD_TARGET_INVALID",
              "Fundador e diretores não podem ser removidos por votação.",
              409,
            );
          }
          const openCase = await transaction.clubBoardRemovalCase.findFirst({
            where: { clubId: club.id, targetMembershipId: target.id, status: "PENDING" },
          });
          if (openCase) {
            throw new ClubError(
              "CLUB_BOARD_VOTE_ALREADY_OPEN",
              "Já existe uma votação em aberto para este jogador.",
              409,
            );
          }

          return transaction.clubBoardRemovalCase.create({
            data: {
              clubId: club.id,
              targetMembershipId: target.id,
              proposedByDiscordUserId: input.proposerDiscordUserId,
              reason: input.reason,
              expiresAt: getClubBoardVoteDeadline(input.now),
              createdAt: input.now,
            },
            include: { target: { include: { profile: true } } },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Registra o voto de um diretor (RF-DIS-006). Executa a remoção assim que dois votos iguais
     * forem alcançados; senão mantém a votação aberta até o prazo de 12 horas.
     * @param {{ caseId: string, voterDiscordUserId: string, decision: "REMOVE" | "KEEP", now: Date }} input
     */
    async castBoardRemovalVote(input) {
      return client.$transaction(
        async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "ClubBoardRemovalCase" WHERE "id" = $1 FOR UPDATE',
            input.caseId,
          );
          const removalCase = await transaction.clubBoardRemovalCase.findUnique({
            where: { id: input.caseId },
            include: { votes: true, target: { include: { profile: true } } },
          });
          if (!removalCase) {
            throw new ClubError("CLUB_BOARD_VOTE_NOT_FOUND", "Votação não encontrada.", 404);
          }
          if (removalCase.status !== "PENDING") {
            throw new ClubError("CLUB_BOARD_VOTE_CLOSED", "Esta votação já foi encerrada.", 409);
          }
          if (removalCase.expiresAt <= input.now) {
            await transaction.clubBoardRemovalCase.update({
              where: { id: removalCase.id },
              data: { status: "EXPIRED", decidedAt: input.now, updatedAt: input.now },
            });
            throw new ClubError("CLUB_BOARD_VOTE_CLOSED", "O prazo desta votação terminou.", 409);
          }

          const club = await transaction.club.findUnique({
            where: { id: removalCase.clubId },
            include: clubInclude,
          });
          if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
          if (club.status !== "ACTIVE") {
            // O clube pode ter entrado em DISSOLVING (dissolução manual ou automática) depois que
            // a votação foi aberta. Sem esta checagem, um voto ainda poderia executar a remoção
            // (ou encerrar a votação) em um clube que já está sendo desfeito.
            throw new ClubError(
              "INVALID_CLUB_STATE",
              "O clube não está mais ativo ou já está em outro processo.",
              409,
            );
          }
          const voter = activeMembershipByDiscordId(club, input.voterDiscordUserId);
          if (!voter?.isDirector) {
            throw new ClubError("CLUB_BOARD_ACTION_FORBIDDEN", "Somente a Diretoria pode votar.", 403);
          }
          if (removalCase.votes.some((vote) => vote.voterDiscordUserId === input.voterDiscordUserId)) {
            throw new ClubError("CLUB_BOARD_VOTE_ALREADY_CAST", "Você já votou nesta proposta.", 409);
          }

          await transaction.clubBoardRemovalVote.create({
            data: {
              caseId: removalCase.id,
              voterDiscordUserId: input.voterDiscordUserId,
              decision: input.decision,
              createdAt: input.now,
            },
          });

          const votes = [...removalCase.votes, { decision: input.decision }];
          const removeVotes = votes.filter((vote) => vote.decision === "REMOVE").length;
          const keepVotes = votes.filter((vote) => vote.decision === "KEEP").length;

          if (removeVotes >= 2) {
            await transaction.clubMembership.update({
              where: { id: removalCase.targetMembershipId },
              data: {
                leftAt: input.now,
                departureReason: `Removido pela Diretoria: ${removalCase.reason}`,
                updatedAt: input.now,
              },
            });
            await recalculateMemberRegularization(
              transaction,
              club,
              club.memberships.length - 1,
              input.now,
            );
            await transaction.clubBoardRemovalCase.update({
              where: { id: removalCase.id },
              data: { status: "APPROVED", decidedAt: input.now, updatedAt: input.now },
            });
            await transaction.auditLog.create({
              data: {
                action: "club.board.removal.approved",
                entityType: "Club",
                entityId: club.id,
                metadata: {
                  caseId: removalCase.id,
                  proposedBy: removalCase.proposedByDiscordUserId,
                  reason: removalCase.reason,
                  profileId: removalCase.target.profileId,
                },
                createdAt: input.now,
              },
            });
          } else if (keepVotes >= 2) {
            await transaction.clubBoardRemovalCase.update({
              where: { id: removalCase.id },
              data: { status: "CANCELLED", decidedAt: input.now, updatedAt: input.now },
            });
            await transaction.auditLog.create({
              data: {
                action: "club.board.removal.cancelled",
                entityType: "Club",
                entityId: club.id,
                metadata: { caseId: removalCase.id },
                createdAt: input.now,
              },
            });
          }

          return transaction.clubBoardRemovalCase.findUniqueOrThrow({
            where: { id: removalCase.id },
            include: { votes: true, target: { include: { profile: true } } },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {{ now: Date }} input */
    async expireBoardRemovalCases(input) {
      const expired = await client.clubBoardRemovalCase.findMany({
        where: { status: "PENDING", expiresAt: { lte: input.now } },
        select: { id: true },
      });
      const results = [];
      for (const { id } of expired) {
        const result = await client.$transaction(async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "ClubBoardRemovalCase" WHERE "id" = $1 FOR UPDATE',
            id,
          );
          const changed = await transaction.clubBoardRemovalCase.updateMany({
            where: { id, status: "PENDING", expiresAt: { lte: input.now } },
            data: { status: "EXPIRED", decidedAt: input.now, updatedAt: input.now },
          });
          if (changed.count === 0) return null;
          return transaction.clubBoardRemovalCase.findUnique({
            where: { id },
            include: { target: { include: { profile: true } } },
          });
        });
        if (result) results.push(result);
      }
      return results;
    },

    /**
     * Fundador escolhe um substituto para um diretor (RF-DIS-007). Sem prazo — usado também,
     * marcado como obrigatório e com prazo de 5 dias, pela reposição forçada após a saída de um
     * diretor do servidor (RF-DIS-008).
     * @param {{ clubId: string, founderDiscordUserId: string, currentDirectorDiscordUserId: string, nomineeDiscordUserId: string, now: Date }} input
     */
    async proposeDirectorSubstitution(input) {
      return client.$transaction(
        async (transaction) => {
          const club = await lockActiveClub(transaction, input.clubId);
          const founder = club.memberships.find((membership) => membership.isFounder);
          if (!founder || founder.profile.discordUserId !== input.founderDiscordUserId) {
            throw new ClubError(
              "CLUB_BOARD_ACTION_FORBIDDEN",
              "Somente o fundador pode substituir um diretor.",
              403,
            );
          }
          const currentDirector = activeMembershipByDiscordId(
            club,
            input.currentDirectorDiscordUserId,
          );
          if (!currentDirector?.isDirector || currentDirector.isFounder) {
            throw new ClubError(
              "CLUB_BOARD_TARGET_INVALID",
              "Selecione um diretor ativo que não seja o fundador.",
              409,
            );
          }
          const nominee = activeMembershipByDiscordId(club, input.nomineeDiscordUserId);
          if (!nominee || nominee.isDirector) {
            throw new ClubError(
              "CLUB_BOARD_TARGET_INVALID",
              "Selecione um membro ativo que ainda não seja diretor.",
              409,
            );
          }
          const openCase = await transaction.clubLeadershipCase.findFirst({
            where: {
              clubId: club.id,
              type: "DIRECTOR_SUBSTITUTION",
              outgoingProfileId: currentDirector.profileId,
              status: "PENDING",
            },
          });
          if (openCase) {
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_ALREADY_OPEN",
              "Já existe uma substituição em aberto para este diretor.",
              409,
            );
          }

          return transaction.clubLeadershipCase.create({
            data: {
              clubId: club.id,
              type: "DIRECTOR_SUBSTITUTION",
              outgoingProfileId: currentDirector.profileId,
              nomineeProfileId: nominee.profileId,
              initiatedByDiscordUserId: input.founderDiscordUserId,
              mandatory: false,
              createdAt: input.now,
            },
            include: leadershipCaseInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {string} caseId */
    getLeadershipCase(caseId) {
      return client.clubLeadershipCase.findUnique({
        where: { id: caseId },
        include: leadershipCaseInclude,
      });
    },

    /** @param {string} caseId */
    getBoardRemovalCase(caseId) {
      return client.clubBoardRemovalCase.findUnique({
        where: { id: caseId },
        include: { votes: true, target: { include: { profile: true } } },
      });
    },

    /**
     * @param {string} clubId
     * @param {"DIRECTOR_SUBSTITUTION" | "FOUNDER_SUCCESSION"} type
     * @param {{ mandatory?: boolean }} [options] Filtra por caso obrigatório (aberto por saída do
     *   servidor) quando informado. Necessário para `/clube substituir-diretor` sem `diretor`: sem
     *   este filtro, se um caso voluntário (RF-DIS-007) e um caso obrigatório (RF-DIS-008, vaga
     *   aberta) estivessem pendentes ao mesmo tempo para o mesmo clube, o mais recente venceria
     *   mesmo sendo o caso errado.
     */
    findPendingLeadershipCase(clubId, type, options = {}) {
      return client.clubLeadershipCase.findFirst({
        where: {
          clubId,
          type,
          status: "PENDING",
          ...(typeof options.mandatory === "boolean" ? { mandatory: options.mandatory } : {}),
        },
        include: leadershipCaseInclude,
        orderBy: { createdAt: "desc" },
      });
    },

    /**
     * Fundador indica um substituto para uma vaga de diretor já aberta por uma saída do servidor
     * (RF-DIS-008) — diferente de `proposeDirectorSubstitution`, aqui o cargo já está vago porque
     * o antigo diretor já saiu, então não há ninguém ativo para "trocar".
     * @param {{ caseId: string, founderDiscordUserId: string, nomineeDiscordUserId: string, now: Date }} input
     */
    async nominateForDirectorVacancy(input) {
      return client.$transaction(
        async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "ClubLeadershipCase" WHERE "id" = $1 FOR UPDATE',
            input.caseId,
          );
          const leadershipCase = await transaction.clubLeadershipCase.findUnique({
            where: { id: input.caseId },
          });
          if (!leadershipCase || leadershipCase.type !== "DIRECTOR_SUBSTITUTION") {
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_NOT_FOUND",
              "Solicitação não encontrada.",
              404,
            );
          }
          if (leadershipCase.status !== "PENDING") {
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_CLOSED",
              "Esta solicitação já foi encerrada.",
              409,
            );
          }
          if (leadershipCase.expiresAt && leadershipCase.expiresAt <= input.now) {
            await transaction.clubLeadershipCase.update({
              where: { id: leadershipCase.id },
              data: { status: "EXPIRED", decidedAt: input.now, updatedAt: input.now },
            });
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_CLOSED",
              "O prazo desta solicitação terminou.",
              409,
            );
          }
          const club = await transaction.club.findUnique({
            where: { id: leadershipCase.clubId },
            include: clubInclude,
          });
          if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
          const founder = club.memberships.find((membership) => membership.isFounder);
          if (!founder || founder.profile.discordUserId !== input.founderDiscordUserId) {
            throw new ClubError(
              "CLUB_BOARD_ACTION_FORBIDDEN",
              "Somente o fundador pode indicar o substituto.",
              403,
            );
          }
          const nominee = activeMembershipByDiscordId(club, input.nomineeDiscordUserId);
          if (!nominee || nominee.isDirector) {
            throw new ClubError(
              "CLUB_BOARD_TARGET_INVALID",
              "Selecione um membro ativo que ainda não seja diretor.",
              409,
            );
          }
          return transaction.clubLeadershipCase.update({
            where: { id: leadershipCase.id },
            data: {
              nomineeProfileId: nominee.profileId,
              initiatedByDiscordUserId: input.founderDiscordUserId,
              updatedAt: input.now,
            },
            include: leadershipCaseInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {{ caseId: string, nomineeDiscordUserId: string, now: Date }} input */
    async declineDirectorSubstitution(input) {
      return client.$transaction(async (transaction) => {
        await transaction.$queryRawUnsafe(
          'SELECT "id" FROM "ClubLeadershipCase" WHERE "id" = $1 FOR UPDATE',
          input.caseId,
        );
        const leadershipCase = await transaction.clubLeadershipCase.findUnique({
          where: { id: input.caseId },
        });
        if (!leadershipCase || leadershipCase.type !== "DIRECTOR_SUBSTITUTION") {
          throw new ClubError("CLUB_LEADERSHIP_CASE_NOT_FOUND", "Solicitação não encontrada.", 404);
        }
        if (leadershipCase.status !== "PENDING") {
          return transaction.clubLeadershipCase.findUniqueOrThrow({
            where: { id: leadershipCase.id },
            include: leadershipCaseInclude,
          });
        }
        // Somente o indicado pode recusar o próprio convite. Sem esta checagem, qualquer
        // integrante do clube que veja o convite publicado no canal (alternativa quando a DM
        // falha) poderia recusar em nome de outra pessoa.
        const nomineeProfile = leadershipCase.nomineeProfileId
          ? await transaction.playerProfile.findUnique({
              where: { id: leadershipCase.nomineeProfileId },
              select: { discordUserId: true },
            })
          : null;
        if (!nomineeProfile || nomineeProfile.discordUserId !== input.nomineeDiscordUserId) {
          throw new ClubError(
            "CLUB_INVITATION_FORBIDDEN",
            "Este convite pertence a outro jogador.",
            403,
          );
        }
        // Um caso obrigatório (saída do servidor) continua exigindo reposição: só cancela o
        // convite recusado, sem tocar no prazo de regularização da liderança. Um caso voluntário
        // (RF-DIS-007) é encerrado de vez; o fundador pode propor outro substituto.
        return transaction.clubLeadershipCase.update({
          where: { id: leadershipCase.id },
          data: leadershipCase.mandatory
            ? { nomineeProfileId: null, updatedAt: input.now }
            : { status: "CANCELLED", decidedAt: input.now, updatedAt: input.now },
          include: leadershipCaseInclude,
        });
      });
    },

    /** @param {{ caseId: string, nomineeDiscordUserId: string, now: Date }} input */
    async declineFounderSuccessionNominee(input) {
      return client.$transaction(async (transaction) => {
        await transaction.$queryRawUnsafe(
          'SELECT "id" FROM "ClubLeadershipCase" WHERE "id" = $1 FOR UPDATE',
          input.caseId,
        );
        const leadershipCase = await transaction.clubLeadershipCase.findUnique({
          where: { id: input.caseId },
        });
        if (!leadershipCase || leadershipCase.type !== "FOUNDER_SUCCESSION") {
          throw new ClubError("CLUB_LEADERSHIP_CASE_NOT_FOUND", "Sucessão não encontrada.", 404);
        }
        if (leadershipCase.status !== "PENDING") {
          return transaction.clubLeadershipCase.findUniqueOrThrow({
            where: { id: leadershipCase.id },
            include: leadershipCaseInclude,
          });
        }
        const nomineeProfile = leadershipCase.nomineeProfileId
          ? await transaction.playerProfile.findUnique({
              where: { id: leadershipCase.nomineeProfileId },
              select: { discordUserId: true },
            })
          : null;
        if (!nomineeProfile || nomineeProfile.discordUserId !== input.nomineeDiscordUserId) {
          throw new ClubError(
            "CLUB_INVITATION_FORBIDDEN",
            "Este convite pertence a outro jogador.",
            403,
          );
        }
        // Ao recusar, as indicações anteriores dos dois diretores são descartadas — do contrário,
        // um diretor poderia "ressuscitar" o indicado recusado ao renomeá-lo de novo, já que a
        // aprovação antiga do OUTRO diretor continuaria contando a favor do mesmo nome.
        await transaction.clubLeadershipCaseApproval.deleteMany({
          where: { caseId: leadershipCase.id },
        });
        return transaction.clubLeadershipCase.update({
          where: { id: leadershipCase.id },
          data: { nomineeProfileId: null, updatedAt: input.now },
          include: leadershipCaseInclude,
        });
      });
    },

    /** @param {{ caseId: string, nomineeDiscordUserId: string, now: Date }} input */
    async acceptDirectorSubstitution(input) {
      return client.$transaction(
        async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "ClubLeadershipCase" WHERE "id" = $1 FOR UPDATE',
            input.caseId,
          );
          const leadershipCase = await transaction.clubLeadershipCase.findUnique({
            where: { id: input.caseId },
            include: leadershipCaseInclude,
          });
          if (!leadershipCase) {
            throw new ClubError("CLUB_LEADERSHIP_CASE_NOT_FOUND", "Solicitação não encontrada.", 404);
          }
          if (leadershipCase.type !== "DIRECTOR_SUBSTITUTION") {
            throw new ClubError(
              "INVALID_CLUB_STATE",
              "Esta solicitação não é uma substituição de diretor.",
              409,
            );
          }
          if (leadershipCase.status !== "PENDING") {
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_CLOSED",
              "Esta solicitação já foi encerrada.",
              409,
            );
          }
          if (leadershipCase.expiresAt && leadershipCase.expiresAt <= input.now) {
            await transaction.clubLeadershipCase.update({
              where: { id: leadershipCase.id },
              data: { status: "EXPIRED", decidedAt: input.now, updatedAt: input.now },
            });
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_CLOSED",
              "O prazo desta solicitação terminou.",
              409,
            );
          }

          const club = await transaction.club.findUnique({
            where: { id: leadershipCase.clubId },
            include: clubInclude,
          });
          if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
          const nominee = club.memberships.find(
            (membership) =>
              membership.profileId === leadershipCase.nomineeProfileId &&
              membership.profile.discordUserId === input.nomineeDiscordUserId,
          );
          if (!nominee) {
            throw new ClubError(
              "CLUB_INVITATION_FORBIDDEN",
              "Este convite pertence a outro jogador.",
              403,
            );
          }
          const outgoing = club.memberships.find(
            (membership) => membership.profileId === leadershipCase.outgoingProfileId,
          );

          await Promise.all([
            transaction.clubMembership.update({
              where: { id: nominee.id },
              data: { isDirector: true, updatedAt: input.now },
            }),
            outgoing
              ? transaction.clubMembership.update({
                  where: { id: outgoing.id },
                  data: { isDirector: false, updatedAt: input.now },
                })
              : Promise.resolve(undefined),
            transaction.clubLeadershipCase.update({
              where: { id: leadershipCase.id },
              data: {
                status: "APPROVED",
                nomineeAcceptedAt: input.now,
                decidedAt: input.now,
                updatedAt: input.now,
              },
            }),
            transaction.auditLog.create({
              data: {
                action: "club.director.substituted",
                actorDiscordId: leadershipCase.initiatedByDiscordUserId,
                entityType: "Club",
                entityId: club.id,
                metadata: {
                  caseId: leadershipCase.id,
                  outgoingProfileId: leadershipCase.outgoingProfileId,
                  nomineeProfileId: leadershipCase.nomineeProfileId,
                  mandatory: leadershipCase.mandatory,
                },
                createdAt: input.now,
              },
            }),
          ]);

          if (leadershipCase.mandatory) {
            await recalculateLeadershipRegularization(transaction, club.id, input.now);
          }

          return transaction.clubLeadershipCase.findUniqueOrThrow({
            where: { id: leadershipCase.id },
            include: leadershipCaseInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Processa a saída de um membro do servidor Discord (RF-DIS-008): encerra o vínculo, inicia a
     * regularização por quantidade se necessário e, se o membro era fundador ou diretor, abre o
     * caso de sucessão/substituição obrigatória de liderança (prazo de 5 dias). Idempotente — uma
     * segunda chamada para o mesmo perfil não faz nada.
     * @param {{ profileId: string, now: Date }} input
     */
    async processClubMemberDeparture(input) {
      return client.$transaction(async (transaction) => {
        const membership = await transaction.clubMembership.findFirst({
          where: { profileId: input.profileId, leftAt: null },
        });
        if (!membership) return null;

        await transaction.$queryRawUnsafe(
          'SELECT "id" FROM "Club" WHERE "id" = $1 FOR UPDATE',
          membership.clubId,
        );
        const club = await transaction.club.findUnique({
          where: { id: membership.clubId },
          include: clubInclude,
        });
        if (!club || club.status !== "ACTIVE") return null;
        const current = club.memberships.find(
          (candidate) => candidate.id === membership.id && !candidate.leftAt,
        );
        if (!current) return null;

        await transaction.clubMembership.update({
          where: { id: current.id },
          data: {
            leftAt: input.now,
            departureReason: "Saiu do servidor Discord.",
            updatedAt: input.now,
          },
        });
        await recalculateMemberRegularization(
          transaction,
          club,
          club.memberships.length - 1,
          input.now,
        );
        await transaction.auditLog.create({
          data: {
            action: "club.membership.departed_server",
            entityType: "Club",
            entityId: club.id,
            metadata: {
              profileId: current.profileId,
              wasFounder: current.isFounder,
              wasDirector: current.isDirector,
            },
            createdAt: input.now,
          },
        });

        let leadershipCase = null;
        if (current.isFounder) {
          const existing = await transaction.clubLeadershipCase.findFirst({
            where: { clubId: club.id, type: "FOUNDER_SUCCESSION", status: "PENDING" },
          });
          if (existing) {
            leadershipCase = existing;
          } else {
            const expiresAt = getClubRegularizationDeadline(input.now);
            await ensureLeadershipRegularizationStarted(transaction, club, expiresAt, input.now);
            leadershipCase = await transaction.clubLeadershipCase.create({
              data: {
                clubId: club.id,
                type: "FOUNDER_SUCCESSION",
                outgoingProfileId: current.profileId,
                mandatory: true,
                expiresAt,
                createdAt: input.now,
              },
              include: leadershipCaseInclude,
            });
          }
        } else if (current.isDirector) {
          const existing = await transaction.clubLeadershipCase.findFirst({
            where: {
              clubId: club.id,
              type: "DIRECTOR_SUBSTITUTION",
              outgoingProfileId: current.profileId,
              status: "PENDING",
            },
          });
          if (existing) {
            leadershipCase = existing;
          } else {
            const expiresAt = getClubRegularizationDeadline(input.now);
            await ensureLeadershipRegularizationStarted(transaction, club, expiresAt, input.now);
            leadershipCase = await transaction.clubLeadershipCase.create({
              data: {
                clubId: club.id,
                type: "DIRECTOR_SUBSTITUTION",
                outgoingProfileId: current.profileId,
                mandatory: true,
                expiresAt,
                createdAt: input.now,
              },
              include: leadershipCaseInclude,
            });
          }
        }

        return {
          club: await transaction.club.findUniqueOrThrow({
            where: { id: club.id },
            include: clubInclude,
          }),
          leadershipCase,
          departedProfileId: current.profileId,
          wasFounder: current.isFounder,
          wasDirector: current.isDirector,
        };
      });
    },

    /**
     * Rede de segurança do loop de recuperação: encontra vínculos ativos cujo perfil já foi
     * anonimizado (a pessoa já saiu do servidor) mas cuja saída ainda não foi processada pelo
     * clube — cobre a janela de corrida entre a anonimização do perfil (feita pelo módulo de
     * jogadores) e este processamento, que dependem do mesmo evento do Discord mas são tratados
     * por ouvintes independentes.
     */
    listOrphanedDepartedMemberships() {
      return client.clubMembership.findMany({
        where: { leftAt: null, profile: { status: "ANONYMIZED" }, club: { status: "ACTIVE" } },
        select: { profileId: true },
      });
    },

    /**
     * Um dos dois diretores remanescentes indica um sucessor (RF-DIS-008). A concordância só é
     * atingida quando os dois diretores indicarem o mesmo nome.
     * @param {{ caseId: string, directorDiscordUserId: string, nomineeDiscordUserId: string, now: Date }} input
     */
    async proposeFounderSuccessionNominee(input) {
      return client.$transaction(
        async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "ClubLeadershipCase" WHERE "id" = $1 FOR UPDATE',
            input.caseId,
          );
          const leadershipCase = await transaction.clubLeadershipCase.findUnique({
            where: { id: input.caseId },
            include: leadershipCaseInclude,
          });
          if (!leadershipCase || leadershipCase.type !== "FOUNDER_SUCCESSION") {
            throw new ClubError("CLUB_LEADERSHIP_CASE_NOT_FOUND", "Sucessão não encontrada.", 404);
          }
          if (leadershipCase.status !== "PENDING") {
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_CLOSED",
              "Esta sucessão já foi encerrada.",
              409,
            );
          }
          if (leadershipCase.expiresAt && leadershipCase.expiresAt <= input.now) {
            await transaction.clubLeadershipCase.update({
              where: { id: leadershipCase.id },
              data: { status: "EXPIRED", decidedAt: input.now, updatedAt: input.now },
            });
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_CLOSED",
              "O prazo desta sucessão terminou.",
              409,
            );
          }

          const club = await transaction.club.findUnique({
            where: { id: leadershipCase.clubId },
            include: clubInclude,
          });
          if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
          const director = activeMembershipByDiscordId(club, input.directorDiscordUserId);
          if (!director?.isDirector) {
            throw new ClubError(
              "CLUB_BOARD_ACTION_FORBIDDEN",
              "Somente os diretores remanescentes podem indicar um sucessor.",
              403,
            );
          }
          const nominee = activeMembershipByDiscordId(club, input.nomineeDiscordUserId);
          if (!nominee) {
            throw new ClubError(
              "CLUB_BOARD_TARGET_INVALID",
              "Selecione um membro ativo do clube.",
              409,
            );
          }

          await transaction.clubLeadershipCaseApproval.upsert({
            where: {
              caseId_directorProfileId: {
                caseId: leadershipCase.id,
                directorProfileId: director.profileId,
              },
            },
            create: {
              caseId: leadershipCase.id,
              directorProfileId: director.profileId,
              nomineeProfileId: nominee.profileId,
              createdAt: input.now,
            },
            update: { nomineeProfileId: nominee.profileId, createdAt: input.now },
          });

          const approvals = await transaction.clubLeadershipCaseApproval.findMany({
            where: { caseId: leadershipCase.id },
          });
          const agreeing = approvals.filter(
            (approval) => approval.nomineeProfileId === nominee.profileId,
          );
          if (agreeing.length >= 2 && !leadershipCase.nomineeProfileId) {
            return transaction.clubLeadershipCase.update({
              where: { id: leadershipCase.id },
              data: { nomineeProfileId: nominee.profileId, updatedAt: input.now },
              include: leadershipCaseInclude,
            });
          }

          return transaction.clubLeadershipCase.findUniqueOrThrow({
            where: { id: leadershipCase.id },
            include: leadershipCaseInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * O indicado aceita se tornar fundador (RF-DIS-008), depois que os dois diretores
     * concordarem. Se o indicado já era um dos dois diretores remanescentes, abre automaticamente
     * uma terceira substituição obrigatória (Diretoria continuaria com só dois integrantes).
     * @param {{ caseId: string, nomineeDiscordUserId: string, now: Date }} input
     */
    async acceptFounderSuccession(input) {
      return client.$transaction(
        async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "ClubLeadershipCase" WHERE "id" = $1 FOR UPDATE',
            input.caseId,
          );
          const leadershipCase = await transaction.clubLeadershipCase.findUnique({
            where: { id: input.caseId },
            include: leadershipCaseInclude,
          });
          if (!leadershipCase || leadershipCase.type !== "FOUNDER_SUCCESSION") {
            throw new ClubError("CLUB_LEADERSHIP_CASE_NOT_FOUND", "Sucessão não encontrada.", 404);
          }
          if (leadershipCase.status !== "PENDING") {
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_CLOSED",
              "Esta sucessão já foi encerrada.",
              409,
            );
          }
          if (!leadershipCase.nomineeProfileId) {
            throw new ClubError(
              "INVALID_CLUB_STATE",
              "Os dois diretores ainda não indicaram o mesmo sucessor.",
              409,
            );
          }
          if (leadershipCase.expiresAt && leadershipCase.expiresAt <= input.now) {
            await transaction.clubLeadershipCase.update({
              where: { id: leadershipCase.id },
              data: { status: "EXPIRED", decidedAt: input.now, updatedAt: input.now },
            });
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_CLOSED",
              "O prazo desta sucessão terminou.",
              409,
            );
          }

          const club = await transaction.club.findUnique({
            where: { id: leadershipCase.clubId },
            include: clubInclude,
          });
          if (!club) throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado.", 404);
          const nominee = club.memberships.find(
            (membership) =>
              membership.profileId === leadershipCase.nomineeProfileId &&
              membership.profile.discordUserId === input.nomineeDiscordUserId,
          );
          if (!nominee) {
            throw new ClubError(
              "CLUB_INVITATION_FORBIDDEN",
              "Este convite pertence a outro jogador.",
              403,
            );
          }

          await Promise.all([
            transaction.clubMembership.update({
              where: { id: nominee.id },
              data: { isFounder: true, isDirector: true, updatedAt: input.now },
            }),
            transaction.clubLeadershipCase.update({
              where: { id: leadershipCase.id },
              data: {
                status: "APPROVED",
                nomineeAcceptedAt: input.now,
                decidedAt: input.now,
                updatedAt: input.now,
              },
            }),
            transaction.auditLog.create({
              data: {
                action: "club.founder.succeeded",
                entityType: "Club",
                entityId: club.id,
                metadata: {
                  caseId: leadershipCase.id,
                  outgoingProfileId: leadershipCase.outgoingProfileId,
                  nomineeProfileId: leadershipCase.nomineeProfileId,
                },
                createdAt: input.now,
              },
            }),
          ]);

          const boardCountAfter =
            club.memberships.filter(
              (membership) => membership.isDirector && membership.id !== nominee.id,
            ).length + 1;
          if (boardCountAfter < CLUB_BOARD_SIZE) {
            await transaction.clubLeadershipCase.create({
              data: {
                clubId: club.id,
                type: "DIRECTOR_SUBSTITUTION",
                mandatory: true,
                expiresAt: leadershipCase.expiresAt,
                createdAt: input.now,
              },
            });
          } else {
            await recalculateLeadershipRegularization(transaction, club.id, input.now);
          }

          return transaction.clubLeadershipCase.findUniqueOrThrow({
            where: { id: leadershipCase.id },
            include: leadershipCaseInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Transferência voluntária e imediata da fundação (comando novo, iniciado pelo próprio
     * fundador ativo — não confundir com `acceptFounderSuccession`, que só existe depois que o
     * fundador já saiu do servidor). Não abre um `ClubLeadershipCase`: como quem decide já é o
     * fundador atual, não há necessidade de consenso de dois diretores nem de aceite assíncrono.
     *
     * A Diretoria continua com exatamente `CLUB_BOARD_SIZE` integrantes depois da troca:
     * - se o indicado já é diretor, a cadeira dele na Diretoria não muda — só a marca de FUNDADOR
     *   se move dele para o indicado, e o antigo fundador permanece diretor comum;
     * - se o indicado ainda não é diretor, ele assume a cadeira de diretor do antigo fundador (que
     *   sai da Diretoria por completo, permanecendo apenas como jogador comum do clube).
     * @param {{ clubId: string, actorDiscordUserId: string, nomineeDiscordUserId: string, now: Date }} input
     */
    async transferFounder(input) {
      return client.$transaction(
        async (transaction) => {
          const club = await lockActiveClub(transaction, input.clubId);
          if (club.leadershipRegularizationDueAt) {
            throw new ClubError(
              "CLUB_LEADERSHIP_IRREGULAR",
              "A liderança do clube está irregular. Resolva a sucessão ou substituição pendente antes de transferir a fundação.",
              409,
            );
          }
          const actor = activeMembershipByDiscordId(club, input.actorDiscordUserId);
          if (!actor?.isFounder) {
            throw new ClubError(
              "CLUB_TRANSFER_FORBIDDEN",
              "Somente o fundador pode transferir a fundação do clube.",
              403,
            );
          }
          if (input.nomineeDiscordUserId === input.actorDiscordUserId) {
            throw new ClubError(
              "CLUB_TRANSFER_TARGET_INVALID",
              "Escolha outro integrante do clube para se tornar o novo fundador.",
              409,
            );
          }
          const nominee = activeMembershipByDiscordId(club, input.nomineeDiscordUserId);
          if (!nominee) {
            throw new ClubError(
              "CLUB_TRANSFER_TARGET_INVALID",
              "O indicado precisa ser um integrante ativo deste mesmo clube.",
              409,
            );
          }
          const nomineeWasDirector = nominee.isDirector;

          await Promise.all([
            transaction.clubMembership.update({
              where: { id: actor.id },
              data: {
                isFounder: false,
                isDirector: nomineeWasDirector ? actor.isDirector : false,
                updatedAt: input.now,
              },
            }),
            transaction.clubMembership.update({
              where: { id: nominee.id },
              data: { isFounder: true, isDirector: true, updatedAt: input.now },
            }),
            transaction.auditLog.create({
              data: {
                action: "club.founder.transferred",
                actorDiscordId: input.actorDiscordUserId,
                entityType: "Club",
                entityId: club.id,
                metadata: {
                  outgoingProfileId: actor.profileId,
                  nomineeProfileId: nominee.profileId,
                  nomineeWasDirector,
                },
                createdAt: input.now,
              },
            }),
          ]);

          return transaction.club.findUniqueOrThrow({ where: { id: club.id }, include: clubInclude });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Varre clubes cujo prazo de regularização (por quantidade insuficiente de membros ou por
     * liderança irregular) já venceu sem correção, dissolvendo-os automaticamente (RF-DIS-004,
     * RF-DIS-008). A limpeza dos recursos do Discord segue o mesmo caminho da dissolução manual,
     * já que o clube só passa a ficar em `DISSOLVING`.
     * @param {{ now: Date }} input
     */
    async sweepClubRegularization(input) {
      const dueClubs = await client.club.findMany({
        where: {
          status: "ACTIVE",
          OR: [
            { memberRegularizationDueAt: { lte: input.now } },
            { leadershipRegularizationDueAt: { lte: input.now } },
          ],
        },
        select: { id: true },
      });
      const dissolved = [];
      for (const { id } of dueClubs) {
        const result = await client.$transaction(async (transaction) => {
          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "Club" WHERE "id" = $1 FOR UPDATE',
            id,
          );
          const club = await transaction.club.findUnique({ where: { id }, include: clubInclude });
          if (!club || club.status !== "ACTIVE") return null;
          const memberOverdue =
            club.memberRegularizationDueAt && club.memberRegularizationDueAt <= input.now;
          const leadershipOverdue =
            club.leadershipRegularizationDueAt && club.leadershipRegularizationDueAt <= input.now;
          if (!memberOverdue && !leadershipOverdue) return null;

          await transaction.club.update({
            where: { id: club.id },
            data: { status: "DISSOLVING", updatedAt: input.now },
          });
          await transaction.clubLeadershipCase.updateMany({
            where: { clubId: club.id, mandatory: true, status: "PENDING" },
            data: { status: "EXPIRED", decidedAt: input.now, updatedAt: input.now },
          });
          await transaction.auditLog.create({
            data: {
              action: "club.dissolution.auto_regularization_expired",
              entityType: "Club",
              entityId: club.id,
              metadata: {
                memberOverdue: Boolean(memberOverdue),
                leadershipOverdue: Boolean(leadershipOverdue),
              },
              createdAt: input.now,
            },
          });
          return transaction.club.findUniqueOrThrow({
            where: { id: club.id },
            include: clubInclude,
          });
        });
        if (result) dissolved.push(result);
      }
      return dissolved;
    },

    /**
     * Usado pelo listener de saída do servidor: descobre o profileId de uma associação
     * ativa a partir do discordUserId, para que o processamento da saída (que roda em
     * paralelo com a anonimização do perfil) possa ser feito por profileId em vez de
     * depender de um discordUserId que pode já ter sido zerado.
     * @param {string} discordUserId
     */
    async findActiveMembershipProfileId(discordUserId) {
      const membership = await client.clubMembership.findFirst({
        where: { leftAt: null, profile: { discordUserId } },
        select: { profileId: true },
      });
      return membership?.profileId ?? null;
    },
  });
}
