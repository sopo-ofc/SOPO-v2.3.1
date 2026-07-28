-- CreateEnum
CREATE TYPE "ChampionshipLanguage" AS ENUM ('EN', 'ES_BR');

-- CreateEnum
CREATE TYPE "ChampionshipState" AS ENUM (
    'ENROLLING',
    'SCHEDULING',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED'
);

-- CreateEnum
CREATE TYPE "ChampionshipEntryStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ChampionshipMatchState" AS ENUM (
    'PENDING',
    'SCHEDULED',
    'IN_PROGRESS',
    'AWAITING_RESULT',
    'RESULT_DISPUTED',
    'COMPLETED',
    'WALKOVER'
);

-- CreateEnum
CREATE TYPE "ChampionshipDecisionType" AS ENUM ('REGULATION', 'GOLDEN_GOAL', 'PENALTIES', 'WALKOVER');

-- CreateTable
CREATE TABLE "Championship" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "language" "ChampionshipLanguage" NOT NULL,
    "teamSize" INTEGER NOT NULL,
    "state" "ChampionshipState" NOT NULL DEFAULT 'ENROLLING',
    "createdByDiscordUserId" TEXT NOT NULL,
    "foundersChannelId" TEXT,
    "championClubId" TEXT,
    "frozenAt" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "cancelledReason" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Championship_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Championship_teamSize_check" CHECK ("teamSize" IN (5, 6))
);

-- CreateTable
CREATE TABLE "ChampionshipEntry" (
    "id" TEXT NOT NULL,
    "championshipId" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "status" "ChampionshipEntryStatus" NOT NULL DEFAULT 'PENDING',
    "enrolledByDiscordUserId" TEXT NOT NULL,
    "decidedByDiscordUserId" TEXT,
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChampionshipEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChampionshipMatch" (
    "id" TEXT NOT NULL,
    "championshipId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "day" INTEGER NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3),
    "homeClubId" TEXT,
    "awayClubId" TEXT,
    "homeScore" INTEGER,
    "awayScore" INTEGER,
    "winnerClubId" TEXT,
    "decisionType" "ChampionshipDecisionType",
    "state" "ChampionshipMatchState" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChampionshipMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Championship_guildId_language_state_idx" ON "Championship"("guildId", "language", "state");

-- CreateIndex
CREATE INDEX "Championship_state_idx" ON "Championship"("state");

-- CreateIndex
CREATE UNIQUE INDEX "ChampionshipEntry_championshipId_clubId_key" ON "ChampionshipEntry"("championshipId", "clubId");

-- CreateIndex
CREATE INDEX "ChampionshipEntry_clubId_idx" ON "ChampionshipEntry"("clubId");

-- CreateIndex
CREATE INDEX "ChampionshipEntry_championshipId_status_idx" ON "ChampionshipEntry"("championshipId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ChampionshipMatch_championshipId_slot_key" ON "ChampionshipMatch"("championshipId", "slot");

-- CreateIndex
CREATE INDEX "ChampionshipMatch_championshipId_state_idx" ON "ChampionshipMatch"("championshipId", "state");

-- AddForeignKey
ALTER TABLE "ChampionshipEntry"
    ADD CONSTRAINT "ChampionshipEntry_championshipId_fkey"
    FOREIGN KEY ("championshipId") REFERENCES "Championship"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChampionshipEntry"
    ADD CONSTRAINT "ChampionshipEntry_clubId_fkey"
    FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChampionshipMatch"
    ADD CONSTRAINT "ChampionshipMatch_championshipId_fkey"
    FOREIGN KEY ("championshipId") REFERENCES "Championship"("id") ON DELETE CASCADE ON UPDATE CASCADE;
