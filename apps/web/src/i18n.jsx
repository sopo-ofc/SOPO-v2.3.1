import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import strings from "./i18n.strings.json";

/**
 * Camada de tradução do painel web. As strings ficam em `i18n.strings.json` (um objeto por idioma).
 * Aqui expomos o provedor de idioma, o hook `useI18n` (com `t()` e `dataName()`) e a lista de
 * idiomas para o seletor no cabeçalho. O idioma escolhido é lembrado no navegador (localStorage).
 */

/** Idiomas oferecidos no seletor, na ordem exibida. */
export const LANGUAGES = Object.freeze([
  { code: "pt", flag: "🇧🇷", label: "Português" },
  { code: "en", flag: "🇺🇸", label: "English" },
  { code: "es", flag: "🇪🇸", label: "Español" },
  { code: "ru", flag: "🇷🇺", label: "Русский" },
  { code: "de", flag: "🇩🇪", label: "Deutsch" },
  { code: "it", flag: "🇮🇹", label: "Italiano" },
  { code: "fr", flag: "🇫🇷", label: "Français" },
  { code: "ja", flag: "🇯🇵", label: "日本語" },
]);

const SUPPORTED = new Set(LANGUAGES.map((language) => language.code));
const DEFAULT_LANGUAGE = "pt";
const STORAGE_KEY = "sopo.lang";

/** Nomes de posição/ranque vêm do backend já nos 8 idiomas (namePt, nameEn, nameEs, nameRu, …). */
const DATA_NAME_FIELD = Object.freeze({
  pt: "namePt",
  en: "nameEn",
  es: "nameEs",
  ru: "nameRu",
  de: "nameDe",
  it: "nameIt",
  fr: "nameFr",
  ja: "nameJa",
});

/** Detecta o idioma inicial: preferência salva → idioma do navegador → português. */
function detectInitialLanguage() {
  if (typeof window === "undefined") return DEFAULT_LANGUAGE;
  try {
    const saved = window.localStorage?.getItem(STORAGE_KEY);
    if (saved && SUPPORTED.has(saved)) return saved;
  } catch {
    // localStorage indisponível (modo privado etc.) — segue para a detecção pelo navegador.
  }
  const navigatorLanguages = Array.isArray(window.navigator?.languages)
    ? window.navigator.languages
    : [window.navigator?.language];
  for (const tag of navigatorLanguages) {
    const prefix = String(tag ?? "").slice(0, 2).toLowerCase();
    if (SUPPORTED.has(prefix)) return prefix;
  }
  return DEFAULT_LANGUAGE;
}

const I18nContext = createContext(null);

/** @param {{ children: import("react").ReactNode }} props */
export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(detectInitialLanguage);

  const setLang = useCallback((next) => {
    if (!SUPPORTED.has(next)) return;
    setLangState(next);
  }, []);

  useEffect(() => {
    try {
      window.localStorage?.setItem(STORAGE_KEY, lang);
    } catch {
      // Sem localStorage: apenas não persiste; o idioma continua válido nesta sessão.
    }
    if (typeof document !== "undefined") document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo(() => {
    const table = strings[lang] ?? strings[DEFAULT_LANGUAGE];

    /**
     * Traduz uma chave, com interpolação de `{marcadores}` (ex.: t("champ.clubsCount", { n: 3 })).
     * Cai para inglês e depois para a própria chave se algo faltar.
     * @param {string} key @param {Record<string, string | number>} [vars]
     */
    const t = (key, vars) => {
      const template = table?.[key] ?? strings.en?.[key] ?? strings[DEFAULT_LANGUAGE]?.[key] ?? key;
      if (!vars) return template;
      return template.replace(/\{(\w+)\}/g, (whole, name) =>
        vars[name] != null ? String(vars[name]) : whole,
      );
    };

    /**
     * Nome localizado de um objeto trilíngue do backend ({ namePt, nameEn, nameEs }). Para idiomas
     * fora de PT/EN/ES, usa o inglês. @param {{ namePt?: string, nameEn?: string, nameEs?: string } | null | undefined} entry
     */
    const dataName = (entry) => {
      if (!entry) return "";
      const field = DATA_NAME_FIELD[lang] ?? "nameEn";
      return entry[field] ?? entry.nameEn ?? entry.namePt ?? entry.nameEs ?? "";
    };

    return { lang, setLang, t, dataName };
  }, [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Hook de tradução: `const { t, dataName, lang, setLang } = useI18n();` */
export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n precisa estar dentro de <LanguageProvider>.");
  return context;
}
