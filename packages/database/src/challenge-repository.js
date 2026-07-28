import { ClubError, calculateAppliedMmrChange } from "@sopo/core";

/**
 * Repositório dos desafios amistosos entre clubes (RF-DES, 2.0.0). Como em ChampionshipMatch, os ids
 * de clube são guardados sem FK própria — a integridade (clube existe/ativo, papéis) fica aqui e no
 * serviço. As transições de estado usam trava de linha (FOR UPDATE) numa transação Serializable, o
 * mesmo padrão dos outros repositórios, para dois fundadores não aceitarem/confirmarem em corrida.
 */

const TERMINAL_CHALLENGE_STATES = /** @type {const} */ (["PLAYED", "DECLINED", "CANCELLED"]);

/** MMR aplicado a cada jogador escalado num amistoso (item 4a, 2.2.1): vencedores +, perdedores −.
 * Fixo em 50 — alinhado à MÉDIA das filas (45–55), para o amistoso pesar como uma vitória ranqueada
 * no progresso de ranque (~5–7 vitórias sobem um ranque). Empate não altera MMR e amistoso NUNCA
 * mexe em pontos de clube. */
const FRIENDLY_MMR_DELTA = 50;

/** @param {import("@prisma/client").PrismaClient} client */
export function createChallengeRepository(client) {
  /**
   * Trava a linha do desafio e devolve o registro atual (ou lança se não existir).
   * @param {any} transaction @param {string} id
   */
  async function lockChallenge(transaction, id) {
    await transaction.$queryRawUnsafe('SELECT "id" FROM "ClubChallenge" WHERE "id" = $1 FOR UPDATE', id);
    const challenge = await transaction.clubChallenge.findUnique({ where: { id } });
    if (!challenge) throw new ClubError("CHALLENGE_NOT_FOUND", "Desafio não encontrado.", 404);
    return challenge;
  }

  return Object.freeze({
    /**
     * Cria um desafio ABERTO. Mirando um clube (`opponentClubId`) OU aberto a uma liga (`targetLeague`).
     * Valida que o clube desafiante existe e está ativo, que não desafia a si mesmo, e — quando mira um
     * clube — que o alvo existe, está ativo e é diferente. Amistoso: nenhum efeito em pontos/MMR.
     * @param {{ guildId: string, challengerClubId: string, opponentClubId?: string | null, targetLeague?: string | null, note?: string | null, createdByDiscordUserId: string, channelId?: string | null, expiresAt?: Date | null, now: Date }} input
     */
    async createChallenge(input) {
      const challenger = await client.club.findFirst({
        where: { id: input.challengerClubId, status: "ACTIVE" },
        select: { id: true, league: true },
      });
      if (!challenger) {
        throw new ClubError("CHALLENGER_CLUB_NOT_FOUND", "Seu clube não está ativo.", 404);
      }
      let opponentClubId = input.opponentClubId ?? null;
      let targetLeague = input.targetLeague ?? null;
      if (opponentClubId) {
        if (opponentClubId === input.challengerClubId) {
          throw new ClubError("CHALLENGE_SELF", "Um clube não pode desafiar a si mesmo.", 409);
        }
        const opponent = await client.club.findFirst({
          where: { id: opponentClubId, status: "ACTIVE" },
          select: { id: true },
        });
        if (!opponent) {
          throw new ClubError("OPPONENT_CLUB_NOT_FOUND", "O clube desafiado não está ativo.", 404);
        }
        targetLeague = null; // desafio mirado não usa liga-alvo
      }
      return client.clubChallenge.create({
        data: {
          guildId: input.guildId,
          challengerClubId: input.challengerClubId,
          opponentClubId,
          targetLeague: /** @type {any} */ (targetLeague),
          note: input.note ?? null,
          scheduledAt: input.scheduledAt ?? null,
          createdByDiscordUserId: input.createdByDiscordUserId,
          channelId: input.channelId ?? null,
          expiresAt: input.expiresAt ?? null,
          status: "OPEN",
          createdAt: input.now,
        },
      });
    },

    /** Guarda o id da mensagem do painel do desafio (para editar/recuperar depois). Best-effort.
     * @param {{ id: string, messageId: string }} input */
    async setMessageId(input) {
      return client.clubChallenge.update({
        where: { id: input.id },
        data: { messageId: input.messageId },
      });
    },

    /** @param {string} id */
    findById(id) {
      return client.clubChallenge.findUnique({ where: { id } });
    },

    /** @param {string} messageId */
    findByMessageId(messageId) {
      return client.clubChallenge.findUnique({ where: { messageId } });
    },

    /**
     * Um clube aceita um desafio ABERTO. Para desafio mirado, `acceptingClubId` precisa ser o alvo.
     * Para desafio aberto a uma liga, o clube precisa estar naquela liga e ser diferente do desafiante.
     * @param {{ id: string, acceptingClubId: string, acceptedByDiscordUserId: string, now: Date }} input
     */
    async acceptChallenge(input) {
      return client.$transaction(
        async (transaction) => {
          const challenge = await lockChallenge(transaction, input.id);
          if (challenge.status !== "OPEN") {
            throw new ClubError("CHALLENGE_NOT_OPEN", "Este desafio não está mais aberto.", 409);
          }
          if (input.acceptingClubId === challenge.challengerClubId) {
            throw new ClubError("CHALLENGE_SELF", "O próprio clube não pode aceitar o desafio.", 409);
          }
          const accepting = await transaction.club.findFirst({
            where: { id: input.acceptingClubId, status: "ACTIVE" },
            select: { id: true, league: true },
          });
          if (!accepting) {
            throw new ClubError("ACCEPTING_CLUB_NOT_FOUND", "Seu clube não está ativo.", 404);
          }
          if (challenge.opponentClubId && challenge.opponentClubId !== input.acceptingClubId) {
            throw new ClubError(
              "CHALLENGE_NOT_TARGET",
              "Este desafio é direcionado a outro clube.",
              403,
            );
          }
          if (
            !challenge.opponentClubId &&
            challenge.targetLeague &&
            accepting.league !== challenge.targetLeague
          ) {
            throw new ClubError(
              "CHALLENGE_WRONG_LEAGUE",
              "Seu clube não está na liga desafiada.",
              403,
            );
          }
          return transaction.clubChallenge.update({
            where: { id: challenge.id },
            data: {
              status: "ACCEPTED",
              opponentClubId: input.acceptingClubId,
              acceptedByDiscordUserId: input.acceptedByDiscordUserId,
              acceptedAt: input.now,
              updatedAt: input.now,
            },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** Recusa um desafio ABERTO (só faz sentido em desafio mirado). @param {{ id: string, now: Date }} input */
    async declineChallenge(input) {
      return client.$transaction(
        async (transaction) => {
          const challenge = await lockChallenge(transaction, input.id);
          if (challenge.status !== "OPEN") {
            throw new ClubError("CHALLENGE_NOT_OPEN", "Este desafio não está mais aberto.", 409);
          }
          return transaction.clubChallenge.update({
            where: { id: challenge.id },
            data: { status: "DECLINED", cancelledAt: input.now, updatedAt: input.now },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** Cancela um desafio (aberto ou aceito) — pelo desafiante ou por expiração.
     * @param {{ id: string, now: Date }} input */
    async cancelChallenge(input) {
      return client.$transaction(
        async (transaction) => {
          const challenge = await lockChallenge(transaction, input.id);
          if (challenge.status === "PLAYED" || challenge.status === "CANCELLED" || challenge.status === "DECLINED") {
            throw new ClubError("CHALLENGE_TERMINAL", "Este desafio já foi encerrado.", 409);
          }
          return transaction.clubChallenge.update({
            where: { id: challenge.id },
            data: { status: "CANCELLED", cancelledAt: input.now, updatedAt: input.now },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Um lado reporta o placar (o desafio segue ACEITO, aguardando confirmação do outro lado). Guarda
     * o placar reportado, mas não decide vencedor ainda — isso acontece em confirmResult.
     * @param {{ id: string, reportedByDiscordUserId: string, reportedByClubId: string, challengerScore: number, opponentScore: number, now: Date }} input
     */
    async reportResult(input) {
      return client.$transaction(
        async (transaction) => {
          const challenge = await lockChallenge(transaction, input.id);
          if (challenge.status !== "ACCEPTED") {
            throw new ClubError("CHALLENGE_NOT_ACCEPTED", "O desafio precisa estar aceito para reportar.", 409);
          }
          // Só um lado reporta por vez: se já há um placar pendente de OUTRO clube, é preciso contestar
          // antes de reportar de novo (evita o outro lado sobrescrever/trocar quem confirma em corrida).
          if (
            challenge.reportChallengerScore !== null &&
            challenge.reportedByClubId &&
            challenge.reportedByClubId !== input.reportedByClubId
          ) {
            throw new ClubError(
              "CHALLENGE_ALREADY_REPORTED",
              "Já há um placar reportado aguardando confirmação. Conteste-o antes de reportar outro.",
              409,
            );
          }
          return transaction.clubChallenge.update({
            where: { id: challenge.id },
            data: {
              reportedByDiscordUserId: input.reportedByDiscordUserId,
              reportedByClubId: input.reportedByClubId,
              reportChallengerScore: input.challengerScore,
              reportOpponentScore: input.opponentScore,
              reportedAt: input.now,
              updatedAt: input.now,
            },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * O outro lado confirma o placar reportado: ACEITO → JOGADO. Grava placar final, calcula o vencedor
     * (empate = sem vencedor) e a data. @param {{ id: string, now: Date }} input
     */
    async confirmResult(input) {
      return client.$transaction(
        async (transaction) => {
          const challenge = await lockChallenge(transaction, input.id);
          if (challenge.status !== "ACCEPTED") {
            throw new ClubError("CHALLENGE_NOT_ACCEPTED", "O desafio não está aguardando confirmação.", 409);
          }
          if (challenge.reportChallengerScore === null || challenge.reportOpponentScore === null) {
            throw new ClubError("CHALLENGE_NO_REPORT", "Ainda não há um placar reportado.", 409);
          }
          const challengerScore = challenge.reportChallengerScore;
          const opponentScore = challenge.reportOpponentScore;
          const winnerClubId =
            challengerScore > opponentScore
              ? challenge.challengerClubId
              : opponentScore > challengerScore
                ? challenge.opponentClubId
                : null;
          // Item 4a (2.2.1): amistoso NÃO altera pontos de clube, mas aplica MMR aos jogadores
          // ESCALADOS — vencedores +FRIENDLY_MMR_DELTA, perdedores −. Escreve no LEDGER de MMR (igual
          // às filas): saldo antes/depois por jogador + idempotencyKey, para o histórico ficar
          // consistente. Empate (sem vencedor) não mexe no MMR.
          if (winnerClubId) {
            const challengerLineup = Array.isArray(challenge.challengerLineup)
              ? challenge.challengerLineup.filter((v) => typeof v === "string")
              : [];
            const opponentLineup = Array.isArray(challenge.opponentLineup)
              ? challenge.opponentLineup.filter((v) => typeof v === "string")
              : [];
            const winnerIds =
              winnerClubId === challenge.challengerClubId ? challengerLineup : opponentLineup;
            const loserIds =
              winnerClubId === challenge.challengerClubId ? opponentLineup : challengerLineup;
            const winnerSet = new Set(winnerIds);
            const allIds = [...new Set([...winnerIds, ...loserIds])];
            if (allIds.length > 0) {
              const profiles = await transaction.playerProfile.findMany({
                where: { discordUserId: { in: allIds } },
              });
              for (const profile of profiles) {
                const delta = winnerSet.has(profile.discordUserId)
                  ? FRIENDLY_MMR_DELTA
                  : -FRIENDLY_MMR_DELTA;
                const change = calculateAppliedMmrChange(profile.mmr, delta);
                await transaction.playerProfile.update({
                  where: { id: profile.id },
                  data: { mmr: change.balanceAfter },
                });
                await transaction.mmrLedgerEntry.create({
                  data: {
                    profileId: profile.id,
                    requestedAmount: change.requestedAmount,
                    appliedAmount: change.appliedAmount,
                    balanceBefore: change.balanceBefore,
                    balanceAfter: change.balanceAfter,
                    reason: "MATCH_RESULT",
                    sourceType: "challenge",
                    sourceId: challenge.id,
                    idempotencyKey: `challenge:${challenge.id}:${profile.id}`,
                    createdAt: input.now,
                  },
                });
              }
            }
          }
          return transaction.clubChallenge.update({
            where: { id: challenge.id },
            data: {
              status: "PLAYED",
              challengerScore,
              opponentScore,
              winnerClubId,
              playedAt: input.now,
              updatedAt: input.now,
            },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /** Grava a escalação (quem jogou) de um lado do amistoso (item 4a). O MMR é aplicado em
     * confirmResult a partir destas listas. @param {{ id: string, side: "challenger" | "opponent",
     * discordUserIds: string[], now: Date }} input */
    async setLineup(input) {
      const field = input.side === "opponent" ? "opponentLineup" : "challengerLineup";
      return client.clubChallenge.update({
        where: { id: input.id },
        data: { [field]: input.discordUserIds },
      });
    },

    /** Contesta o placar reportado: limpa o report e mantém ACEITO para novo reporte.
     * @param {{ id: string, now: Date }} input */
    async contestResult(input) {
      return client.$transaction(
        async (transaction) => {
          const challenge = await lockChallenge(transaction, input.id);
          if (challenge.status !== "ACCEPTED") {
            throw new ClubError("CHALLENGE_NOT_ACCEPTED", "O desafio não está aguardando confirmação.", 409);
          }
          return transaction.clubChallenge.update({
            where: { id: challenge.id },
            data: {
              reportedByDiscordUserId: null,
              reportedByClubId: null,
              reportChallengerScore: null,
              reportOpponentScore: null,
              reportedAt: null,
              updatedAt: input.now,
            },
          });
        },
        { isolationLevel: "Serializable" },
      );
    },

    /**
     * Desafios JOGADOS de que um clube participou (mandante ou visitante), dos mais recentes para os
     * mais antigos. Usado pelo histórico de partidas do clube no site. @param {string} clubId
     * @param {{ limit?: number }} [options]
     */
    listTerminalForClub(clubId, options = {}) {
      return client.clubChallenge.findMany({
        where: { status: "PLAYED", OR: [{ challengerClubId: clubId }, { opponentClubId: clubId }] },
        orderBy: [{ playedAt: "desc" }, { createdAt: "desc" }],
        ...(options.limit ? { take: options.limit } : {}),
      });
    },

    /** Desafios abertos/aceitos de um servidor (recuperação e listagem). @param {string} guildId */
    listActiveForGuild(guildId) {
      return client.clubChallenge.findMany({
        where: { guildId, status: { in: ["OPEN", "ACCEPTED"] } },
        orderBy: { createdAt: "desc" },
      });
    },

    /** Resolve nome/cor/liga dos clubes por id (a chave guarda ids sem FK). @param {string[]} clubIds */
    async getClubsByIds(clubIds) {
      const ids = [...new Set(clubIds.filter(Boolean))];
      if (ids.length === 0) return new Map();
      const clubs = await client.club.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, colorHex: true, crestUrl: true, country: true, league: true },
      });
      return new Map(clubs.map((club) => [club.id, club]));
    },

    /** Expira desafios ABERTOS vencidos (rede de segurança; o canal também tem botões de cancelar).
     * @param {{ now: Date }} input */
    async expireOpenChallenges(input) {
      return client.clubChallenge.updateMany({
        where: { status: "OPEN", expiresAt: { not: null, lte: input.now } },
        data: { status: "CANCELLED", cancelledAt: input.now },
      });
    },
  });
}

export { TERMINAL_CHALLENGE_STATES };
