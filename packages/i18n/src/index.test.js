import { describe, expect, it } from "vitest";
import { assertCatalogsComplete, formatTrilingual, normalizeLocale, translate } from "./index.js";

describe("traduções", () => {
  it("mantém as mesmas chaves nos três idiomas", () => {
    expect(() => assertCatalogsComplete()).not.toThrow();
  });

  it("usa inglês como idioma padrão", () => {
    expect(normalizeLocale("idioma-inexistente")).toBe("en-US");
    expect(translate("idioma-inexistente", "profile.create")).toBe("Create profile");
  });

  it("reconhece português e espanhol explicitamente", () => {
    expect(normalizeLocale("pt-BR")).toBe("pt-BR");
    expect(normalizeLocale("es-ES")).toBe("es-ES");
    expect(translate("pt-BR", "profile.create")).toBe("Criar perfil");
    expect(translate("es-ES", "profile.create")).toBe("Crear perfil");
  });

  it("produz uma única mensagem trilíngue na hierarquia inglês, português, espanhol", () => {
    const message = formatTrilingual("system.ready");
    const englishIndex = message.indexOf("SOPO is ready.");
    const portugueseIndex = message.indexOf("O SOPO está pronto.");
    const spanishIndex = message.indexOf("SOPO está listo.");
    expect(englishIndex).toBeGreaterThanOrEqual(0);
    expect(portugueseIndex).toBeGreaterThan(englishIndex);
    expect(spanishIndex).toBeGreaterThan(portugueseIndex);
  });
});
