import { ClubError } from "./domain.js";

const VALID_POSITIONS = /** @type {const} */ ([
  "GOALKEEPER",
  "DEFENDER",
  "MIDFIELDER",
  "FORWARD",
]);
const VALID_VOTE_DECISIONS = /** @type {const} */ (["APPROVE", "REJECT"]);

/** @param {unknown} value @param {string} field @param {number} [maximumLength] */
function requiredText(value, field, maximumLength = 500) {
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

/** @param {unknown} value @param {string} field */
function id(value, field) {
  return requiredText(value, field, 64);
}

/** @param {unknown} value */
function position(value) {
  if (!VALID_POSITIONS.includes(/** @type {any} */ (value))) {
    throw new ClubError("INVALID_INPUT", "Posição inválida.");
  }
  return value;
}

/** @param {unknown} value */
function voteDecision(value) {
  if (!VALID_VOTE_DECISIONS.includes(/** @type {any} */ (value))) {
    throw new ClubError("INVALID_INPUT", "Decisão de voto inválida.");
  }
  return value;
}

/**
 * @typedef {{
 *   beginCandidacy(input: Record<string, unknown>): Promise<any>,
 *   selectClub(input: Record<string, unknown>): Promise<any>,
 *   selectPosition(input: Record<string, unknown>): Promise<any>,
 *   attachPrivatePanelThread(input: Record<string, unknown>): Promise<any>,
 *   attachRequiredLeadershipCase(input: Record<string, unknown>): Promise<any>,
 *   castVote(input: Record<string, unknown>): Promise<any>,
 *   signContract(input: Record<string, unknown>): Promise<any>,
 *   cancelCandidacy(input: Record<string, unknown>): Promise<any>,
 *   expireSignatureWindows(input: Record<string, unknown>): Promise<any>,
 *   getCandidacy(candidacyId: string): Promise<any>,
 *   findCandidacyByThreadId(threadId: string): Promise<any>,
 *   findCandidacyByPrivatePanelThreadId(threadId: string): Promise<any>,
 *   findActiveCandidacyForProfile(profileId: string): Promise<any>,
 * }} HiringRepository
 */

/**
 * @param {{ repository: HiringRepository, clock?: () => Date }} dependencies
 */
export function createHiringService({ repository, clock = () => new Date() }) {
  return Object.freeze({
    /** @param {{ guildId: string, threadId: string, candidateDiscordUserId: string, idempotencyKey: string }} input */
    beginCandidacy(input) {
      return repository.beginCandidacy({
        guildId: discordId(input.guildId, "guildId"),
        threadId: discordId(input.threadId, "threadId"),
        candidateDiscordUserId: discordId(input.candidateDiscordUserId, "candidateDiscordUserId"),
        idempotencyKey: id(input.idempotencyKey, "idempotencyKey"),
        now: clock(),
      });
    },

    /** @param {{ candidacyId: string, destinationClubId: string }} input */
    selectClub(input) {
      return repository.selectClub({
        candidacyId: id(input.candidacyId, "candidacyId"),
        destinationClubId: id(input.destinationClubId, "destinationClubId"),
        now: clock(),
      });
    },

    /** @param {{ candidacyId: string, position: string }} input */
    selectPosition(input) {
      return repository.selectPosition({
        candidacyId: id(input.candidacyId, "candidacyId"),
        position: position(input.position),
        now: clock(),
      });
    },

    /** @param {{ candidacyId: string, privatePanelThreadId: string }} input */
    attachPrivatePanelThread(input) {
      return repository.attachPrivatePanelThread({
        candidacyId: id(input.candidacyId, "candidacyId"),
        privatePanelThreadId: discordId(input.privatePanelThreadId, "privatePanelThreadId"),
        now: clock(),
      });
    },

    /** @param {{ candidacyId: string, requiredLeadershipCaseId: string }} input */
    attachRequiredLeadershipCase(input) {
      return repository.attachRequiredLeadershipCase({
        candidacyId: id(input.candidacyId, "candidacyId"),
        requiredLeadershipCaseId: id(input.requiredLeadershipCaseId, "requiredLeadershipCaseId"),
        now: clock(),
      });
    },

    /** @param {{ candidacyId: string, directorProfileId: string, decision: string }} input */
    castVote(input) {
      return repository.castVote({
        candidacyId: id(input.candidacyId, "candidacyId"),
        directorProfileId: id(input.directorProfileId, "directorProfileId"),
        decision: voteDecision(input.decision),
        now: clock(),
      });
    },

    /** @param {{ candidacyId: string }} input */
    signContract(input) {
      return repository.signContract({
        candidacyId: id(input.candidacyId, "candidacyId"),
        now: clock(),
      });
    },

    /** @param {{ candidacyId: string, reason: string }} input */
    cancelCandidacy(input) {
      return repository.cancelCandidacy({
        candidacyId: id(input.candidacyId, "candidacyId"),
        reason: requiredText(input.reason, "reason", 500),
        now: clock(),
      });
    },

    expireSignatureWindows() {
      return repository.expireSignatureWindows({ now: clock() });
    },

    /** @param {string} candidacyId */
    getCandidacy(candidacyId) {
      return repository.getCandidacy(id(candidacyId, "candidacyId"));
    },

    /** Candidaturas em AWAITING_DECISION ainda sem o painel privado dos diretores (ex.: abertas pelo
     * site). A recuperação do bot cria o painel para elas. */
    listCandidaciesAwaitingPanel() {
      return repository.listCandidaciesAwaitingPanel();
    },

    /** @param {string} threadId */
    findCandidacyByThreadId(threadId) {
      return repository.findCandidacyByThreadId(discordId(threadId, "threadId"));
    },

    /** @param {string} threadId */
    findCandidacyByPrivatePanelThreadId(threadId) {
      return repository.findCandidacyByPrivatePanelThreadId(discordId(threadId, "threadId"));
    },

    /** @param {string} profileId */
    findActiveCandidacyForProfile(profileId) {
      return repository.findActiveCandidacyForProfile(id(profileId, "profileId"));
    },
  });
}
