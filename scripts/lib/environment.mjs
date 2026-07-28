import { readFileSync } from "node:fs";

/**
 * Valida apenas a estrutura. Valores nunca são incluídos nas mensagens de erro.
 * @param {string} source
 */
export function validateEnvironmentText(source) {
  const lines = source.replace(/^﻿/, "").split(/\r?\n/);
  /** @type {Map<string, number>} */
  const firstSeenAt = new Map();

  for (const [index, originalLine] of lines.entries()) {
    const lineNumber = index + 1;
    const line = originalLine.trim();
    if (line === "" || line.startsWith("#")) continue;

    if (line.startsWith("```")) {
      throw new Error(
        `O arquivo .env contém um marcador de código Markdown na linha ${lineNumber}. ` +
          "Apague as linhas ```dotenv e ```; mantenha somente configurações NOME=valor, " +
          "comentários iniciados por # e linhas vazias.",
      );
    }

    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!match) {
      throw new Error(
        `O arquivo .env possui uma linha inválida na linha ${lineNumber}. ` +
          "Cada configuração precisa usar o formato NOME=valor. " +
          "Por segurança, o conteúdo da linha não foi exibido.",
      );
    }

    // A última ocorrência de uma variável repetida é a que vale — se alguém colar um bloco novo
    // (por exemplo, de .env.discord-generated) sem apagar o bloco antigo com o mesmo nome, o
    // valor novo pode ser silenciosamente sobrescrito por um valor antigo (ou em branco) mais
    // abaixo no arquivo. Falhar aqui, cedo e com o nome da variável, evita um erro de validação
    // confuso mais adiante (ou pior: nenhum erro, e o valor errado sendo usado sem aviso).
    const name = match[1];
    if (firstSeenAt.has(name)) {
      throw new Error(
        `O arquivo .env define "${name}" mais de uma vez (linhas ${firstSeenAt.get(name)} e ` +
          `${lineNumber}). Apague a linha antiga (ou a duplicada) e deixe só uma — a última ` +
          "ocorrência é a que vale, então uma duplicata em branco apaga silenciosamente um " +
          "valor já preenchido mais acima.",
      );
    }
    firstSeenAt.set(name, lineNumber);
  }
}

/** @param {string} [path] */
export function assertEnvironmentFile(path = ".env") {
  validateEnvironmentText(readFileSync(path, "utf8"));
}
