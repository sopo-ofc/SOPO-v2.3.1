import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateEnvironmentText } from "./environment.mjs";

// Caminho resolvido a partir deste arquivo (e não do diretório de trabalho do processo), para que
// o teste funcione independente de onde o `vitest` for iniciado (raiz do monorepo, subpasta,
// executor de testes de IDE, shim `pnpm.cmd` no Windows etc.).
const officialTemplatePath = fileURLToPath(new URL("../../.env.example", import.meta.url));

describe("validação do arquivo .env", () => {
  it("aceita o modelo oficial completo", () => {
    expect(() => validateEnvironmentText(readFileSync(officialTemplatePath, "utf8"))).not.toThrow();
  });

  it("aceita comentários, linhas vazias, CRLF e valores com símbolos", () => {
    expect(() =>
      validateEnvironmentText("# comentário\r\n\r\nTOKEN=abc#123`xyz\r\nPORT = 3000\r\n"),
    ).not.toThrow();
  });

  it.each(["```dotenv\nTOKEN=segredo\n```", "TOKEN=segredo\n```"])(
    "rejeita marcadores Markdown sem revelar valores",
    (source) => {
      expect(() => validateEnvironmentText(source)).toThrow(/marcador de código Markdown/);
      try {
        validateEnvironmentText(source);
      } catch (error) {
        expect(String(error)).not.toContain("segredo");
      }
    },
  );

  it("explica uma linha que não usa NOME=valor", () => {
    expect(() => validateEnvironmentText("texto copiado por engano")).toThrow(/formato NOME=valor/);
  });

  it("rejeita uma variável repetida, sem revelar valores", () => {
    const source = "TOKEN=segredo-antigo\nOUTRA=1\nTOKEN=\n";
    expect(() => validateEnvironmentText(source)).toThrow(/"TOKEN".*mais de uma vez/);
    try {
      validateEnvironmentText(source);
    } catch (error) {
      expect(String(error)).not.toContain("segredo-antigo");
    }
  });

  it("aceita cada variável aparecendo uma única vez", () => {
    expect(() => validateEnvironmentText("A=1\nB=2\nC=3\n")).not.toThrow();
  });
});
