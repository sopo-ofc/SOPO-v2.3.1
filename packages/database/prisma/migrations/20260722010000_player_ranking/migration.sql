CREATE TYPE "PlayerProfileStatus" AS ENUM ('ACTIVE', 'ANONYMIZED');
CREATE TYPE "PlayerPosition" AS ENUM ('GOALKEEPER', 'DEFENDER', 'MIDFIELDER', 'FORWARD');
CREATE TYPE "MmrEntryReason" AS ENUM (
    'PROFILE_CREATED',
    'MATCH_RESULT',
    'TOURNAMENT_RESULT',
    'PENALTY',
    'ADMIN_ADJUSTMENT',
    'REVERSAL'
);
CREATE TYPE "PlayerPositionChangeReason" AS ENUM (
    'PROFILE_CREATED',
    'SELF_SERVICE',
    'RECRUITMENT'
);
CREATE TYPE "PlayerActivityType" AS ENUM (
    'PROFILE_CREATED',
    'POSITION_CHANGED',
    'MATCH_COMPLETED',
    'RANKING_HIDDEN',
    'RANKING_RESTORED',
    'PROFILE_ANONYMIZED'
);

CREATE TABLE "PlayerProfile" (
    "id" TEXT NOT NULL,
    "anonymousId" TEXT NOT NULL,
    "discordUserId" TEXT,
    "displayName" TEXT,
    "status" "PlayerProfileStatus" NOT NULL DEFAULT 'ACTIVE',
    "position" "PlayerPosition" NOT NULL,
    "mmr" INTEGER NOT NULL DEFAULT 500,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "activeMatchLockCount" INTEGER NOT NULL DEFAULT 0,
    "rankingVisible" BOOLEAN NOT NULL DEFAULT true,
    "lastCompletedMatchAt" TIMESTAMPTZ(3),
    "inactiveSince" TIMESTAMPTZ(3),
    "anonymizedAt" TIMESTAMPTZ(3),
    "creationIdempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlayerProfile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlayerProfile_mmr_check" CHECK ("mmr" >= 0),
    CONSTRAINT "PlayerProfile_statistics_check" CHECK ("wins" >= 0 AND "losses" >= 0),
    CONSTRAINT "PlayerProfile_match_lock_check" CHECK ("activeMatchLockCount" >= 0),
    CONSTRAINT "PlayerProfile_identity_check" CHECK (
        ("status" = 'ACTIVE' AND "discordUserId" IS NOT NULL AND "displayName" IS NOT NULL AND "anonymizedAt" IS NULL)
        OR
        ("status" = 'ANONYMIZED' AND "discordUserId" IS NULL AND "displayName" IS NULL AND "rankingVisible" = false AND "anonymizedAt" IS NOT NULL)
    )
);

CREATE TABLE "MmrLedgerEntry" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "requestedAmount" INTEGER NOT NULL,
    "appliedAmount" INTEGER NOT NULL,
    "balanceBefore" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "reason" "MmrEntryReason" NOT NULL,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "actorDiscordId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "reversalOfId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MmrLedgerEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MmrLedgerEntry_balance_check" CHECK (
        "balanceBefore" >= 0
        AND "balanceAfter" >= 0
        AND "balanceAfter" = "balanceBefore" + "appliedAmount"
    )
);

CREATE TABLE "PlayerPositionChange" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "fromPosition" "PlayerPosition",
    "toPosition" "PlayerPosition" NOT NULL,
    "reason" "PlayerPositionChangeReason" NOT NULL,
    "actorDiscordId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlayerPositionChange_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlayerActivityEvent" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "type" "PlayerActivityType" NOT NULL,
    "idempotencyKey" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlayerActivityEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlayerRankingPanel" (
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "recoveredAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlayerRankingPanel_pkey" PRIMARY KEY ("guildId")
);

CREATE UNIQUE INDEX "PlayerProfile_anonymousId_key" ON "PlayerProfile"("anonymousId");
CREATE UNIQUE INDEX "PlayerProfile_discordUserId_key" ON "PlayerProfile"("discordUserId");
CREATE UNIQUE INDEX "PlayerProfile_creationIdempotencyKey_key" ON "PlayerProfile"("creationIdempotencyKey");
CREATE INDEX "PlayerProfile_status_rankingVisible_mmr_idx" ON "PlayerProfile"("status", "rankingVisible", "mmr");
CREATE INDEX "PlayerProfile_lastCompletedMatchAt_idx" ON "PlayerProfile"("lastCompletedMatchAt");
CREATE INDEX "PlayerProfile_createdAt_idx" ON "PlayerProfile"("createdAt");

CREATE UNIQUE INDEX "MmrLedgerEntry_idempotencyKey_key" ON "MmrLedgerEntry"("idempotencyKey");
CREATE INDEX "MmrLedgerEntry_profileId_createdAt_idx" ON "MmrLedgerEntry"("profileId", "createdAt");
CREATE INDEX "MmrLedgerEntry_sourceType_sourceId_idx" ON "MmrLedgerEntry"("sourceType", "sourceId");
CREATE INDEX "MmrLedgerEntry_reversalOfId_idx" ON "MmrLedgerEntry"("reversalOfId");

CREATE UNIQUE INDEX "PlayerPositionChange_idempotencyKey_key" ON "PlayerPositionChange"("idempotencyKey");
CREATE INDEX "PlayerPositionChange_profileId_createdAt_idx" ON "PlayerPositionChange"("profileId", "createdAt");

CREATE UNIQUE INDEX "PlayerActivityEvent_idempotencyKey_key" ON "PlayerActivityEvent"("idempotencyKey");
CREATE INDEX "PlayerActivityEvent_profileId_createdAt_idx" ON "PlayerActivityEvent"("profileId", "createdAt");
CREATE INDEX "PlayerActivityEvent_type_createdAt_idx" ON "PlayerActivityEvent"("type", "createdAt");

CREATE UNIQUE INDEX "PlayerRankingPanel_messageId_key" ON "PlayerRankingPanel"("messageId");

ALTER TABLE "MmrLedgerEntry"
    ADD CONSTRAINT "MmrLedgerEntry_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MmrLedgerEntry"
    ADD CONSTRAINT "MmrLedgerEntry_reversalOfId_fkey"
    FOREIGN KEY ("reversalOfId") REFERENCES "MmrLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlayerPositionChange"
    ADD CONSTRAINT "PlayerPositionChange_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlayerActivityEvent"
    ADD CONSTRAINT "PlayerActivityEvent_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
