/**
 * Ranques do jogador (6 faixas, RF-CLB). Nota: o id `HIGH_PERFORMANCE` é o topo, agora exibido como
 * "Seleção" (pt) / "World Class" (en) — o id foi mantido para não quebrar referências existentes
 * (cores, testes); o ranque é sempre DERIVADO do MMR, nunca gravado, então renomear a exibição é
 * seguro. As faixas de MMR foram estendidas de 4 para 6; o ganho/perda por partida NÃO mudou (a
 * revisão do MMR fica para a integração com a Steam).
 * @typedef {"AMATEUR" | "ACADEMY" | "SEMI_PRO" | "PROFESSIONAL" | "STAR" | "HIGH_PERFORMANCE"} PlayerRankId
 * @typedef {{ id: PlayerRankId, minimumMmr: number, namePt: string, nameEs: string, nameEn: string, nameRu: string, nameDe: string, nameIt: string, nameFr: string, nameJa: string }} PlayerRank
 */

/** @type {readonly PlayerRank[]} */
export const PLAYER_RANKS = Object.freeze([
  Object.freeze({
    id: "AMATEUR",
    minimumMmr: 0,
    namePt: "Amador",
    nameEs: "Aficionado",
    nameEn: "Amateur",
    nameRu: "Любитель",
    nameDe: "Amateur",
    nameIt: "Dilettante",
    nameFr: "Amateur",
    nameJa: "アマチュア",
  }),
  Object.freeze({
    id: "ACADEMY",
    minimumMmr: 700,
    namePt: "Base",
    nameEs: "Cantera",
    nameEn: "Academy",
    nameRu: "Академия",
    nameDe: "Akademie",
    nameIt: "Vivaio",
    nameFr: "Académie",
    nameJa: "アカデミー",
  }),
  Object.freeze({
    id: "SEMI_PRO",
    minimumMmr: 1000,
    namePt: "Semiprofissional",
    nameEs: "Semiprofesional",
    nameEn: "Semi-Pro",
    nameRu: "Полупрофессионал",
    nameDe: "Halbprofi",
    nameIt: "Semiprofessionista",
    nameFr: "Semi-pro",
    nameJa: "セミプロ",
  }),
  Object.freeze({
    id: "PROFESSIONAL",
    minimumMmr: 1300,
    namePt: "Profissional",
    nameEs: "Profesional",
    nameEn: "Professional",
    nameRu: "Профессионал",
    nameDe: "Profi",
    nameIt: "Professionista",
    nameFr: "Professionnel",
    nameJa: "プロ",
  }),
  Object.freeze({
    id: "STAR",
    minimumMmr: 1600,
    namePt: "Craque",
    nameEs: "Crack",
    nameEn: "Star",
    nameRu: "Звезда",
    nameDe: "Star",
    nameIt: "Fuoriclasse",
    nameFr: "Crack",
    nameJa: "スター",
  }),
  Object.freeze({
    id: "HIGH_PERFORMANCE",
    minimumMmr: 1900,
    namePt: "Seleção",
    nameEs: "Selección",
    nameEn: "World Class",
    nameRu: "Сборная",
    nameDe: "Weltklasse",
    nameIt: "Nazionale",
    nameFr: "Sélection",
    nameJa: "代表クラス",
  }),
]);

/**
 * Retorna a faixa correspondente ao MMR atual.
 * @param {number} mmr
 * @returns {PlayerRank}
 */
export function getPlayerRank(mmr) {
  if (!Number.isInteger(mmr) || mmr < 0) {
    throw new RangeError("O MMR precisa ser um número inteiro igual ou superior a zero.");
  }

  for (let index = PLAYER_RANKS.length - 1; index >= 0; index -= 1) {
    const rank = PLAYER_RANKS[index];
    if (rank && mmr >= rank.minimumMmr) {
      return rank;
    }
  }

  // A validação e a faixa inicial tornam este ponto inalcançável.
  throw new Error("Não foi possível determinar o ranque.");
}
