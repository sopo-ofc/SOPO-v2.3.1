export const CLUB_MIN_MEMBERS = 5;
export const CLUB_MAX_MEMBERS = 15;
export const CLUB_CREATION_INVITEES = 4;
export const CLUB_INITIAL_DIRECTORS = 3;
export const CLUB_DRAFT_TIMEOUT_MS = 5 * 60 * 1_000;
export const CLUB_CONSENT_TIMEOUT_MS = 15 * 60 * 1_000;
export const CLUB_REGULARIZATION_MS = 5 * 24 * 60 * 60 * 1_000;
export const CLUB_BOARD_VOTE_TIMEOUT_MS = 12 * 60 * 60 * 1_000;
export const CLUB_BOARD_SIZE = 3;

/// Limite de vagas de clube por origem de idioma (RF-CLB, adição do cliente): 60 clubes cuja
/// origem seja inglesa, 40 somando português e espanhol, verificado no momento da aprovação.
export const CLUB_ORIGIN_LANGUAGE_CAPS = Object.freeze({
  ENGLISH: 60,
  PORTUGUESE_SPANISH: 40,
});

/// Janela de 24 horas para assinar ou cancelar o contrato após aprovação da Diretoria (RF-CON-005).
export const CLUB_HIRING_SIGNATURE_TIMEOUT_MS = 24 * 60 * 60 * 1_000;

/// Três diretores votam no painel privado de contratação; encerra com 2 votos iguais, exceto sob
/// Liderança Irregular com apenas 2 diretores, quando os dois precisam concordar (RF-CON-004).
export const CLUB_HIRING_BOARD_SIZE = 3;

/// Máximo de clubes ativos por liga e mínimo de clubes ativos em cada lado de uma fronteira de
/// liga para que a promoção/rebaixamento normal aconteça naquele mês (RF-CLB-003).
export const LEAGUE_MAX_CLUBS_PER_DIVISION = 8;
export const LEAGUE_MIN_ACTIVE_CLUBS_FOR_MOVEMENT = 5;

/// Um clube recém-aprovado (ou uma entrada recém-criada na lista de espera) só participa de
/// promoção/rebaixamento/preenchimento após 7 dias contados de `approvedAt` (RF-CLB-003).
export const LEAGUE_PROMOTION_ELIGIBILITY_MS = 7 * 24 * 60 * 60 * 1_000;

/// Ordem das ligas da maior para a menor (RF-CLB-002), usada para calcular a liga "acima"/"abaixo"
/// de uma fronteira durante a reorganização.
export const LEAGUE_ORDER = Object.freeze(["LEAGUE_A", "LEAGUE_B", "LEAGUE_C", "LEAGUE_D"]);

/// Cadências ajustadas na 1.13.0 (a pedido do projeto): as ligas se reorganizam a cada SEMANA (o
/// primeiro de cada liga sobe e o último desce), e a pontuação dos clubes é zerada a cada 2 MESES
/// — mas, no reset, cada clube PERMANECE na liga atual, para evitar pontos infinitos e um líder
/// inalcançável. Substitui o antigo fechamento mensal único, que fazia as duas coisas de uma vez.
export const LEAGUE_WEEKLY_REORG_MS = 7 * 24 * 60 * 60 * 1_000;
export const LEAGUE_POINTS_RESET_MONTHS = 2;

// Nomes de cores aceitos na criação de clube, em vários idiomas (o jogador pode digitar a cor no seu
// idioma ou usar um HEX #RRGGBB). Todas as chaves ficam em minúsculas — a normalização compara em
// minúsculas. Inclui PT, ES, EN, IT, FR e DE para as cores mais comuns.
export const CLUB_COLOR_PRESETS = Object.freeze({
  // Preto / Black
  preto: "#000000",
  negro: "#000000",
  black: "#000000",
  nero: "#000000",
  noir: "#000000",
  schwarz: "#000000",
  // Branco / White
  branco: "#FFFFFF",
  blanco: "#FFFFFF",
  white: "#FFFFFF",
  bianco: "#FFFFFF",
  blanc: "#FFFFFF",
  weiss: "#FFFFFF",
  weiß: "#FFFFFF",
  // Vermelho / Red
  vermelho: "#FF0000",
  rojo: "#FF0000",
  red: "#FF0000",
  rosso: "#FF0000",
  rouge: "#FF0000",
  rot: "#FF0000",
  // Azul / Blue
  azul: "#2986CC",
  blue: "#2986CC",
  blu: "#2986CC",
  bleu: "#2986CC",
  blau: "#2986CC",
  // Amarelo / Yellow
  amarelo: "#FFD966",
  amarillo: "#FFD966",
  yellow: "#FFD966",
  giallo: "#FFD966",
  jaune: "#FFD966",
  gelb: "#FFD966",
  // Verde / Green
  verde: "#6AA84F",
  green: "#6AA84F",
  vert: "#6AA84F",
  grün: "#6AA84F",
  grun: "#6AA84F",
  // Marrom / Brown
  marrom: "#783F04",
  marron: "#783F04",
  marrón: "#783F04",
  brown: "#783F04",
  braun: "#783F04",
  marrone: "#783F04",
  // Laranja / Orange
  laranja: "#FF7400",
  naranja: "#FF7400",
  orange: "#FF7400",
  arancione: "#FF7400",
  // Roxo / Purple
  roxo: "#6A329F",
  morado: "#6A329F",
  purple: "#6A329F",
  viola: "#6A329F",
  violet: "#6A329F",
  violett: "#6A329F",
  lila: "#6A329F",
  // Rosa / Pink
  rosa: "#FD67B0",
  pink: "#FD67B0",
  rose: "#FD67B0",
  // Cinza / Gray
  cinza: "#808080",
  gris: "#808080",
  gray: "#808080",
  grey: "#808080",
  grigio: "#808080",
  grau: "#808080",
});

export class ClubError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [statusCode]
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = "ClubError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

/** @param {unknown} value */
export function normalizeClubName(value) {
  if (typeof value !== "string") {
    throw new ClubError("INVALID_CLUB_NAME", "O nome do clube é obrigatório.");
  }
  const name = value.trim().replace(/\s+/gu, " ");
  const length = [...name].length;
  if (length < 3 || length > 24) {
    throw new ClubError(
      "INVALID_CLUB_NAME",
      "O nome do clube precisa possuir entre 3 e 24 caracteres.",
    );
  }
  if (!/^[\p{L}\p{N} -]+$/u.test(name)) {
    throw new ClubError(
      "INVALID_CLUB_NAME",
      "O nome aceita somente letras, números, espaços e hífens.",
    );
  }
  return Object.freeze({ name, normalizedName: name.toLocaleLowerCase("pt-BR") });
}

/** @param {unknown} value */
export function normalizeClubColor(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ClubError("INVALID_CLUB_COLOR", "A cor do clube é obrigatória.");
  }
  const normalized = value.trim();
  const preset = /** @type {Record<string, string>} */ (CLUB_COLOR_PRESETS)[
    normalized.toLocaleLowerCase("pt-BR")
  ];
  const color = preset ?? normalized.toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(color)) {
    throw new ClubError(
      "INVALID_CLUB_COLOR",
      "Informe uma cor da lista ou um HEX no formato #RRGGBB.",
    );
  }
  return color;
}

/**
 * Normaliza o escudo do clube por URL (item 3c, v2.2.1). O escudo é OPCIONAL: `null`/vazio remove.
 * Exige um endereço `https://` (evita conteúdo misto) de até 400 caracteres. Não baixa a imagem —
 * apenas valida o formato; a exibição fica a cargo da UI (com fallback para a cor do clube).
 * @param {unknown} value
 * @returns {string | null}
 */
export function normalizeCrestUrl(value) {
  if (value == null || (typeof value === "string" && value.trim().length === 0)) {
    return null;
  }
  if (typeof value !== "string") {
    throw new ClubError("INVALID_CREST_URL", "O escudo precisa ser um endereço de imagem (URL).");
  }
  const url = value.trim();
  if (url.length > 400) {
    throw new ClubError("INVALID_CREST_URL", "O endereço do escudo é longo demais (máx. 400).");
  }
  if (!/^https:\/\/\S+$/i.test(url)) {
    throw new ClubError("INVALID_CREST_URL", "Use um endereço https:// de uma imagem.");
  }
  return url;
}

// Países disponíveis na criação de clube (2.0.0). Lista curada e enxuta — o Discord limita um menu de
// seleção a 25 opções — com foco na comunidade do jogo (PT/ES/EN) + "Internacional" como neutro. O
// clube guarda só o CÓDIGO; a bandeira e o nome de exibição são derivados daqui, para o site (que
// recebe pronto) e os painéis do Discord. Nomes em inglês (universais e curtos no emoji de bandeira).
export const CLUB_COUNTRY_OPTIONS = Object.freeze([
  Object.freeze({ code: "BR", flag: "🇧🇷", name: "Brazil" }),
  Object.freeze({ code: "PT", flag: "🇵🇹", name: "Portugal" }),
  Object.freeze({ code: "ES", flag: "🇪🇸", name: "Spain" }),
  Object.freeze({ code: "AR", flag: "🇦🇷", name: "Argentina" }),
  Object.freeze({ code: "MX", flag: "🇲🇽", name: "Mexico" }),
  Object.freeze({ code: "CL", flag: "🇨🇱", name: "Chile" }),
  Object.freeze({ code: "CO", flag: "🇨🇴", name: "Colombia" }),
  Object.freeze({ code: "PE", flag: "🇵🇪", name: "Peru" }),
  Object.freeze({ code: "UY", flag: "🇺🇾", name: "Uruguay" }),
  Object.freeze({ code: "VE", flag: "🇻🇪", name: "Venezuela" }),
  Object.freeze({ code: "EC", flag: "🇪🇨", name: "Ecuador" }),
  Object.freeze({ code: "PY", flag: "🇵🇾", name: "Paraguay" }),
  Object.freeze({ code: "BO", flag: "🇧🇴", name: "Bolivia" }),
  Object.freeze({ code: "US", flag: "🇺🇸", name: "United States" }),
  Object.freeze({ code: "CA", flag: "🇨🇦", name: "Canada" }),
  Object.freeze({ code: "GB", flag: "🇬🇧", name: "United Kingdom" }),
  Object.freeze({ code: "FR", flag: "🇫🇷", name: "France" }),
  Object.freeze({ code: "DE", flag: "🇩🇪", name: "Germany" }),
  Object.freeze({ code: "IT", flag: "🇮🇹", name: "Italy" }),
  Object.freeze({ code: "NL", flag: "🇳🇱", name: "Netherlands" }),
  Object.freeze({ code: "PL", flag: "🇵🇱", name: "Poland" }),
  Object.freeze({ code: "JP", flag: "🇯🇵", name: "Japan" }),
  Object.freeze({ code: "AU", flag: "🇦🇺", name: "Australia" }),
  Object.freeze({ code: "AO", flag: "🇦🇴", name: "Angola" }),
  Object.freeze({ code: "INT", flag: "🌍", name: "International" }),
]);

const CLUB_COUNTRY_BY_CODE = Object.freeze(
  Object.fromEntries(CLUB_COUNTRY_OPTIONS.map((option) => [option.code, option])),
);

/**
 * Valida o código de país escolhido na criação. Lança se vazio ou fora da lista.
 * @param {unknown} value
 * @returns {string} código de país válido (ex.: "BR")
 */
export function normalizeClubCountry(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ClubError("INVALID_CLUB_COUNTRY", "O país do clube é obrigatório.");
  }
  const code = value.trim().toUpperCase();
  if (!CLUB_COUNTRY_BY_CODE[code]) {
    throw new ClubError("INVALID_CLUB_COUNTRY", "Escolha um país da lista.");
  }
  return code;
}

/**
 * Traduz um código de país guardado para exibição (bandeira + nome). Retorna null quando o clube não
 * tem país definido ou o código é desconhecido — o site e os painéis simplesmente omitem nesse caso.
 * @param {string | null | undefined} code
 * @returns {{ code: string, flag: string, name: string, label: string } | null}
 */
export function formatClubCountry(code) {
  if (!code) return null;
  const option = CLUB_COUNTRY_BY_CODE[String(code).toUpperCase()];
  if (!option) return null;
  return Object.freeze({
    code: option.code,
    flag: option.flag,
    name: option.name,
    label: `${option.flag} ${option.name}`,
  });
}

/**
 * @param {string} founderDiscordUserId
 * @param {string[]} memberDiscordUserIds
 */
export function validateClubInvitees(founderDiscordUserId, memberDiscordUserIds) {
  const members = [...new Set(memberDiscordUserIds)];
  if (members.length !== CLUB_CREATION_INVITEES || memberDiscordUserIds.length !== members.length) {
    throw new ClubError(
      "INVALID_CLUB_MEMBERS",
      "Selecione exatamente quatro jogadores diferentes.",
    );
  }
  if (members.includes(founderDiscordUserId)) {
    throw new ClubError("INVALID_CLUB_MEMBERS", "O fundador não pode ser selecionado novamente.");
  }
  return Object.freeze(members);
}

/**
 * @param {readonly string[]} members
 * @param {string[]} directorDiscordUserIds
 */
export function validateClubDirectors(members, directorDiscordUserIds) {
  const directors = [...new Set(directorDiscordUserIds)];
  if (directors.length !== 2 || directorDiscordUserIds.length !== directors.length) {
    throw new ClubError("INVALID_CLUB_DIRECTORS", "Selecione exatamente dois diretores.");
  }
  if (directors.some((discordUserId) => !members.includes(discordUserId))) {
    throw new ClubError(
      "INVALID_CLUB_DIRECTORS",
      "Os dois diretores precisam estar entre os quatro jogadores convidados.",
    );
  }
  return Object.freeze(directors);
}

/**
 * @param {{ founderDiscordUserId: string, memberDiscordUserIds: string[], directorDiscordUserIds: string[] }} input
 */
export function validateInitialClubPeople(input) {
  const members = validateClubInvitees(input.founderDiscordUserId, input.memberDiscordUserIds);
  const directors = validateClubDirectors(members, input.directorDiscordUserIds);
  return Object.freeze({
    founder: input.founderDiscordUserId,
    members,
    directors,
  });
}

/** @param {Date} from */
export function getClubDraftDeadline(from) {
  return new Date(from.getTime() + CLUB_DRAFT_TIMEOUT_MS);
}

/** @param {Date} from */
export function getClubConsentDeadline(from) {
  return new Date(from.getTime() + CLUB_CONSENT_TIMEOUT_MS);
}

/** @param {Date} from */
export function getClubRegularizationDeadline(from) {
  return new Date(from.getTime() + CLUB_REGULARIZATION_MS);
}

/** @param {Date} from */
export function getClubBoardVoteDeadline(from) {
  return new Date(from.getTime() + CLUB_BOARD_VOTE_TIMEOUT_MS);
}

/** @param {Date} from */
export function getClubHiringSignatureDeadline(from) {
  return new Date(from.getTime() + CLUB_HIRING_SIGNATURE_TIMEOUT_MS);
}

/**
 * @param {Date} approvedAt
 * @param {Date} now
 */
export function isLeaguePromotionEligible(approvedAt, now) {
  return now.getTime() - approvedAt.getTime() >= LEAGUE_PROMOTION_ELIGIBILITY_MS;
}

/** @param {"LEAGUE_A" | "LEAGUE_B" | "LEAGUE_C" | "LEAGUE_D"} league */
export function getLeagueAbove(league) {
  const index = LEAGUE_ORDER.indexOf(league);
  return index > 0 ? LEAGUE_ORDER[index - 1] : null;
}

/** @param {"LEAGUE_A" | "LEAGUE_B" | "LEAGUE_C" | "LEAGUE_D"} league */
export function getLeagueBelow(league) {
  const index = LEAGUE_ORDER.indexOf(league);
  return index >= 0 && index < LEAGUE_ORDER.length - 1 ? LEAGUE_ORDER[index + 1] : null;
}

/**
 * Diferença em meses de calendário (UTC) entre duas datas, usada para a cadência bimestral do
 * reset de pontos. @param {Date} from @param {Date} to
 */
export function calendarMonthsBetween(from, to) {
  return (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
}

/**
 * Está na hora de reorganizar as ligas? Verdadeiro se nunca rodou ou se já se passou pelo menos
 * uma semana desde a última reorganização. A checagem também é refeita dentro da transação do
 * repositório (idempotência autoritativa). @param {Date | string | null | undefined} lastRanAt @param {Date} now
 */
export function shouldRunWeeklyReorganization(lastRanAt, now) {
  if (!lastRanAt) return true;
  return now.getTime() - new Date(lastRanAt).getTime() >= LEAGUE_WEEKLY_REORG_MS;
}

/**
 * Está na hora de zerar os pontos? Verdadeiro se nunca rodou ou se já se passaram pelo menos 2
 * meses de calendário desde o último reset. @param {Date | string | null | undefined} lastRanAt @param {Date} now
 */
export function shouldRunBimonthlyPointsReset(lastRanAt, now) {
  if (!lastRanAt) return true;
  return calendarMonthsBetween(new Date(lastRanAt), now) >= LEAGUE_POINTS_RESET_MONTHS;
}
