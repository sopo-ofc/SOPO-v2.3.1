import { describe, expect, it } from "vitest";
import { localizedName, resolveClubOriginLanguage, resolveLocaleFromRoleFlags } from "./locale.js";

describe("resolveLocaleFromRoleFlags", () => {
  it("o bot sempre responde em português (servidor só com brasileiros)", () => {
    expect(
      resolveLocaleFromRoleFlags({ hasEnglish: true, hasPortuguese: true, hasSpanish: true }),
    ).toBe("pt-BR");
    expect(
      resolveLocaleFromRoleFlags({ hasEnglish: true, hasPortuguese: false, hasSpanish: false }),
    ).toBe("pt-BR");
    expect(
      resolveLocaleFromRoleFlags({ hasEnglish: false, hasPortuguese: false, hasSpanish: true }),
    ).toBe("pt-BR");
    expect(
      resolveLocaleFromRoleFlags({ hasEnglish: false, hasPortuguese: false, hasSpanish: false }),
    ).toBe("pt-BR");
    expect(resolveLocaleFromRoleFlags()).toBe("pt-BR");
  });
});

describe("resolveClubOriginLanguage", () => {
  it("mantém o limite de vagas por origem, independente do idioma do bot", () => {
    // Inglês (ou nenhum cargo) conta como origem inglesa; português/espanhol contam como pt+es.
    expect(
      resolveClubOriginLanguage({ hasEnglish: true, hasPortuguese: true, hasSpanish: true }),
    ).toBe("ENGLISH");
    expect(
      resolveClubOriginLanguage({ hasEnglish: false, hasPortuguese: true, hasSpanish: false }),
    ).toBe("PORTUGUESE_SPANISH");
    expect(
      resolveClubOriginLanguage({ hasEnglish: false, hasPortuguese: false, hasSpanish: true }),
    ).toBe("PORTUGUESE_SPANISH");
    expect(
      resolveClubOriginLanguage({ hasEnglish: false, hasPortuguese: false, hasSpanish: false }),
    ).toBe("ENGLISH");
  });
});

describe("localizedName", () => {
  const entity = { namePt: "Goleiro", nameEs: "Portero", nameEn: "Goalkeeper" };

  it("escolhe o campo certo para cada idioma", () => {
    expect(localizedName(entity, "pt-BR")).toBe("Goleiro");
    expect(localizedName(entity, "es-ES")).toBe("Portero");
    expect(localizedName(entity, "en-US")).toBe("Goalkeeper");
  });
});
