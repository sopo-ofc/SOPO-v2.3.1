import { describe, expect, it, vi } from "vitest";
import { ClubError } from "./domain.js";
import { createHiringService } from "./hiring-service.js";

function repositoryMock() {
  return {
    beginCandidacy: vi.fn(async (input) => input),
    selectClub: vi.fn(async (input) => input),
    selectPosition: vi.fn(async (input) => input),
    attachPrivatePanelThread: vi.fn(async (input) => input),
    attachRequiredLeadershipCase: vi.fn(async (input) => input),
    castVote: vi.fn(async (input) => input),
    signContract: vi.fn(async (input) => input),
    cancelCandidacy: vi.fn(async (input) => input),
    expireSignatureWindows: vi.fn(async () => []),
    getCandidacy: vi.fn(async () => null),
    findCandidacyByThreadId: vi.fn(async () => null),
    findCandidacyByPrivatePanelThreadId: vi.fn(async () => null),
    findActiveCandidacyForProfile: vi.fn(async () => null),
  };
}

describe("serviço de contratação", () => {
  it("abre uma candidatura repassando now() do relógio injetado", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-22T12:00:00.000Z");
    const service = createHiringService({ repository, clock: () => now });

    await service.beginCandidacy({
      guildId: "1",
      threadId: "2",
      candidateDiscordUserId: "3",
      idempotencyKey: "thread-2",
    });

    expect(repository.beginCandidacy).toHaveBeenCalledWith({
      guildId: "1",
      threadId: "2",
      candidateDiscordUserId: "3",
      idempotencyKey: "thread-2",
      now,
    });
  });

  it("rejeita um guildId que não seja um id do Discord", async () => {
    const repository = repositoryMock();
    const service = createHiringService({ repository });
    await expect(
      service.beginCandidacy({
        guildId: "não é um id",
        threadId: "2",
        candidateDiscordUserId: "3",
        idempotencyKey: "thread-2",
      }),
    ).rejects.toThrow(ClubError);
    expect(repository.beginCandidacy).not.toHaveBeenCalled();
  });

  it("rejeita uma posição fora do enum válido", async () => {
    const repository = repositoryMock();
    const service = createHiringService({ repository });
    await expect(
      service.selectPosition({ candidacyId: "c1", position: "PORTEIRO" }),
    ).rejects.toThrow(ClubError);
    expect(repository.selectPosition).not.toHaveBeenCalled();
  });

  it("rejeita uma decisão de voto fora de APPROVE/REJECT", async () => {
    const repository = repositoryMock();
    const service = createHiringService({ repository });
    await expect(
      service.castVote({ candidacyId: "c1", directorProfileId: "p1", decision: "MAYBE" }),
    ).rejects.toThrow(ClubError);
    expect(repository.castVote).not.toHaveBeenCalled();
  });

  it("aceita um voto de aprovação válido e repassa ao repositório", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-22T12:00:00.000Z");
    const service = createHiringService({ repository, clock: () => now });
    await service.castVote({ candidacyId: "c1", directorProfileId: "p1", decision: "APPROVE" });
    expect(repository.castVote).toHaveBeenCalledWith({
      candidacyId: "c1",
      directorProfileId: "p1",
      decision: "APPROVE",
      now,
    });
  });

  it("exige um motivo para cancelar a candidatura", async () => {
    const repository = repositoryMock();
    const service = createHiringService({ repository });
    await expect(service.cancelCandidacy({ candidacyId: "c1", reason: "" })).rejects.toThrow(
      ClubError,
    );
  });

  it("assina o contrato repassando somente o candidacyId e o relógio", async () => {
    const repository = repositoryMock();
    const now = new Date("2026-07-22T12:00:00.000Z");
    const service = createHiringService({ repository, clock: () => now });
    await service.signContract({ candidacyId: "c1" });
    expect(repository.signContract).toHaveBeenCalledWith({ candidacyId: "c1", now });
  });
});
