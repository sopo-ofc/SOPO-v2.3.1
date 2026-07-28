import { z } from "zod";

export const serviceStateSchema = z.enum(["disabled", "starting", "connected", "ready", "error"]);

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  name: z.literal("SOPO"),
  version: z.string().min(1),
  timestamp: z.string().datetime(),
  services: z.object({
    api: serviceStateSchema,
    database: serviceStateSchema,
    discord: serviceStateSchema,
    jobs: serviceStateSchema,
  }),
});

export const playerPositionIdSchema = z.enum(["GOALKEEPER", "DEFENDER", "MIDFIELDER", "FORWARD"]);

export const playerRankIdSchema = z.enum([
  "AMATEUR",
  "ACADEMY",
  "SEMI_PRO",
  "PROFESSIONAL",
  "STAR",
  "HIGH_PERFORMANCE",
]);

export const playerPositionSchema = z.object({
  id: playerPositionIdSchema,
  namePt: z.string().min(1),
  nameEs: z.string().min(1),
  nameEn: z.string().min(1),
  nameRu: z.string().min(1).optional(),
  nameDe: z.string().min(1).optional(),
  nameIt: z.string().min(1).optional(),
  nameFr: z.string().min(1).optional(),
  nameJa: z.string().min(1).optional(),
});

export const playerRankSchema = z.object({
  id: playerRankIdSchema,
  minimumMmr: z.number().int().nonnegative(),
  namePt: z.string().min(1),
  nameEs: z.string().min(1),
  nameEn: z.string().min(1),
  nameRu: z.string().min(1).optional(),
  nameDe: z.string().min(1).optional(),
  nameIt: z.string().min(1).optional(),
  nameFr: z.string().min(1).optional(),
  nameJa: z.string().min(1).optional(),
});

export const playerRankingItemSchema = z.object({
  id: z.string().min(1),
  rankingPosition: z.number().int().positive(),
  discordUserId: z.string().min(1),
  displayName: z.string().min(1),
  discordAvatarUrl: z.string().nullable().optional(),
  position: playerPositionSchema,
  mmr: z.number().int().nonnegative(),
  rank: playerRankSchema,
  wins: z.number().int().nonnegative(),
  losses: z.number().int().nonnegative(),
  winRate: z.number().min(0).max(100),
});

export const playerRankingResponseSchema = z.object({
  page: z.number().int().positive(),
  pageSize: z.number().int().min(1).max(10),
  totalItems: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
  generatedAt: z.string().datetime(),
  items: z.array(playerRankingItemSchema).max(10),
});

// Visão Steam do perfil (2.0.0). União discriminada por `linked`: sem vínculo é só `{linked:false}`;
// com vínculo traz selo (linked), "jogando agora", conquistas e totais de carreira.
export const steamProfileViewSchema = z.discriminatedUnion("linked", [
  z.object({ linked: z.literal(false) }),
  z.object({
    linked: z.literal(true),
    personaName: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    profileUrl: z.string().nullable(),
    linkedAt: z.string().datetime().nullable(),
    playingThisGame: z.boolean(),
    playingName: z.string().nullable(),
    achievements: z
      .object({
        unlocked: z.number().int().nonnegative(),
        total: z.number().int().nonnegative(),
      })
      .nullable(),
    stats: z.array(z.object({ name: z.string(), value: z.number() })).max(12),
    ownsGame: z.boolean(),
    playtimeMinutes: z.number().nonnegative().nullable(),
  }),
]);

export const playerProfileResponseSchema = playerRankingItemSchema
  .omit({ rankingPosition: true })
  .extend({
    rankingPosition: z.number().int().positive().nullable(),
    rankingVisible: z.boolean(),
    lastCompletedMatchAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
    steam: steamProfileViewSchema,
  });

export const playerRankingQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(10).default(10),
});

export const discordUserIdParamsSchema = z.object({
  discordUserId: z.string().regex(/^\d{1,32}$/),
});

// ───────────────────────────── Campeonatos (RF-CAM) ─────────────────────────────
// Contrato de leitura do placar ao vivo (`GET /api/championships`), consumido pelo app web. `format`
// (2.0.0) diz se a disputa é mata-mata de ida e volta (KNOCKOUT, 14 partidas agrupadas em confrontos
// pelo slot da volta com sufixo "V") ou liga de pontos corridos (ROUND_ROBIN, tabela de classificação).

export const championshipFormatSchema = z.enum(["KNOCKOUT", "ROUND_ROBIN"]);

export const championshipStateSchema = z.enum([
  "ENROLLING",
  "SCHEDULING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

export const championshipMatchStateSchema = z.enum([
  "PENDING",
  "SCHEDULED",
  "IN_PROGRESS",
  "AWAITING_RESULT",
  "RESULT_DISPUTED",
  "COMPLETED",
  "WALKOVER",
]);

export const championshipDecisionTypeSchema = z.enum([
  "REGULATION",
  "GOLDEN_GOAL",
  "PENALTIES",
  "WALKOVER",
]);

/** Referência enxuta de clube usada nos DTOs de campeonato. */
export const championshipClubRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});

export const championshipMatchSchema = z.object({
  slot: z.string().min(1),
  day: z.number().int().nullable(),
  state: championshipMatchStateSchema,
  scheduledAt: z.string().datetime().nullable(),
  homeClub: championshipClubRefSchema.nullable(),
  awayClub: championshipClubRefSchema.nullable(),
  winnerClub: championshipClubRefSchema.nullable(),
  homeScore: z.number().int().nullable(),
  awayScore: z.number().int().nullable(),
  decisionType: championshipDecisionTypeSchema.nullable(),
  resultAppliedAt: z.string().datetime().nullable(),
});

/** Uma linha da tabela de classificação da liga (mesma forma de `computeLeagueStandings`). */
export const championshipStandingSchema = z.object({
  clubId: z.string().min(1),
  club: championshipClubRefSchema.nullable(),
  played: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  losses: z.number().int().nonnegative(),
  goalsFor: z.number().int(),
  goalsAgainst: z.number().int(),
  goalDiff: z.number().int(),
  points: z.number().int(),
});

export const championshipSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullable(),
  prize: z.string().nullable(),
  language: z.enum(["EN", "ES_BR", "EU"]),
  teamSize: z.number().int(),
  format: championshipFormatSchema,
  state: championshipStateSchema,
  championClub: championshipClubRefSchema.nullable(),
  approvedClubs: z.array(championshipClubRefSchema.nullable()),
  matches: z.array(championshipMatchSchema),
  /** Só vem preenchida no formato ROUND_ROBIN; no mata-mata é uma lista vazia. */
  standings: z.array(championshipStandingSchema),
});

export const championshipsResponseSchema = z.object({
  generatedAt: z.string().datetime(),
  championships: z.array(championshipSchema),
});
