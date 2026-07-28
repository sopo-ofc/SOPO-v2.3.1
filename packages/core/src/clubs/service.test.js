import { describe, expect, it, vi } from "vitest";
import { createClubService } from "./service.js";

function repositoryMock() {
  return {
    beginCreationDraft: vi.fn(async (input) => input),
    setCreationDetails: vi.fn(async (input) => input),
    setCreationMembers: vi.fn(async (input) => input),
    openCreationConsent: vi.fn(async (input) => input),
    respondCreationConsent: vi.fn(async (input) => input),
    rejectCreationRequest: vi.fn(async (input) => input),
    approveCreationRequest: vi.fn(async (input) => input),
    getCreationRequest: vi.fn(async () => null),
    findCreationRequestByThreadId: vi.fn(async () => null),
    expireCreationRequests: vi.fn(async () => []),
    listAwaitingConsentRequests: vi.fn(async () => []),
    saveInvitationDelivery: vi.fn(async (input) => input),
    listPendingAdminRequests: vi.fn(async () => []),
    saveAdminMessage: vi.fn(async (input) => input),
    listProvisioningClubs: vi.fn(async () => []),
    saveProvisioningResource: vi.fn(async (input) => input),
    completeProvisioning: vi.fn(async (input) => input),
    recordProvisioningFailure: vi.fn(async (input) => input),
    listActiveClubs: vi.fn(async () => []),
    findActiveClubById: vi.fn(async () => null),
    findActiveClubByTextChannelId: vi.fn(async () => null),
    beginDissolution: vi.fn(async (input) => input),
    listDissolvingClubs: vi.fn(async () => []),
    completeDissolution: vi.fn(async (input) => input),
    leaveClub: vi.fn(async (input) => input),
    proposeBoardRemoval: vi.fn(async (input) => input),
    castBoardRemovalVote: vi.fn(async (input) => input),
    expireBoardRemovalCases: vi.fn(async () => []),
    proposeDirectorSubstitution: vi.fn(async (input) => input),
    acceptDirectorSubstitution: vi.fn(async (input) => input),
    declineDirectorSubstitution: vi.fn(async (input) => input),
    nominateForDirectorVacancy: vi.fn(async (input) => input),
    getLeadershipCase: vi.fn(async () => null),
    getBoardRemovalCase: vi.fn(async () => null),
    findPendingLeadershipCase: vi.fn(async () => null),
    declineFounderSuccessionNominee: vi.fn(async (input) => input),
    processClubMemberDeparture: vi.fn(async (input) => input),
    listOrphanedDepartedMemberships: vi.fn(async () => []),
    proposeFounderSuccessionNominee: vi.fn(async (input) => input),
    acceptFounderSuccession: vi.fn(async (input) => input),
    transferFounder: vi.fn(async (input) => input),
    sweepClubRegularization: vi.fn(async () => []),
    findActiveMembershipProfileId: vi.fn(async () => null),
  };
}

describe("serviço de clubes", () => {
  it("abre um rascunho persistente com vencimento em cinco minutos", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-22T12:00:00.000Z");
    const service = createClubService({
      repository,
      clock: () => now,
    });
    await service.beginCreation({
      guildId: "100",
      threadId: "200",
      founderDiscordUserId: "300",
      idempotencyKey: "thread:200",
    });
    expect(repository.beginCreationDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        guildId: "100",
        threadId: "200",
        founderDiscordUserId: "300",
        draftExpiresAt: new Date("2026-07-22T12:05:00.000Z"),
      }),
    );
  });

  it("normaliza nome e cor antes de persistir", async () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    await service.setCreationDetails({
      requestId: "request-1",
      actorDiscordUserId: "300",
      name: "  Fênix   FC ",
      color: "azul",
    });
    expect(repository.setCreationDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Fênix FC",
        normalizedName: "fênix fc",
        colorHex: "#2986CC",
      }),
    );
  });

  it("rejeita jogadores repetidos antes de acessar o banco", () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    expect(() =>
      service.setCreationMembers({
        requestId: "request-1",
        actorDiscordUserId: "300",
        memberDiscordUserIds: ["301", "301", "302", "303"],
      }),
    ).toThrow(/quatro jogadores diferentes/);
    expect(repository.setCreationMembers).not.toHaveBeenCalled();
  });

  it("abre o consentimento sem prazo (fica até recusa ou cancelamento)", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-22T12:00:00.000Z");
    const service = createClubService({ repository, clock: () => now });
    await service.openCreationConsent({
      requestId: "request-1",
      actorDiscordUserId: "300",
      directorDiscordUserIds: ["301", "302"],
    });
    expect(repository.openCreationConsent).toHaveBeenCalledWith(
      expect.objectContaining({ consentExpiresAt: null }),
    );
  });

  it("aceita somente os quatro recursos previstos no provisionamento", () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    expect(() =>
      service.saveProvisioningResource({
        clubId: "club-1",
        resource: "unknownResource",
        discordId: "500",
      }),
    ).toThrow(/Recurso de clube inválido/);
  });

  it("encaminha o pedido de dissolução com o autor e a hora atuais", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-23T12:00:00.000Z");
    const service = createClubService({ repository, clock: () => now });
    await service.beginDissolution({ clubId: "club-1", actorDiscordUserId: "300" });
    expect(repository.beginDissolution).toHaveBeenCalledWith({
      clubId: "club-1",
      actorDiscordUserId: "300",
      now,
    });
  });

  it("rejeita um autor de dissolução sem formato de ID do Discord", () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    expect(() =>
      service.beginDissolution({ clubId: "club-1", actorDiscordUserId: "não é um id" }),
    ).toThrow(/ID do Discord/);
    expect(repository.beginDissolution).not.toHaveBeenCalled();
  });

  it("busca o clube ativo pelo canal de texto", async () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    await service.getClubByTextChannelId("900");
    expect(repository.findActiveClubByTextChannelId).toHaveBeenCalledWith("900");
  });

  it("encaminha a saída voluntária com o autor e a hora atuais", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-23T12:00:00.000Z");
    const service = createClubService({ repository, clock: () => now });
    await service.leaveClub({ clubId: "club-1", actorDiscordUserId: "300" });
    expect(repository.leaveClub).toHaveBeenCalledWith({
      clubId: "club-1",
      actorDiscordUserId: "300",
      now,
    });
  });

  it("encaminha a transferência de fundação com o autor, o indicado e a hora atuais", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-23T12:00:00.000Z");
    const service = createClubService({ repository, clock: () => now });
    await service.transferFounder({
      clubId: "club-1",
      actorDiscordUserId: "100",
      nomineeDiscordUserId: "101",
    });
    expect(repository.transferFounder).toHaveBeenCalledWith({
      clubId: "club-1",
      actorDiscordUserId: "100",
      nomineeDiscordUserId: "101",
      now,
    });
  });

  it("exige um motivo antes de propor a remoção de um jogador", () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    expect(() =>
      service.proposeBoardRemoval({
        clubId: "club-1",
        proposerDiscordUserId: "300",
        targetDiscordUserId: "301",
        reason: "   ",
      }),
    ).toThrow(/reason é obrigatório/);
    expect(repository.proposeBoardRemoval).not.toHaveBeenCalled();
  });

  it("rejeita um voto de remoção fora de REMOVE ou KEEP", () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    expect(() =>
      service.castBoardRemovalVote({
        caseId: "case-1",
        voterDiscordUserId: "300",
        decision: "TALVEZ",
      }),
    ).toThrow(/Voto inválido/);
    expect(repository.castBoardRemovalVote).not.toHaveBeenCalled();
  });

  it("aceita um voto válido e encaminha para o repositório", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-23T12:00:00.000Z");
    const service = createClubService({ repository, clock: () => now });
    await service.castBoardRemovalVote({
      caseId: "case-1",
      voterDiscordUserId: "300",
      decision: "REMOVE",
    });
    expect(repository.castBoardRemovalVote).toHaveBeenCalledWith({
      caseId: "case-1",
      voterDiscordUserId: "300",
      decision: "REMOVE",
      now,
    });
  });

  it("encaminha a substituição de diretor com todos os IDs do Discord", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-23T12:00:00.000Z");
    const service = createClubService({ repository, clock: () => now });
    await service.proposeDirectorSubstitution({
      clubId: "club-1",
      founderDiscordUserId: "300",
      currentDirectorDiscordUserId: "301",
      nomineeDiscordUserId: "302",
    });
    expect(repository.proposeDirectorSubstitution).toHaveBeenCalledWith({
      clubId: "club-1",
      founderDiscordUserId: "300",
      currentDirectorDiscordUserId: "301",
      nomineeDiscordUserId: "302",
      now,
    });
  });

  it("exige o ID do indicado para recusar uma substituição de diretor (o convite pode ser público)", async () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    expect(() => service.declineDirectorSubstitution({ caseId: "case-1" })).toThrow(
      /ID do Discord/,
    );
    expect(repository.declineDirectorSubstitution).not.toHaveBeenCalled();

    await service.declineDirectorSubstitution({ caseId: "case-1", nomineeDiscordUserId: "302" });
    expect(repository.declineDirectorSubstitution).toHaveBeenCalledWith(
      expect.objectContaining({ caseId: "case-1", nomineeDiscordUserId: "302" }),
    );
  });

  it("exige o ID do indicado para recusar uma sucessão de fundador (o convite pode ser público)", async () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    expect(() => service.declineFounderSuccessionNominee({ caseId: "case-2" })).toThrow(
      /ID do Discord/,
    );
    expect(repository.declineFounderSuccessionNominee).not.toHaveBeenCalled();

    await service.declineFounderSuccessionNominee({ caseId: "case-2", nomineeDiscordUserId: "303" });
    expect(repository.declineFounderSuccessionNominee).toHaveBeenCalledWith(
      expect.objectContaining({ caseId: "case-2", nomineeDiscordUserId: "303" }),
    );
  });

  it("encaminha o filtro opcional `mandatory` ao buscar um caso de liderança pendente", async () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    await service.findPendingLeadershipCase("club-1", "DIRECTOR_SUBSTITUTION", { mandatory: true });
    expect(repository.findPendingLeadershipCase).toHaveBeenCalledWith(
      "club-1",
      "DIRECTOR_SUBSTITUTION",
      { mandatory: true },
    );
  });

  it("encaminha a saída do servidor pelo profileId, sem exigir um ID do Discord", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-23T12:00:00.000Z");
    const service = createClubService({ repository, clock: () => now });
    await service.processClubMemberDeparture({ profileId: "profile-1" });
    expect(repository.processClubMemberDeparture).toHaveBeenCalledWith({
      profileId: "profile-1",
      now,
    });
  });

  it("varre a regularização de clubes usando a hora atual", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-23T12:00:00.000Z");
    const service = createClubService({ repository, clock: () => now });
    await service.sweepClubRegularization();
    expect(repository.sweepClubRegularization).toHaveBeenCalledWith({ now });
  });

  it("busca o profileId de uma associação ativa pelo ID do Discord", async () => {
    const repository = repositoryMock();
    const service = createClubService({ repository });
    await service.findActiveMembershipProfileId("300");
    expect(repository.findActiveMembershipProfileId).toHaveBeenCalledWith("300");
  });
});
