/** @typedef {"en-US" | "pt-BR" | "es-ES"} SopoLocale */

/**
 * Idioma da INTERFACE do bot. Desde a versão 2.2.1 o servidor só tem brasileiros, então o bot fala
 * PORTUGUÊS para todos, independentemente dos cargos de idioma. O conteúdo multilíngue continua
 * existindo no projeto (o site tem i18n próprio e os fluxos de criação mantêm seus textos), mas a
 * interface do bot não exibe mais inglês nem espanhol.
 *
 * @param {{ hasEnglish?: boolean, hasPortuguese?: boolean, hasSpanish?: boolean }} [_flags]
 * @returns {SopoLocale}
 */
export function resolveLocaleFromRoleFlags(_flags) {
  return "pt-BR";
}

/**
 * Classifica a origem de idioma de um clube para o limite de vagas (60 inglês / 40 português+espanhol),
 * a partir dos cargos de idioma do fundador no momento da aprovação. Independe do idioma exibido pelo
 * bot (que hoje é sempre português): a prioridade estrita continua sendo inglês quando presente; sem
 * nenhum cargo, mantém a classificação padrão anterior (inglês).
 * @param {{ hasEnglish: boolean, hasPortuguese: boolean, hasSpanish: boolean }} flags
 * @returns {"ENGLISH" | "PORTUGUESE_SPANISH"}
 */
export function resolveClubOriginLanguage({ hasEnglish, hasPortuguese, hasSpanish }) {
  if (hasEnglish) return "ENGLISH";
  if (hasPortuguese || hasSpanish) return "PORTUGUESE_SPANISH";
  return "ENGLISH";
}

/**
 * Escolhe o nome traduzido de uma entidade com `namePt`/`nameEs`/`nameEn` (posição, ranque etc.)
 * no idioma resolvido.
 * @param {{ namePt: string, nameEs: string, nameEn: string }} entity
 * @param {SopoLocale} locale
 */
export function localizedName(entity, locale) {
  if (locale === "es-ES") return entity.nameEs;
  if (locale === "en-US") return entity.nameEn;
  return entity.namePt;
}
