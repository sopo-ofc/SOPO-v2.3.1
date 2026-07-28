-- Liga de Clubes (RF-CLB) e contratação/transferência de jogadores (RF-CON).

CREATE TYPE "ClubOriginLanguage" AS ENUM ('ENGLISH', 'PORTUGUESE_SPANISH');

CREATE TYPE "ClubMonthlyMovement" AS ENUM (
    'PROMOTED',
    'RELEGATED',
    'FILL_PROMOTED',
    'STAYED',
    'RELEGATED_TO_WAITLIST',
    'PROMOTED_FROM_WAITLIST',
    'WAITLIST_STAYED'
);

CREATE TYPE "ClubHiringCandidacyStatus" AS ENUM (
    'SELECTING_CLUB',
    'SELECTING_POSITION',
    'AWAITING_DECISION',
    'APPROVED',
    'REJECTED',
    'CANCELLED',
    'EXPIRED',
    'SIGNED'
);

CREATE TYPE "ClubHiringVoteDecision" AS ENUM ('APPROVE', 'REJECT');

ALTER TABLE "Club"
    ADD COLUMN "originLanguage" "ClubOriginLanguage",
    ADD COLUMN "monthlyTitles" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "monthlyMatchWins" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "monthlyGoalsFor" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "monthlyGoalsAgainst" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "ClubMonthlyClosing" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "closingMonth" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "leagueBefore" "ClubLeague" NOT NULL,
    "leagueAfter" "ClubLeague" NOT NULL,
    "movement" "ClubMonthlyMovement" NOT NULL,
    "pointsFinal" INTEGER NOT NULL,
    "positionInLeague" INTEGER NOT NULL,
    "titles" INTEGER NOT NULL,
    "matchWins" INTEGER NOT NULL,
    "goalsFor" INTEGER NOT NULL,
    "goalsAgainst" INTEGER NOT NULL,
    "tieBreakNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubMonthlyClosing_pkey" PRIMARY KEY ("id")
);

-- Candidatura de contratação/transferência (RF-CON), aberta pelo post no fórum
-- "ENTRE PARA UM CLUBE" com título `/entrar-clube`, `/join-club` ou `/unirse-club`.
CREATE TABLE "ClubHiringCandidacy" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "privatePanelThreadId" TEXT,
    "candidateProfileId" TEXT NOT NULL,
    "activeCandidateProfileId" TEXT,
    "originClubId" TEXT,
    "destinationClubId" TEXT,
    "position" "PlayerPosition",
    "status" "ClubHiringCandidacyStatus" NOT NULL DEFAULT 'SELECTING_CLUB',
    "requiredLeadershipCaseId" TEXT,
    "approvedAt" TIMESTAMPTZ(3),
    "signatureExpiresAt" TIMESTAMPTZ(3),
    "decidedAt" TIMESTAMPTZ(3),
    "signedAt" TIMESTAMPTZ(3),
    "cancellationReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubHiringCandidacy_pkey" PRIMARY KEY ("id")
);

-- Voto de um diretor do clube de destino no painel privado de contratação (RF-CON-004).
CREATE TABLE "ClubHiringVote" (
    "id" TEXT NOT NULL,
    "candidacyId" TEXT NOT NULL,
    "directorProfileId" TEXT NOT NULL,
    "decision" "ClubHiringVoteDecision" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubHiringVote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClubRankingPanel" (
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "recoveredAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubRankingPanel_pkey" PRIMARY KEY ("guildId")
);

CREATE INDEX "Club_guildId_originLanguage_status_idx" ON "Club"("guildId", "originLanguage", "status");

CREATE UNIQUE INDEX "ClubMonthlyClosing_guildId_closingMonth_clubId_key"
    ON "ClubMonthlyClosing"("guildId", "closingMonth", "clubId");
CREATE INDEX "ClubMonthlyClosing_guildId_closingMonth_idx" ON "ClubMonthlyClosing"("guildId", "closingMonth");

CREATE UNIQUE INDEX "ClubHiringCandidacy_threadId_key" ON "ClubHiringCandidacy"("threadId");
CREATE UNIQUE INDEX "ClubHiringCandidacy_privatePanelThreadId_key" ON "ClubHiringCandidacy"("privatePanelThreadId");
CREATE UNIQUE INDEX "ClubHiringCandidacy_activeCandidateProfileId_key" ON "ClubHiringCandidacy"("activeCandidateProfileId");
CREATE UNIQUE INDEX "ClubHiringCandidacy_requiredLeadershipCaseId_key" ON "ClubHiringCandidacy"("requiredLeadershipCaseId");
CREATE UNIQUE INDEX "ClubHiringCandidacy_idempotencyKey_key" ON "ClubHiringCandidacy"("idempotencyKey");
CREATE INDEX "ClubHiringCandidacy_guildId_status_createdAt_idx" ON "ClubHiringCandidacy"("guildId", "status", "createdAt");
CREATE INDEX "ClubHiringCandidacy_destinationClubId_status_idx" ON "ClubHiringCandidacy"("destinationClubId", "status");
CREATE INDEX "ClubHiringCandidacy_signatureExpiresAt_idx" ON "ClubHiringCandidacy"("signatureExpiresAt");

CREATE UNIQUE INDEX "ClubHiringVote_candidacyId_directorProfileId_key"
    ON "ClubHiringVote"("candidacyId", "directorProfileId");
CREATE INDEX "ClubHiringVote_directorProfileId_idx" ON "ClubHiringVote"("directorProfileId");

CREATE UNIQUE INDEX "ClubRankingPanel_messageId_key" ON "ClubRankingPanel"("messageId");

ALTER TABLE "ClubMonthlyClosing"
    ADD CONSTRAINT "ClubMonthlyClosing_clubId_fkey"
    FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClubHiringCandidacy"
    ADD CONSTRAINT "ClubHiringCandidacy_candidateProfileId_fkey"
    FOREIGN KEY ("candidateProfileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubHiringCandidacy"
    ADD CONSTRAINT "ClubHiringCandidacy_activeCandidateProfileId_fkey"
    FOREIGN KEY ("activeCandidateProfileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubHiringCandidacy"
    ADD CONSTRAINT "ClubHiringCandidacy_originClubId_fkey"
    FOREIGN KEY ("originClubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubHiringCandidacy"
    ADD CONSTRAINT "ClubHiringCandidacy_destinationClubId_fkey"
    FOREIGN KEY ("destinationClubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubHiringCandidacy"
    ADD CONSTRAINT "ClubHiringCandidacy_requiredLeadershipCaseId_fkey"
    FOREIGN KEY ("requiredLeadershipCaseId") REFERENCES "ClubLeadershipCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClubHiringVote"
    ADD CONSTRAINT "ClubHiringVote_candidacyId_fkey"
    FOREIGN KEY ("candidacyId") REFERENCES "ClubHiringCandidacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubHiringVote"
    ADD CONSTRAINT "ClubHiringVote_directorProfileId_fkey"
    FOREIGN KEY ("directorProfileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
