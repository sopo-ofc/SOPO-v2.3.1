-- Desafios amistosos entre clubes (RF-DES, 2.0.0): um fundador abre um desafio no canal dos
-- fundadores, outro clube aceita, jogam e o resultado é confirmado pelos dois lados. Entra no
-- histórico dos dois clubes. Amistoso: não altera pontos de liga nem MMR. Ids de clube sem FK
-- própria (como em ChampionshipMatch) — a integridade fica no serviço.
CREATE TYPE "ClubChallengeStatus" AS ENUM ('OPEN', 'ACCEPTED', 'PLAYED', 'DECLINED', 'CANCELLED');

CREATE TABLE "ClubChallenge" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "challengerClubId" TEXT NOT NULL,
    "opponentClubId" TEXT,
    "targetLeague" "ClubLeague",
    "status" "ClubChallengeStatus" NOT NULL DEFAULT 'OPEN',
    "note" TEXT,
    "challengerScore" INTEGER,
    "opponentScore" INTEGER,
    "winnerClubId" TEXT,
    "reportedByDiscordUserId" TEXT,
    "reportedByClubId" TEXT,
    "reportChallengerScore" INTEGER,
    "reportOpponentScore" INTEGER,
    "channelId" TEXT,
    "messageId" TEXT,
    "createdByDiscordUserId" TEXT NOT NULL,
    "acceptedByDiscordUserId" TEXT,
    "acceptedAt" TIMESTAMPTZ(3),
    "reportedAt" TIMESTAMPTZ(3),
    "playedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ClubChallenge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClubChallenge_messageId_key" ON "ClubChallenge"("messageId");
CREATE INDEX "ClubChallenge_guildId_status_createdAt_idx" ON "ClubChallenge"("guildId", "status", "createdAt");
CREATE INDEX "ClubChallenge_challengerClubId_status_idx" ON "ClubChallenge"("challengerClubId", "status");
CREATE INDEX "ClubChallenge_opponentClubId_status_idx" ON "ClubChallenge"("opponentClubId", "status");
CREATE INDEX "ClubChallenge_winnerClubId_idx" ON "ClubChallenge"("winnerClubId");
