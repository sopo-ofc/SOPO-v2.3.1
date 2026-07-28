import { CLUB_MAX_MEMBERS, ClubError, getClubHiringSignatureDeadline } from "@sopo/core";

const candidacyInclude = /** @type {const} */ ({
  candidateProfile: true,
  originClub: true,
  destinationClub: {
    include: {
      memberships: {
        where: { leftAt: null },
        include: { profile: true },
        orderBy: { joinedAt: "asc" },
      },
    },
  },
  votes: true,
  requiredLeadershipCase: true,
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

/** @param {string} status @param {readonly string[]} allowed */
function assertCandidacyStatus(status, allowed) {
  if (!allowed.includes(status)) {
    throw new ClubError(
      "INVALID_HIRING_CANDIDACY_STATE",
      "Esta etapa da candidatura já foi encerrada ou ainda não está disponível.",
      409,
    );
  }
}

/**
 * @param {import("./generated/prisma/client.ts").Prisma.TransactionClient} transaction
 * @param {string} candidacyId
 */
async function lockCandidacy(transaction, candidacyId) {
  await transaction.$queryRawUnsafe(
    'SELECT "id" FROM "ClubHiringCandidacy" WHERE "id" = $1 FOR UPDATE',
    candidacyId,
  );
  const candidacy = await transaction.clubHiringCandidacy.findUnique({
    where: { id: candidacyId },
    include: candidacyInclude,
  });
  if (!candidacy) {
    throw new ClubError("HIRING_CANDIDACY_NOT_FOUND", "Candidatura não encontrada.", 404);
  }
  return candidacy;
}

/**
 * Repositório de contratação/transferência (RF-CON). Segue os mesmos padrões de
 * `club-repository.js`: transações Serializable com callback nomeado `transaction`, lock via
 * `FOR UPDATE` bruto antes da leitura Prisma, idempotência por chave verificada antes de qualquer
 * validação, e o truque de FK única nula (`activeCandidateProfileId`) para no máximo uma
 * candidatura ativa por jogador.
 * @param {import("./generated/prisma/client.ts").PrismaClient} client
 */
export function createHiringRepository(client) {
  return Object.freeze({
    /**
     * @param {{ guildId: string, threadId: string, candidateDiscordUserId: string, idempotencyKey: string, now: Date }} input
     */
    async beginCandidacy(input) {
      try {
        return await client.$transaction(
          async (transaction) => {
            const repeated = await transaction.clubHiringCandidacy.findUnique({
              where: { idempotencyKey: input.idempotencyKey },
              include: candidacyInclude,
            });
            if (repeated) return repeated;

            const candidate = await transaction.playerProfile.findFirst({
              where: { discordUserId: input.candidateDiscordUserId, status: "ACTIVE" },
            });
            if (!candidate) {
              throw new ClubError(
                "PLAYER_PROFILE_REQUIRED",
                "Crie seu perfil de jogador antes de se candidatar a um clube.",
                409,
              );
            }

            const existingActive = await transaction.clubHiringCandidacy.findFirst({
              where: {
                candidateProfileId: candidate.id,
                status: {
                  in: ["SELECTING_CLUB", "SELECTING_POSITION", "AWAITING_DECISION", "APPROVED"],
                },
              },
            });
            if (existingActive) {
              throw new ClubError(
                "HIRING_CANDIDACY_ALREADY_ACTIVE",
                "Você já possui uma candidatura em andamento.",
                409,
              );
            }

            const originMembership = await transaction.clubMembership.findFirst({
              where: { profileId: candidate.id, leftAt: null },
            });

            const candidacy = await transaction.clubHiringCandidacy.create({
              data: {
                guildId: input.guildId,
                threadId: input.threadId,
                candidateProfileId: candidate.id,
                activeCandidateProfileId: candidate.id,
                originClubId: originMembership?.clubId ?? null,
                status: "SELECTING_CLUB",
                idempotencyKey: input.idempotencyKey,
                createdAt: input.now,
              },
              include: candidacyInclude,
            });
            return candidacy;
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ClubError(
            "HIRING_CANDIDACY_ALREADY_ACTIVE",
            "Você já possui uma candidatura em andamento.",
            409,
          );
        }
        throw error;
      }
    },

    /** @param {{ candidacyId: string, destinationClubId: string, now: Date }} input */
    async selectClub(input) {
      return client.$transaction(
        async (transaction) => {
          const candidacy = await lockCandidacy(transaction, input.candidacyId);
          assertCandidacyStatus(candidacy.status, ["SELECTING_CLUB"]);

          const destinationClub = await transaction.club.findUnique({
            where: { id: input.destinationClubId },
          });
          if (!destinationClub || destinationClub.status !== "ACTIVE") {
            throw new ClubError("CLUB_NOT_FOUND", "Clube não encontrado ou inativo.", 404);
          }
          if (destinationClub.id === candidacy.originClubId) {
            throw new ClubError(
              "HIRING_SAME_CLUB",
              "Você já pertence a este clube.",
              409,
            );
          }

          return transaction.clubHiringCandidacy.update({
            where: { id: candidacy.id },
            data: {
              destinationClubId: destinationClub.id,
              status: "SELECTING_POSITION",
              updatedAt: input.now,
            },
            include: candidacyInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * @param {{ candidacyId: string, position: "GOALKEEPER" | "DEFENDER" | "MIDFIELDER" | "FORWARD", now: Date }} input
     */
    async selectPosition(input) {
      return client.$transaction(
        async (transaction) => {
          const candidacy = await lockCandidacy(transaction, input.candidacyId);
          assertCandidacyStatus(candidacy.status, ["SELECTING_POSITION"]);

          return transaction.clubHiringCandidacy.update({
            where: { id: candidacy.id },
            data: {
              position: input.position,
              status: "AWAITING_DECISION",
              updatedAt: input.now,
            },
            include: candidacyInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {{ candidacyId: string, privatePanelThreadId: string, now: Date }} input */
    async attachPrivatePanelThread(input) {
      return client.clubHiringCandidacy.update({
        where: { id: input.candidacyId },
        data: { privatePanelThreadId: input.privatePanelThreadId, updatedAt: input.now },
        include: candidacyInclude,
      });
    },

    /**
     * @param {{ candidacyId: string, requiredLeadershipCaseId: string, now: Date }} input
     */
    async attachRequiredLeadershipCase(input) {
      return client.clubHiringCandidacy.update({
        where: { id: input.candidacyId },
        data: { requiredLeadershipCaseId: input.requiredLeadershipCaseId, updatedAt: input.now },
        include: candidacyInclude,
      });
    },

    /**
     * Registra o voto de um diretor do clube de destino. Fecha a decisão com 2 votos iguais
     * quando há 3 diretores ativos; sob Liderança Irregular (2 diretores), exige unanimidade dos
     * dois para fechar — um único voto nunca é suficiente (RF-CON-004).
     * @param {{ candidacyId: string, directorProfileId: string, decision: "APPROVE" | "REJECT", now: Date }} input
     */
    async castVote(input) {
      try {
        return await client.$transaction(
          async (transaction) => {
            const candidacy = await lockCandidacy(transaction, input.candidacyId);
            assertCandidacyStatus(candidacy.status, ["AWAITING_DECISION"]);

            const isActiveDirector = candidacy.destinationClub?.memberships.some(
              (membership) => membership.profileId === input.directorProfileId && membership.isDirector,
            );
            if (!isActiveDirector) {
              throw new ClubError(
                "HIRING_VOTE_FORBIDDEN",
                "Somente diretores do clube de destino podem votar.",
                403,
              );
            }

            await transaction.clubHiringVote.create({
              data: {
                candidacyId: candidacy.id,
                directorProfileId: input.directorProfileId,
                decision: input.decision,
                createdAt: input.now,
              },
            });

            // Só conta votos de quem é diretor ATIVO agora — um voto lançado por alguém que
            // depois foi substituído (RF-DIS-007) não pode continuar pesando na decisão, senão
            // a regra de "2 de 3 diretores atuais" fica furada por um diretor que já saiu.
            const activeDirectorProfileIds = new Set(
              candidacy.destinationClub?.memberships
                .filter((membership) => membership.isDirector)
                .map((membership) => membership.profileId) ?? [],
            );
            const votes = await transaction.clubHiringVote.findMany({
              where: { candidacyId: candidacy.id },
            });
            const liveVotes = votes.filter((vote) => activeDirectorProfileIds.has(vote.directorProfileId));
            const approveCount = liveVotes.filter((vote) => vote.decision === "APPROVE").length;
            const rejectCount = liveVotes.filter((vote) => vote.decision === "REJECT").length;
            const activeDirectorCount = activeDirectorProfileIds.size;

            let finalDecision = null;
            if (activeDirectorCount <= 2) {
              if (approveCount >= activeDirectorCount && activeDirectorCount > 0) {
                finalDecision = "APPROVED";
              } else if (rejectCount >= activeDirectorCount && activeDirectorCount > 0) {
                finalDecision = "REJECTED";
              }
            } else {
              if (approveCount >= 2) finalDecision = "APPROVED";
              else if (rejectCount >= 2) finalDecision = "REJECTED";
            }

            if (finalDecision === "APPROVED") {
              return transaction.clubHiringCandidacy.update({
                where: { id: candidacy.id },
                data: {
                  status: "APPROVED",
                  approvedAt: input.now,
                  decidedAt: input.now,
                  signatureExpiresAt: getClubHiringSignatureDeadline(input.now),
                  updatedAt: input.now,
                },
                include: candidacyInclude,
              });
            }
            if (finalDecision === "REJECTED") {
              return transaction.clubHiringCandidacy.update({
                where: { id: candidacy.id },
                data: {
                  status: "REJECTED",
                  decidedAt: input.now,
                  activeCandidateProfileId: null,
                  updatedAt: input.now,
                },
                include: candidacyInclude,
              });
            }

            return transaction.clubHiringCandidacy.findUniqueOrThrow({
              where: { id: candidacy.id },
              include: candidacyInclude,
            });
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ClubError("HIRING_ALREADY_VOTED", "Este diretor já votou.", 409);
        }
        throw error;
      }
    },

    /**
     * Assina o contrato (RF-CON-005). Só conclui a transferência se o vínculo de origem puder ser
     * desfeito atomicamente junto com o novo vínculo — nunca deixa o jogador ligado a dois clubes.
     * Respeita o limite de 15 membros (`CLUB_MAX_MEMBERS`): a primeira assinatura concluída dentro
     * de uma transação Serializable vence a vaga; se o clube já estiver cheio, a candidatura é
     * cancelada automaticamente (RF-CLB-006).
     * @param {{ candidacyId: string, now: Date }} input
     */
    async signContract(input) {
      return client.$transaction(
        async (transaction) => {
          const candidacy = await lockCandidacy(transaction, input.candidacyId);
          assertCandidacyStatus(candidacy.status, ["APPROVED"]);

          if (!candidacy.signatureExpiresAt || input.now > candidacy.signatureExpiresAt) {
            await transaction.clubHiringCandidacy.update({
              where: { id: candidacy.id },
              data: {
                status: "EXPIRED",
                activeCandidateProfileId: null,
                updatedAt: input.now,
              },
            });
            throw new ClubError(
              "HIRING_SIGNATURE_EXPIRED",
              "O prazo de 24 horas para assinar o contrato expirou.",
              409,
            );
          }

          if (candidacy.requiredLeadershipCaseId) {
            const leadershipCase = await transaction.clubLeadershipCase.findUnique({
              where: { id: candidacy.requiredLeadershipCaseId },
            });
            if (!leadershipCase || leadershipCase.status !== "APPROVED") {
              throw new ClubError(
                "HIRING_SUCCESSION_PENDING",
                "A sucessão ou substituição na liderança do clube de origem ainda não foi concluída.",
                409,
              );
            }
          }

          // RF-CON-005: se o candidato ainda é fundador ou diretor do clube de origem, a
          // sucessão (fundador) ou substituição (diretor) precisa terminar ANTES da assinatura —
          // reconsultado diretamente aqui (não só via `requiredLeadershipCaseId`) porque os fluxos
          // existentes de `/clube indicar-sucessor` e `/clube substituir-diretor` já desfazem
          // `isFounder`/`isDirector` assim que concluídos, então checar o vínculo atual é
          // suficiente e não exige nenhuma outra integração entre os dois módulos.
          if (candidacy.originClubId) {
            const originMembership = await transaction.clubMembership.findFirst({
              where: {
                clubId: candidacy.originClubId,
                profileId: candidacy.candidateProfileId,
                leftAt: null,
              },
            });
            if (originMembership?.isFounder) {
              throw new ClubError(
                "HIRING_FOUNDER_SUCCESSION_PENDING",
                "Indique um sucessor no clube de origem (/clube indicar-sucessor) antes de assinar.",
                409,
              );
            }
            if (originMembership?.isDirector) {
              throw new ClubError(
                "HIRING_DIRECTOR_SUBSTITUTION_PENDING",
                "Peça ao fundador do clube de origem para te substituir (/clube substituir-diretor) antes de assinar.",
                409,
              );
            }
          }

          if (!candidacy.destinationClubId) {
            throw new ClubError("HIRING_CLUB_REQUIRED", "Nenhum clube de destino selecionado.", 409);
          }

          await transaction.$queryRawUnsafe(
            'SELECT "id" FROM "Club" WHERE "id" = $1 FOR UPDATE',
            candidacy.destinationClubId,
          );
          // Reconsulta o clube de destino agora, sob o lock: até 24h podem ter passado desde a
          // aprovação, e o clube pode ter sido dissolvido nesse intervalo (o que zera todos os
          // vínculos ativos e faria a checagem de limite de membros passar trivialmente sobre um
          // clube "casca" já dissolvido).
          const destinationClub = await transaction.club.findUnique({
            where: { id: candidacy.destinationClubId },
          });
          if (!destinationClub || destinationClub.status !== "ACTIVE") {
            await transaction.clubHiringCandidacy.update({
              where: { id: candidacy.id },
              data: {
                status: "CANCELLED",
                cancellationReason: "O clube de destino não está mais ativo.",
                activeCandidateProfileId: null,
                updatedAt: input.now,
              },
            });
            throw new ClubError("CLUB_NOT_FOUND", "O clube de destino não está mais ativo.", 409);
          }
          const activeMemberCount = await transaction.clubMembership.count({
            where: { clubId: candidacy.destinationClubId, leftAt: null },
          });
          if (activeMemberCount >= CLUB_MAX_MEMBERS) {
            await transaction.clubHiringCandidacy.update({
              where: { id: candidacy.id },
              data: {
                status: "CANCELLED",
                cancellationReason: "O clube atingiu o limite de 15 membros.",
                activeCandidateProfileId: null,
                updatedAt: input.now,
              },
            });
            throw new ClubError("CLUB_FULL", "O clube atingiu o limite de 15 membros.", 409);
          }

          if (candidacy.originClubId) {
            await transaction.clubMembership.updateMany({
              where: { clubId: candidacy.originClubId, profileId: candidacy.candidateProfileId, leftAt: null },
              data: {
                leftAt: input.now,
                isFounder: false,
                isDirector: false,
                departureReason: "transfer",
                updatedAt: input.now,
              },
            });
          }

          await transaction.clubMembership.create({
            data: {
              clubId: candidacy.destinationClubId,
              profileId: candidacy.candidateProfileId,
              isFounder: false,
              isDirector: false,
              joinedAt: input.now,
              createdAt: input.now,
            },
          });

          const candidateProfile = await transaction.playerProfile.findUniqueOrThrow({
            where: { id: candidacy.candidateProfileId },
          });
          if (candidacy.position && candidacy.position !== candidateProfile.position) {
            await transaction.playerProfile.update({
              where: { id: candidateProfile.id },
              data: { position: candidacy.position, updatedAt: input.now },
            });
            await transaction.playerPositionChange.create({
              data: {
                profileId: candidateProfile.id,
                fromPosition: candidateProfile.position,
                toPosition: candidacy.position,
                reason: "RECRUITMENT",
                idempotencyKey: `${candidacy.id}:signature-position`,
                createdAt: input.now,
              },
            });
          }

          await transaction.auditLog.create({
            data: {
              action: "club.hiring.signed",
              entityType: "ClubHiringCandidacy",
              entityId: candidacy.id,
              metadata: {
                candidateProfileId: candidacy.candidateProfileId,
                originClubId: candidacy.originClubId,
                destinationClubId: candidacy.destinationClubId,
              },
              createdAt: input.now,
            },
          });

          return transaction.clubHiringCandidacy.update({
            where: { id: candidacy.id },
            data: {
              status: "SIGNED",
              signedAt: input.now,
              activeCandidateProfileId: null,
              updatedAt: input.now,
            },
            include: candidacyInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {{ candidacyId: string, reason: string, now: Date }} input */
    async cancelCandidacy(input) {
      return client.$transaction(
        async (transaction) => {
          const candidacy = await lockCandidacy(transaction, input.candidacyId);
          assertCandidacyStatus(candidacy.status, [
            "SELECTING_CLUB",
            "SELECTING_POSITION",
            "AWAITING_DECISION",
            "APPROVED",
          ]);
          return transaction.clubHiringCandidacy.update({
            where: { id: candidacy.id },
            data: {
              status: "CANCELLED",
              cancellationReason: input.reason,
              activeCandidateProfileId: null,
              decidedAt: candidacy.decidedAt ?? input.now,
              updatedAt: input.now,
            },
            include: candidacyInclude,
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** @param {{ now: Date }} input */
    async expireSignatureWindows(input) {
      const expired = await client.clubHiringCandidacy.findMany({
        where: { status: "APPROVED", signatureExpiresAt: { lt: input.now } },
        select: { id: true },
      });
      const results = [];
      for (const { id } of expired) {
        const updated = await client
          .$transaction(async (transaction) => {
            // `updateMany` com `status: "APPROVED"` no `where` funciona como um guard atômico:
            // se o candidato assinou ou cancelou entre a consulta acima e agora (a fila processa
            // uma candidatura por vez com `await`, então essa janela é real), `count` vem 0 e o
            // registro não é mais tocado — nunca sobrescrevendo um SIGNED/CANCELLED de volta para
            // EXPIRED.
            const { count } = await transaction.clubHiringCandidacy.updateMany({
              where: { id, status: "APPROVED" },
              data: { status: "EXPIRED", activeCandidateProfileId: null, updatedAt: input.now },
            });
            if (count === 0) return null;
            return transaction.clubHiringCandidacy.findUnique({
              where: { id },
              include: candidacyInclude,
            });
          })
          .catch(() => null);
        results.push(updated);
      }
      return results.filter(Boolean);
    },

    /** @param {string} candidacyId */
    getCandidacy(candidacyId) {
      return client.clubHiringCandidacy.findUnique({
        where: { id: candidacyId },
        include: candidacyInclude,
      });
    },

    /**
     * Candidaturas ABERTAS PELO SITE (threadId com prefixo "web-") que já escolheram clube e posição
     * (AWAITING_DECISION) mas ainda não têm o painel privado dos diretores. A recuperação do bot cria
     * esse painel. Restringir ao prefixo "web-" garante que o varredor jamais toque nas candidaturas do
     * Discord (que têm id de tópico real) — elas já ganham o painel na própria interação.
     */
    listCandidaciesAwaitingPanel() {
      return client.clubHiringCandidacy.findMany({
        where: {
          status: "AWAITING_DECISION",
          privatePanelThreadId: null,
          threadId: { startsWith: "web-" },
        },
        include: candidacyInclude,
        orderBy: { createdAt: "asc" },
      });
    },

    /** @param {string} threadId */
    findCandidacyByThreadId(threadId) {
      return client.clubHiringCandidacy.findUnique({
        where: { threadId },
        include: candidacyInclude,
      });
    },

    /** @param {string} privatePanelThreadId */
    findCandidacyByPrivatePanelThreadId(privatePanelThreadId) {
      return client.clubHiringCandidacy.findUnique({
        where: { privatePanelThreadId },
        include: candidacyInclude,
      });
    },

    /** @param {string} candidateProfileId */
    findActiveCandidacyForProfile(candidateProfileId) {
      return client.clubHiringCandidacy.findUnique({
        where: { activeCandidateProfileId: candidateProfileId },
        include: candidacyInclude,
      });
    },
  });
}
