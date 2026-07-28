import {
  ClubError,
  getClubDraftDeadline,
  normalizeClubColor,
  normalizeClubCountry,
  normalizeClubName,
  normalizeCrestUrl,
  validateClubInvitees,
} from "./domain.js";

/**
 * @typedef {{
 *   beginCreationDraft(input: Record<string, unknown>): Promise<any>,
 *   setCreationDetails(input: Record<string, unknown>): Promise<any>,
 *   setCreationCountry(input: Record<string, unknown>): Promise<any>,
 *   cancelCreationRequest(input: Record<string, unknown>): Promise<any>,
 *   setCreationMembers(input: Record<string, unknown>): Promise<any>,
 *   openCreationConsent(input: Record<string, unknown>): Promise<any>,
 *   respondCreationConsent(input: Record<string, unknown>): Promise<any>,
 *   rejectCreationRequest(input: Record<string, unknown>): Promise<any>,
 *   approveCreationRequest(input: Record<string, unknown>): Promise<any>,
 *   getCreationRequest(requestId: string): Promise<any>,
 *   findCreationRequestByThreadId(threadId: string): Promise<any>,
 *   expireCreationRequests(input: { now: Date }): Promise<any[]>,
 *   listAwaitingConsentRequests(): Promise<any[]>,
 *   saveInvitationDelivery(input: Record<string, unknown>): Promise<any>,
 *   listPendingAdminRequests(): Promise<any[]>,
 *   saveAdminMessage(input: Record<string, unknown>): Promise<any>,
 *   listProvisioningClubs(): Promise<any[]>,
 *   saveProvisioningResource(input: Record<string, unknown>): Promise<any>,
 *   completeProvisioning(input: Record<string, unknown>): Promise<any>,
 *   recordProvisioningFailure(input: Record<string, unknown>): Promise<any>,
 *   listActiveClubs(): Promise<any[]>,
 *   findActiveClubById(clubId: string): Promise<any>,
 *   findActiveClubByTextChannelId(discordTextChannelId: string): Promise<any>,
 *   beginDissolution(input: Record<string, unknown>): Promise<any>,
 *   listDissolvingClubs(): Promise<any[]>,
 *   completeDissolution(input: Record<string, unknown>): Promise<any>,
 *   leaveClub(input: Record<string, unknown>): Promise<any>,
 *   proposeBoardRemoval(input: Record<string, unknown>): Promise<any>,
 *   castBoardRemovalVote(input: Record<string, unknown>): Promise<any>,
 *   expireBoardRemovalCases(input: { now: Date }): Promise<any[]>,
 *   proposeDirectorSubstitution(input: Record<string, unknown>): Promise<any>,
 *   acceptDirectorSubstitution(input: Record<string, unknown>): Promise<any>,
 *   declineDirectorSubstitution(input: Record<string, unknown>): Promise<any>,
 *   nominateForDirectorVacancy(input: Record<string, unknown>): Promise<any>,
 *   getLeadershipCase(caseId: string): Promise<any>,
 *   getBoardRemovalCase(caseId: string): Promise<any>,
 *   findPendingLeadershipCase(clubId: string, type: string, options?: { mandatory?: boolean }): Promise<any>,
 *   declineFounderSuccessionNominee(input: Record<string, unknown>): Promise<any>,
 *   processClubMemberDeparture(input: Record<string, unknown>): Promise<any>,
 *   listOrphanedDepartedMemberships(): Promise<any[]>,
 *   proposeFounderSuccessionNominee(input: Record<string, unknown>): Promise<any>,
 *   acceptFounderSuccession(input: Record<string, unknown>): Promise<any>,
 *   transferFounder(input: Record<string, unknown>): Promise<any>,
 *   sweepClubRegularization(input: { now: Date }): Promise<any[]>,
 *   findActiveMembershipProfileId(discordUserId: string): Promise<string | null>,
 * }} ClubRepository
 */

/**
 * @param {unknown} value
 * @param {string} field
 * @param {number} [maximumLength]
 */
function requiredText(value, field, maximumLength = 120) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ClubError("INVALID_INPUT", `${field} é obrigatório.`);
  }
  return value.trim().slice(0, maximumLength);
}

/** @param {unknown} value @param {string} field */
function discordId(value, field) {
  const result = requiredText(value, field, 32);
  if (!/^\d{1,32}$/.test(result)) {
    throw new ClubError("INVALID_INPUT", `${field} precisa ser um ID do Discord.`);
  }
  return result;
}

/** @param {unknown} value */
function requestId(value) {
  return requiredText(value, "requestId", 64);
}

/**
 * @param {{ repository: ClubRepository, clock?: () => Date }} dependencies
 */
export function createClubService({ repository, clock = () => new Date() }) {
  return Object.freeze({
    /**
     * Escudo do clube por URL (item 3c, v2.2.1). Só o fundador do clube ativo define; a URL é
     * validada no domínio (https, ≤400 chars) e `null`/vazio remove o escudo.
     * @param {{ actorDiscordUserId: string, crestUrl: unknown }} input
     */
    setCrest(input) {
      return repository.setCrestForFounder({
        actorDiscordUserId: discordId(input.actorDiscordUserId, "actorDiscordUserId"),
        crestUrl: normalizeCrestUrl(input.crestUrl),
        now: clock(),
      });
    },

    /** Ajuste manual de pontos de clube pelo admin (item 17). @param {{ clubId: string, amount: number,
     * actorDiscordId?: string }} input */
    adjustClubPoints(input) {
      const amount = Number(input.amount);
      if (!Number.isInteger(amount) || amount === 0) {
        throw new Error("A variação de pontos precisa ser um número inteiro diferente de zero.");
      }
      const clubId = String(input.clubId ?? "").trim();
      if (!clubId) throw new Error("clubId é obrigatório.");
      return repository.adjustClubPoints({
        clubId,
        amount,
        actorDiscordId: input.actorDiscordId ?? null,
        now: clock(),
      });
    },

    /** @param {{ guildId: string, threadId: string, founderDiscordUserId: string, idempotencyKey: string }} input */
    beginCreation(input) {
      const now = clock();
      return repository.beginCreationDraft({
        guildId: discordId(input.guildId, "guildId"),
        threadId: discordId(input.threadId, "threadId"),
        founderDiscordUserId: discordId(input.founderDiscordUserId, "founderDiscordUserId"),
        idempotencyKey: requiredText(input.idempotencyKey, "idempotencyKey"),
        draftExpiresAt: getClubDraftDeadline(now),
        now,
      });
    },

    /** @param {{ requestId: string, actorDiscordUserId: string, name: string, color: string }} input */
    setCreationDetails(input) {
      const clubName = normalizeClubName(input.name);
      return repository.setCreationDetails({
        requestId: requestId(input.requestId),
        actorDiscordUserId: discordId(input.actorDiscordUserId, "actorDiscordUserId"),
        ...clubName,
        colorHex: normalizeClubColor(input.color),
        now: clock(),
      });
    },

    /**
     * País do clube (2.0.0): escolhido logo após nome/cor, antes de selecionar os membros. Guarda só
     * o código validado; não muda o status do pedido (é um passo intermediário do mesmo estágio).
     * @param {{ requestId: string, actorDiscordUserId: string, country: string }} input
     */
    setCreationCountry(input) {
      return repository.setCreationCountry({
        requestId: requestId(input.requestId),
        actorDiscordUserId: discordId(input.actorDiscordUserId, "actorDiscordUserId"),
        country: normalizeClubCountry(input.country),
        now: clock(),
      });
    },

    /** @param {{ requestId: string, actorDiscordUserId: string }} input */
    cancelCreation(input) {
      return repository.cancelCreationRequest({
        requestId: requestId(input.requestId),
        actorDiscordUserId: discordId(input.actorDiscordUserId, "actorDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ requestId: string, actorDiscordUserId: string, memberDiscordUserIds: string[] }} input */
    setCreationMembers(input) {
      const actorDiscordUserId = discordId(input.actorDiscordUserId, "actorDiscordUserId");
      if (!Array.isArray(input.memberDiscordUserIds)) {
        throw new ClubError("INVALID_CLUB_MEMBERS", "Selecione quatro jogadores.");
      }
      const members = input.memberDiscordUserIds.map((value) =>
        discordId(value, "memberDiscordUserId"),
      );
      validateClubInvitees(actorDiscordUserId, members);
      return repository.setCreationMembers({
        requestId: requestId(input.requestId),
        actorDiscordUserId,
        memberDiscordUserIds: members,
        now: clock(),
      });
    },

    /** @param {{ requestId: string, actorDiscordUserId: string, directorDiscordUserIds: string[] }} input */
    openCreationConsent(input) {
      if (!Array.isArray(input.directorDiscordUserIds)) {
        throw new ClubError("INVALID_CLUB_DIRECTORS", "Selecione dois diretores.");
      }
      const directors = input.directorDiscordUserIds.map((value) =>
        discordId(value, "directorDiscordUserId"),
      );
      if (directors.length !== 2 || new Set(directors).size !== 2) {
        throw new ClubError("INVALID_CLUB_DIRECTORS", "Selecione exatamente dois diretores.");
      }
      const now = clock();
      return repository.openCreationConsent({
        requestId: requestId(input.requestId),
        actorDiscordUserId: discordId(input.actorDiscordUserId, "actorDiscordUserId"),
        directorDiscordUserIds: directors,
        // Item (2.2.1): o consentimento NÃO expira por tempo. O tópico de criação fica aberto até
        // alguém recusar o convite ou o criador cancelar (ou todos aceitarem). Sem prazo aqui.
        consentExpiresAt: null,
        now,
      });
    },

    /** @param {{ requestId: string, discordUserId: string, accepted: boolean }} input */
    respondToCreation(input) {
      if (typeof input.accepted !== "boolean") {
        throw new ClubError("INVALID_CONSENT", "A resposta do convite é inválida.");
      }
      return repository.respondCreationConsent({
        requestId: requestId(input.requestId),
        discordUserId: discordId(input.discordUserId, "discordUserId"),
        accepted: input.accepted,
        now: clock(),
      });
    },

    /** @param {{ requestId: string, adminDiscordUserId: string, reason: string }} input */
    rejectCreation(input) {
      return repository.rejectCreationRequest({
        requestId: requestId(input.requestId),
        adminDiscordUserId: discordId(input.adminDiscordUserId, "adminDiscordUserId"),
        reason: requiredText(input.reason, "reason", 500),
        now: clock(),
      });
    },

    /**
     * @param {{ requestId: string, adminDiscordUserId: string, originLanguage: "ENGLISH" | "PORTUGUESE_SPANISH" }} input
     */
    approveCreation(input) {
      if (input.originLanguage !== "ENGLISH" && input.originLanguage !== "PORTUGUESE_SPANISH") {
        throw new ClubError("INVALID_CLUB_ORIGIN_LANGUAGE", "Origem de idioma do clube inválida.");
      }
      return repository.approveCreationRequest({
        requestId: requestId(input.requestId),
        adminDiscordUserId: discordId(input.adminDiscordUserId, "adminDiscordUserId"),
        originLanguage: input.originLanguage,
        now: clock(),
      });
    },

    /** @param {string} id */
    getCreationRequest(id) {
      return repository.getCreationRequest(requestId(id));
    },

    /** @param {string} id */
    findCreationByThread(id) {
      return repository.findCreationRequestByThreadId(discordId(id, "threadId"));
    },

    expireCreationRequests() {
      return repository.expireCreationRequests({ now: clock() });
    },

    listAwaitingConsentRequests() {
      return repository.listAwaitingConsentRequests();
    },

    /** @param {{ invitationId: string, channelId: string, messageId: string }} input */
    saveInvitationDelivery(input) {
      return repository.saveInvitationDelivery({
        invitationId: requiredText(input.invitationId, "invitationId", 64),
        channelId: discordId(input.channelId, "channelId"),
        messageId: discordId(input.messageId, "messageId"),
        now: clock(),
      });
    },

    listPendingAdminRequests() {
      return repository.listPendingAdminRequests();
    },

    /** @param {{ requestId: string, adminMessageId: string }} input */
    saveAdminMessage(input) {
      return repository.saveAdminMessage({
        requestId: requestId(input.requestId),
        adminMessageId: discordId(input.adminMessageId, "adminMessageId"),
        now: clock(),
      });
    },

    listProvisioningClubs() {
      return repository.listProvisioningClubs();
    },

    /** @param {{ clubId: string, resource: string, discordId: string }} input */
    saveProvisioningResource(input) {
      const allowedResources = new Set([
        "discordRoleId",
        "discordCategoryId",
        "discordTextChannelId",
        "discordVoiceChannelId",
      ]);
      if (!allowedResources.has(input.resource)) {
        throw new ClubError("INVALID_PROVISIONING_RESOURCE", "Recurso de clube inválido.");
      }
      return repository.saveProvisioningResource({
        clubId: requiredText(input.clubId, "clubId", 64),
        resource: input.resource,
        discordId: discordId(input.discordId, "discordId"),
        now: clock(),
      });
    },

    /** @param {{ clubId: string }} input */
    completeProvisioning(input) {
      return repository.completeProvisioning({
        clubId: requiredText(input.clubId, "clubId", 64),
        now: clock(),
      });
    },

    /** @param {{ clubId: string, errorMessage: string }} input */
    recordProvisioningFailure(input) {
      return repository.recordProvisioningFailure({
        clubId: requiredText(input.clubId, "clubId", 64),
        errorMessage: requiredText(input.errorMessage, "errorMessage", 500),
        now: clock(),
      });
    },

    listClubs() {
      return repository.listActiveClubs();
    },

    /** @param {string} id */
    getClub(id) {
      return repository.findActiveClubById(requiredText(id, "clubId", 64));
    },

    /** @param {string} channelId */
    getClubByTextChannelId(channelId) {
      return repository.findActiveClubByTextChannelId(discordId(channelId, "channelId"));
    },

    /** @param {string} discordUserId */
    getClubByMemberDiscordUserId(discordUserId) {
      return repository.findActiveClubByMemberDiscordUserId(
        discordId(discordUserId, "discordUserId"),
      );
    },

    /** @param {{ clubId: string, actorDiscordUserId: string }} input */
    beginDissolution(input) {
      return repository.beginDissolution({
        clubId: requiredText(input.clubId, "clubId", 64),
        actorDiscordUserId: discordId(input.actorDiscordUserId, "actorDiscordUserId"),
        now: clock(),
      });
    },

    listDissolvingClubs() {
      return repository.listDissolvingClubs();
    },

    /** @param {{ clubId: string }} input */
    completeDissolution(input) {
      return repository.completeDissolution({
        clubId: requiredText(input.clubId, "clubId", 64),
        now: clock(),
      });
    },

    /** @param {{ clubId: string, actorDiscordUserId: string }} input */
    leaveClub(input) {
      return repository.leaveClub({
        clubId: requiredText(input.clubId, "clubId", 64),
        actorDiscordUserId: discordId(input.actorDiscordUserId, "actorDiscordUserId"),
        now: clock(),
      });
    },

    /**
     * Transferência voluntária e imediata da fundação, iniciada pelo próprio fundador ativo (sem
     * precisar sair do servidor nem dissolver o clube). Ver `transferFounder` no repositório para
     * as regras de como a Diretoria se ajusta.
     * @param {{ clubId: string, actorDiscordUserId: string, nomineeDiscordUserId: string }} input
     */
    transferFounder(input) {
      return repository.transferFounder({
        clubId: requiredText(input.clubId, "clubId", 64),
        actorDiscordUserId: discordId(input.actorDiscordUserId, "actorDiscordUserId"),
        nomineeDiscordUserId: discordId(input.nomineeDiscordUserId, "nomineeDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ clubId: string, proposerDiscordUserId: string, targetDiscordUserId: string, reason: string }} input */
    proposeBoardRemoval(input) {
      return repository.proposeBoardRemoval({
        clubId: requiredText(input.clubId, "clubId", 64),
        proposerDiscordUserId: discordId(input.proposerDiscordUserId, "proposerDiscordUserId"),
        targetDiscordUserId: discordId(input.targetDiscordUserId, "targetDiscordUserId"),
        reason: requiredText(input.reason, "reason", 500),
        now: clock(),
      });
    },

    /** @param {{ caseId: string, voterDiscordUserId: string, decision: "REMOVE" | "KEEP" }} input */
    castBoardRemovalVote(input) {
      if (input.decision !== "REMOVE" && input.decision !== "KEEP") {
        throw new ClubError("INVALID_INPUT", "Voto inválido.");
      }
      return repository.castBoardRemovalVote({
        caseId: requiredText(input.caseId, "caseId", 64),
        voterDiscordUserId: discordId(input.voterDiscordUserId, "voterDiscordUserId"),
        decision: input.decision,
        now: clock(),
      });
    },

    expireBoardRemovalCases() {
      return repository.expireBoardRemovalCases({ now: clock() });
    },

    /** @param {{ clubId: string, founderDiscordUserId: string, currentDirectorDiscordUserId: string, nomineeDiscordUserId: string }} input */
    proposeDirectorSubstitution(input) {
      return repository.proposeDirectorSubstitution({
        clubId: requiredText(input.clubId, "clubId", 64),
        founderDiscordUserId: discordId(input.founderDiscordUserId, "founderDiscordUserId"),
        currentDirectorDiscordUserId: discordId(
          input.currentDirectorDiscordUserId,
          "currentDirectorDiscordUserId",
        ),
        nomineeDiscordUserId: discordId(input.nomineeDiscordUserId, "nomineeDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ caseId: string, nomineeDiscordUserId: string }} input */
    acceptDirectorSubstitution(input) {
      return repository.acceptDirectorSubstitution({
        caseId: requiredText(input.caseId, "caseId", 64),
        nomineeDiscordUserId: discordId(input.nomineeDiscordUserId, "nomineeDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ caseId: string, nomineeDiscordUserId: string }} input */
    declineDirectorSubstitution(input) {
      return repository.declineDirectorSubstitution({
        caseId: requiredText(input.caseId, "caseId", 64),
        nomineeDiscordUserId: discordId(input.nomineeDiscordUserId, "nomineeDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ caseId: string, founderDiscordUserId: string, nomineeDiscordUserId: string }} input */
    nominateForDirectorVacancy(input) {
      return repository.nominateForDirectorVacancy({
        caseId: requiredText(input.caseId, "caseId", 64),
        founderDiscordUserId: discordId(input.founderDiscordUserId, "founderDiscordUserId"),
        nomineeDiscordUserId: discordId(input.nomineeDiscordUserId, "nomineeDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {string} caseId */
    getLeadershipCase(caseId) {
      return repository.getLeadershipCase(requiredText(caseId, "caseId", 64));
    },

    /** @param {string} caseId */
    getBoardRemovalCase(caseId) {
      return repository.getBoardRemovalCase(requiredText(caseId, "caseId", 64));
    },

    /**
     * @param {string} clubId
     * @param {"DIRECTOR_SUBSTITUTION" | "FOUNDER_SUCCESSION"} type
     * @param {{ mandatory?: boolean }} [options]
     */
    findPendingLeadershipCase(clubId, type, options) {
      return repository.findPendingLeadershipCase(
        requiredText(clubId, "clubId", 64),
        type,
        options,
      );
    },

    /** @param {{ caseId: string, nomineeDiscordUserId: string }} input */
    declineFounderSuccessionNominee(input) {
      return repository.declineFounderSuccessionNominee({
        caseId: requiredText(input.caseId, "caseId", 64),
        nomineeDiscordUserId: discordId(input.nomineeDiscordUserId, "nomineeDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ profileId: string }} input */
    processClubMemberDeparture(input) {
      return repository.processClubMemberDeparture({
        profileId: requiredText(input.profileId, "profileId", 64),
        now: clock(),
      });
    },

    listOrphanedDepartedMemberships() {
      return repository.listOrphanedDepartedMemberships();
    },

    /** @param {{ caseId: string, directorDiscordUserId: string, nomineeDiscordUserId: string }} input */
    proposeFounderSuccessionNominee(input) {
      return repository.proposeFounderSuccessionNominee({
        caseId: requiredText(input.caseId, "caseId", 64),
        directorDiscordUserId: discordId(input.directorDiscordUserId, "directorDiscordUserId"),
        nomineeDiscordUserId: discordId(input.nomineeDiscordUserId, "nomineeDiscordUserId"),
        now: clock(),
      });
    },

    /** @param {{ caseId: string, nomineeDiscordUserId: string }} input */
    acceptFounderSuccession(input) {
      return repository.acceptFounderSuccession({
        caseId: requiredText(input.caseId, "caseId", 64),
        nomineeDiscordUserId: discordId(input.nomineeDiscordUserId, "nomineeDiscordUserId"),
        now: clock(),
      });
    },

    sweepClubRegularization() {
      return repository.sweepClubRegularization({ now: clock() });
    },

    /** @param {string} discordUserId */
    findActiveMembershipProfileId(discordUserId) {
      return repository.findActiveMembershipProfileId(
        discordId(discordUserId, "discordUserId"),
      );
    },
  });
}
