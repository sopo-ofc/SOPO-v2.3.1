import enUS from "./locales/en-US.json" with { type: "json" };
import esES from "./locales/es-ES.json" with { type: "json" };
import ptBR from "./locales/pt-BR.json" with { type: "json" };

// Ordem da hierarquia usada tanto para o padrão (sem nenhum cargo de idioma) quanto para a ordem
// de exibição de textos trilíngues: inglês primeiro, depois português, depois espanhol.
export const DEFAULT_LOCALE = "en-US";
export const SUPPORTED_LOCALES = Object.freeze(["en-US", "pt-BR", "es-ES"]);

/** @type {Record<string, Record<string, unknown>>} */
const catalogs = { "en-US": enUS, "pt-BR": ptBR, "es-ES": esES };

/**
 * @param {string} locale
 * @returns {"en-US" | "pt-BR" | "es-ES"}
 */
export function normalizeLocale(locale) {
  if (locale === "pt-BR" || locale === "es-ES") return locale;
  return DEFAULT_LOCALE;
}

/**
 * @param {Record<string, unknown>} source
 * @param {string} key
 * @returns {unknown}
 */
function readKey(source, key) {
  return key.split(".").reduce(
    (current, segment) => {
      if (current && typeof current === "object" && segment in current) {
        return /** @type {Record<string, unknown>} */ (current)[segment];
      }
      return undefined;
    },
    /** @type {unknown} */ (source),
  );
}

/**
 * @param {string} locale
 * @param {string} key
 * @param {Record<string, string | number>} [variables]
 */
export function translate(locale, key, variables = {}) {
  const selectedLocale = normalizeLocale(locale);
  const value = readKey(catalogs[selectedLocale], key);

  if (typeof value !== "string") {
    throw new Error(`Tradução ausente: ${selectedLocale}.${key}`);
  }

  return value.replaceAll(/\{([a-zA-Z0-9_]+)\}/g, (placeholder, variableName) => {
    const replacement = variables[variableName];
    return replacement === undefined ? placeholder : String(replacement);
  });
}

/**
 * Formata uma mensagem pública/compartilhada nos três idiomas ao mesmo tempo, na hierarquia
 * inglês → português → espanhol. Use para conteúdo publicado em canais com vários leitores ao
 * mesmo tempo, onde não é possível mostrar um idioma diferente para cada pessoa. Para respostas
 * dirigidas a uma única pessoa (resposta privada, DM), use `translate` com o idioma já resolvido
 * pelo cargo dela, não esta função.
 * @param {string} key
 * @param {Record<string, string | number>} [variables]
 */
export function formatTrilingual(key, variables = {}) {
  return [
    `🇺🇸 ${translate("en-US", key, variables)}`,
    `🇧🇷 ${translate("pt-BR", key, variables)}`,
    `🇪🇸 ${translate("es-ES", key, variables)}`,
  ].join("\n\n");
}

/**
 * @param {Record<string, unknown>} source
 * @param {string} [prefix]
 * @returns {string[]}
 */
export function listTranslationKeys(source, prefix = "") {
  return Object.entries(source).flatMap(([key, value]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") {
      return listTranslationKeys(/** @type {Record<string, unknown>} */ (value), fullKey);
    }
    return [fullKey];
  });
}

export function assertCatalogsComplete() {
  const reference = listTranslationKeys(catalogs[DEFAULT_LOCALE]).sort();
  for (const locale of SUPPORTED_LOCALES) {
    const keys = listTranslationKeys(catalogs[locale]).sort();
    if (JSON.stringify(keys) !== JSON.stringify(reference)) {
      throw new Error(`O catálogo ${locale} não possui as mesmas chaves de ${DEFAULT_LOCALE}.`);
    }
  }
}
