import { describe, expect, it } from "vitest";
import {
  calendarMonthsBetween,
  getClubConsentDeadline,
  normalizeClubColor,
  normalizeClubName,
  shouldRunBimonthlyPointsReset,
  shouldRunWeeklyReorganization,
  validateInitialClubPeople,
} from "./domain.js";

describe("regras de criação de clubes", () => {
  it("normaliza espaços e caixa sem remover acentos", () => {
    expect(normalizeClubName("  Fênix   FC ")).toEqual({
      name: "Fênix FC",
      normalizedName: "fênix fc",
    });
    expect(normalizeClubName("Fenix FC").normalizedName).not.toBe("fênix fc");
  });

  it("rejeita caracteres e comprimentos fora da regra", () => {
    expect(() => normalizeClubName("AB")).toThrow(/3 e 24/);
    expect(() => normalizeClubName("Clube_Inválido")).toThrow(/somente/);
  });

  it("aceita cores predefinidas em vários idiomas (PT/ES/EN…) e HEX", () => {
    expect(normalizeClubColor("Azul")).toBe("#2986CC");
    expect(normalizeClubColor("rojo")).toBe("#FF0000");
    expect(normalizeClubColor("Blue")).toBe("#2986CC");
    expect(normalizeClubColor("green")).toBe("#6AA84F");
    expect(normalizeClubColor("Schwarz")).toBe("#000000");
    expect(normalizeClubColor("#a1b2c3")).toBe("#A1B2C3");
  });

  it("exige quatro convidados e dois diretores dentro do grupo", () => {
    expect(
      validateInitialClubPeople({
        founderDiscordUserId: "1",
        memberDiscordUserIds: ["2", "3", "4", "5"],
        directorDiscordUserIds: ["2", "3"],
      }),
    ).toEqual({ founder: "1", members: ["2", "3", "4", "5"], directors: ["2", "3"] });
    expect(() =>
      validateInitialClubPeople({
        founderDiscordUserId: "1",
        memberDiscordUserIds: ["2", "3", "4", "5"],
        directorDiscordUserIds: ["2", "6"],
      }),
    ).toThrow(/entre os quatro/);
  });

  it("abre quinze minutos exatos para os consentimentos", () => {
    const start = new Date("2026-07-22T12:00:00.000Z");
    expect(getClubConsentDeadline(start).toISOString()).toBe("2026-07-22T12:15:00.000Z");
  });
});

describe("cadências de liga (1.13.0)", () => {
  it("reorganiza a cada semana e não antes", () => {
    const now = new Date("2026-07-22T00:00:00.000Z");
    expect(shouldRunWeeklyReorganization(null, now)).toBe(true);
    expect(shouldRunWeeklyReorganization(undefined, now)).toBe(true);
    // 6 dias depois ainda não; 7 dias depois sim.
    const sixDays = new Date("2026-07-16T00:00:01.000Z");
    const sevenDays = new Date("2026-07-15T00:00:00.000Z");
    expect(shouldRunWeeklyReorganization(sixDays, now)).toBe(false);
    expect(shouldRunWeeklyReorganization(sevenDays, now)).toBe(true);
    // Aceita ISO string como último instante.
    expect(shouldRunWeeklyReorganization("2026-07-15T00:00:00.000Z", now)).toBe(true);
  });

  it("conta meses de calendário entre datas", () => {
    expect(calendarMonthsBetween(new Date("2026-07-10T00:00:00Z"), new Date("2026-09-01T00:00:00Z"))).toBe(2);
    expect(calendarMonthsBetween(new Date("2026-07-31T00:00:00Z"), new Date("2026-08-01T00:00:00Z"))).toBe(1);
    expect(calendarMonthsBetween(new Date("2025-12-01T00:00:00Z"), new Date("2026-02-01T00:00:00Z"))).toBe(2);
  });

  it("zera os pontos a cada 2 meses de calendário e não antes", () => {
    const now = new Date("2026-09-01T00:00:00.000Z");
    expect(shouldRunBimonthlyPointsReset(null, now)).toBe(true);
    // Julho → setembro são 2 meses (roda); agosto → setembro é 1 mês (não roda).
    expect(shouldRunBimonthlyPointsReset(new Date("2026-07-15T00:00:00Z"), now)).toBe(true);
    expect(shouldRunBimonthlyPointsReset(new Date("2026-08-31T00:00:00Z"), now)).toBe(false);
  });
});
