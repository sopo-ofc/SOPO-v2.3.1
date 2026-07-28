CREATE TYPE "ClubLeadershipCaseType" AS ENUM (
    'DIRECTOR_SUBSTITUTION',
    'FOUNDER_SUCCESSION'
);

CREATE TYPE "ClubLeadershipCaseStatus" AS ENUM (
    'PENDING',
    'APPROVED',
    'EXPIRED',
    'CANCELLED'
);

CREATE TYPE "ClubBoardVoteDecision" AS ENUM ('REMOVE', 'KEEP');

CREATE TABLE "ClubLeadershipCase" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "type" "ClubLeadershipCaseType" NOT NULL,
    "outgoingProfileId" TEXT,
    "nomineeProfileId" TEXT,
    "nomineeAcceptedAt" TIMESTAMPTZ(3),
    "initiatedByDiscordUserId" TEXT,
    "mandatory" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMPTZ(3),
    "status" "ClubLeadershipCaseStatus" NOT NULL DEFAULT 'PENDING',
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubLeadershipCase_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClubLeadershipCase_mandatory_deadline_check" CHECK (
        NOT "mandatory" OR "expiresAt" IS NOT NULL
    ),
    CONSTRAINT "ClubLeadershipCase_succession_mandatory_check" CHECK (
        "type" <> 'FOUNDER_SUCCESSION' OR ("mandatory" AND "expiresAt" IS NOT NULL)
    ),
    CONSTRAINT "ClubLeadershipCase_decision_check" CHECK (
        ("status" = 'PENDING' AND "decidedAt" IS NULL)
        OR
        ("status" <> 'PENDING' AND "decidedAt" IS NOT NULL)
    )
);

CREATE TABLE "ClubLeadershipCaseApproval" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "directorProfileId" TEXT NOT NULL,
    "nomineeProfileId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubLeadershipCaseApproval_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClubBoardRemovalCase" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "targetMembershipId" TEXT NOT NULL,
    "proposedByDiscordUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ClubLeadershipCaseStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubBoardRemovalCase_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClubBoardRemovalCase_reason_check" CHECK (length(trim("reason")) > 0),
    CONSTRAINT "ClubBoardRemovalCase_decision_check" CHECK (
        ("status" = 'PENDING' AND "decidedAt" IS NULL)
        OR
        ("status" <> 'PENDING' AND "decidedAt" IS NOT NULL)
    )
);

CREATE TABLE "ClubBoardRemovalVote" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "voterDiscordUserId" TEXT NOT NULL,
    "decision" "ClubBoardVoteDecision" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubBoardRemovalVote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ClubLeadershipCase_clubId_type_status_idx"
    ON "ClubLeadershipCase"("clubId", "type", "status");
CREATE INDEX "ClubLeadershipCase_expiresAt_idx" ON "ClubLeadershipCase"("expiresAt");

CREATE UNIQUE INDEX "ClubLeadershipCaseApproval_caseId_directorProfileId_key"
    ON "ClubLeadershipCaseApproval"("caseId", "directorProfileId");

CREATE INDEX "ClubBoardRemovalCase_clubId_status_idx"
    ON "ClubBoardRemovalCase"("clubId", "status");
CREATE INDEX "ClubBoardRemovalCase_expiresAt_idx" ON "ClubBoardRemovalCase"("expiresAt");

CREATE UNIQUE INDEX "ClubBoardRemovalVote_caseId_voterDiscordUserId_key"
    ON "ClubBoardRemovalVote"("caseId", "voterDiscordUserId");

ALTER TABLE "ClubLeadershipCase"
    ADD CONSTRAINT "ClubLeadershipCase_clubId_fkey"
    FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubLeadershipCaseApproval"
    ADD CONSTRAINT "ClubLeadershipCaseApproval_caseId_fkey"
    FOREIGN KEY ("caseId") REFERENCES "ClubLeadershipCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubBoardRemovalCase"
    ADD CONSTRAINT "ClubBoardRemovalCase_clubId_fkey"
    FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubBoardRemovalCase"
    ADD CONSTRAINT "ClubBoardRemovalCase_targetMembershipId_fkey"
    FOREIGN KEY ("targetMembershipId") REFERENCES "ClubMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubBoardRemovalVote"
    ADD CONSTRAINT "ClubBoardRemovalVote_caseId_fkey"
    FOREIGN KEY ("caseId") REFERENCES "ClubBoardRemovalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
