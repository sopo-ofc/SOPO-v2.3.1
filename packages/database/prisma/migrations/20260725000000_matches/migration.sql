-- CreateEnum
CREATE TYPE "MatchMode" AS ENUM ('MIX', 'NORMAL');

-- CreateEnum
CREATE TYPE "MatchTeam" AS ENUM ('TEAM_A', 'TEAM_B');

-- CreateEnum
CREATE TYPE "MatchQueueState" AS ENUM (
    'FILLING',
    'CHECK_IN',
    'TEAM_FORMATION',
    'READY_CHECK',
    'IN_PROGRESS',
    'VOTING',
    'UNDER_REVIEW',
    'COMPLETED',
    'CANCELLED'
);

-- CreateTable
CREATE TABLE "MatchQueue" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "queueNumber" SERIAL NOT NULL,
    "forumThreadId" TEXT NOT NULL,
    "teamSize" INTEGER NOT NULL,
    "mode" "MatchMode" NOT NULL,
    "state" "MatchQueueState" NOT NULL DEFAULT 'FILLING',
    "creatorDiscordUserId" TEXT NOT NULL,
    "roomName" TEXT,
    "password" TEXT,
    "teamAChannelId" TEXT,
    "teamBChannelId" TEXT,
    "filledAt" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3),
    "votingOpenedAt" TIMESTAMPTZ(3),
    "winningTeam" "MatchTeam",
    "mmrRoll" INTEGER,
    "resultAppliedAt" TIMESTAMPTZ(3),
    "cancelledReason" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MatchQueue_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MatchQueue_teamSize_check" CHECK ("teamSize" IN (5, 6))
);

-- CreateTable
CREATE TABLE "MatchParticipant" (
    "id" TEXT NOT NULL,
    "queueId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "isCreator" BOOLEAN NOT NULL DEFAULT false,
    "isGoalkeeper" BOOLEAN NOT NULL DEFAULT false,
    "team" "MatchTeam",
    "checkedInAt" TIMESTAMPTZ(3),
    "readyAt" TIMESTAMPTZ(3),
    "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MatchParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchVote" (
    "id" TEXT NOT NULL,
    "queueId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "votedTeam" "MatchTeam" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MatchVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchPlayerLockout" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "until" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MatchPlayerLockout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MatchQueue_queueNumber_key" ON "MatchQueue"("queueNumber");

-- CreateIndex
CREATE UNIQUE INDEX "MatchQueue_forumThreadId_key" ON "MatchQueue"("forumThreadId");

-- CreateIndex
CREATE INDEX "MatchQueue_guildId_state_idx" ON "MatchQueue"("guildId", "state");

-- CreateIndex
CREATE INDEX "MatchQueue_state_idx" ON "MatchQueue"("state");

-- CreateIndex
CREATE UNIQUE INDEX "MatchParticipant_queueId_profileId_key" ON "MatchParticipant"("queueId", "profileId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchParticipant_queueId_discordUserId_key" ON "MatchParticipant"("queueId", "discordUserId");

-- CreateIndex
CREATE INDEX "MatchParticipant_profileId_idx" ON "MatchParticipant"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchVote_queueId_profileId_key" ON "MatchVote"("queueId", "profileId");

-- CreateIndex
CREATE INDEX "MatchVote_queueId_idx" ON "MatchVote"("queueId");

-- CreateIndex
CREATE INDEX "MatchPlayerLockout_discordUserId_until_idx" ON "MatchPlayerLockout"("discordUserId", "until");

-- CreateIndex
CREATE INDEX "MatchPlayerLockout_profileId_idx" ON "MatchPlayerLockout"("profileId");

-- AddForeignKey
ALTER TABLE "MatchParticipant"
    ADD CONSTRAINT "MatchParticipant_queueId_fkey"
    FOREIGN KEY ("queueId") REFERENCES "MatchQueue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchParticipant"
    ADD CONSTRAINT "MatchParticipant_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchVote"
    ADD CONSTRAINT "MatchVote_queueId_fkey"
    FOREIGN KEY ("queueId") REFERENCES "MatchQueue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchVote"
    ADD CONSTRAINT "MatchVote_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchPlayerLockout"
    ADD CONSTRAINT "MatchPlayerLockout_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
