import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { renderProfileCard, renderRankingCard } from "../apps/server/src/discord/visuals.js";

/** @typedef {Awaited<ReturnType<ReturnType<typeof import("../packages/core/src/index.js").createPlayerService>["listRanking"]>>} RankingPage */
/** @typedef {Awaited<ReturnType<ReturnType<typeof import("../packages/core/src/index.js").createPlayerService>["getProfile"]>>} PlayerView */

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const outputDir = fileURLToPath(new URL("../tmp/discord-ui/", import.meta.url));
process.chdir(rootDir);

const positions = /** @type {const} */ ([
  { id: "GOALKEEPER", namePt: "Goleiro", nameEs: "Portero" },
  { id: "DEFENDER", namePt: "Defensor", nameEs: "Defensor" },
  { id: "MIDFIELDER", namePt: "Meio-campista", nameEs: "Centrocampista" },
  { id: "FORWARD", namePt: "Atacante", nameEs: "Delantero" },
]);
const ranks = /** @type {const} */ ([
  {
    id: "HIGH_PERFORMANCE",
    minimumMmr: 1600,
    namePt: "Alto Rendimento",
    nameEs: "Alto Rendimiento",
  },
  { id: "PROFESSIONAL", minimumMmr: 1200, namePt: "Profissional", nameEs: "Profesional" },
  { id: "ACADEMY", minimumMmr: 800, namePt: "Base", nameEs: "Cantera" },
  { id: "AMATEUR", minimumMmr: 0, namePt: "Amador", nameEs: "Aficionado" },
]);
const names = [
  "Nina",
  "El Mago",
  "Chino",
  "Fênix",
  "Valentina",
  "Guardián",
  "Raptor",
  "Luna",
  "Trovão",
  "Cóndor",
];
/** @type {RankingPage["items"]} */
const items = names.map((displayName, index) => {
  const mmr = 1670 - index * 77;
  const rank = ranks.find((candidate) => mmr >= candidate.minimumMmr) ?? ranks[3];
  const wins = 15 - Math.floor(index / 2);
  const losses = 2 + index;
  return {
    id: `preview-${index + 1}`,
    rankingPosition: index + 1,
    discordUserId: String(1000 + index),
    displayName,
    position: positions[index % positions.length],
    mmr,
    rank,
    wins,
    losses,
    winRate: Math.round((wins / (wins + losses)) * 10_000) / 100,
  };
});
/** @type {RankingPage} */
const ranking = {
  page: 1,
  pageSize: 10,
  totalItems: 24,
  totalPages: 3,
  generatedAt: "2026-07-22T18:30:00.000Z",
  items,
};
/** @type {PlayerView} */
const profile = {
  ...items[1],
  rankingVisible: true,
  lastCompletedMatchAt: "2026-07-21T20:00:00.000Z",
  createdAt: "2026-07-01T12:00:00.000Z",
};

await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(`${outputDir}/score-mundial.png`, await renderRankingCard(ranking, "bilingual")),
  writeFile(`${outputDir}/perfil-pt.png`, await renderProfileCard(profile, "pt-BR")),
  writeFile(`${outputDir}/perfil-es.png`, await renderProfileCard(profile, "es-ES")),
]);

console.log(`Prévias criadas em ${outputDir}`);
