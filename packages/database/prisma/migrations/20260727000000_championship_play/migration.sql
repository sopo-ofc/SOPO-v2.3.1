-- Camada de disputa do campeonato (RF-CAM-006 a RF-CAM-011): escalações, registros de resultado por
-- clube, sala do jogo e um índice único parcial que garante, no banco, no máximo um campeonato ativo
-- por (guildId, language). Complementa a fundação de 20260726000000_championships.

-- CreateEnum
CREATE TYPE "ChampionshipLineupRole" AS ENUM ('STARTER', 'RESERVE');

-- AlterTable: sala do jogo (RF-CAM-006) e marcos de check-in/aplicação do resultado.
ALTER TABLE "ChampionshipMatch"
    ADD COLUMN "roomName" TEXT,
    ADD COLUMN "roomPassword" TEXT,
    ADD COLUMN "checkInOpenedAt" TIMESTAMPTZ(3),
    ADD COLUMN "resultAppliedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "ChampionshipLineup" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "role" "ChampionshipLineupRole" NOT NULL DEFAULT 'STARTER',
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "confirmedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChampionshipLineup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChampionshipResultSubmission" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "reportingClubId" TEXT NOT NULL,
    "winnerClubId" TEXT NOT NULL,
    "homeScore" INTEGER NOT NULL,
    "awayScore" INTEGER NOT NULL,
    "decisionType" "ChampionshipDecisionType" NOT NULL,
    "submittedByDiscordUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChampionshipResultSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChampionshipLineup_matchId_profileId_key" ON "ChampionshipLineup"("matchId", "profileId");

-- CreateIndex
CREATE INDEX "ChampionshipLineup_matchId_clubId_idx" ON "ChampionshipLineup"("matchId", "clubId");

-- CreateIndex
CREATE INDEX "ChampionshipLineup_profileId_idx" ON "ChampionshipLineup"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "ChampionshipResultSubmission_matchId_reportingClubId_key" ON "ChampionshipResultSubmission"("matchId", "reportingClubId");

-- CreateIndex
CREATE INDEX "ChampionshipResultSubmission_matchId_idx" ON "ChampionshipResultSubmission"("matchId");

-- CreateIndex: no máximo um campeonato NÃO terminal por (guildId, language) — RF-CAM (um por idioma).
CREATE UNIQUE INDEX "Championship_active_language_key" ON "Championship"("guildId", "language") WHERE "state" NOT IN ('COMPLETED', 'CANCELLED');

-- AddForeignKey
ALTER TABLE "ChampionshipLineup"
    ADD CONSTRAINT "ChampionshipLineup_matchId_fkey"
    FOREIGN KEY ("matchId") REFERENCES "ChampionshipMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChampionshipLineup"
    ADD CONSTRAINT "ChampionshipLineup_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChampionshipResultSubmission"
    ADD CONSTRAINT "ChampionshipResultSubmission_matchId_fkey"
    FOREIGN KEY ("matchId") REFERENCES "ChampionshipMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
