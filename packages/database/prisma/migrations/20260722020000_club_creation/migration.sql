CREATE TYPE "ClubStatus" AS ENUM (
    'PROVISIONING',
    'ACTIVE',
    'DISSOLVING',
    'DISSOLVED'
);

CREATE TYPE "ClubLeague" AS ENUM (
    'LEAGUE_A',
    'LEAGUE_B',
    'LEAGUE_C',
    'LEAGUE_D',
    'WAITING_LEAGUE_D'
);

CREATE TYPE "ClubCreationStatus" AS ENUM (
    'DRAFT',
    'SELECTING_MEMBERS',
    'SELECTING_DIRECTORS',
    'AWAITING_CONSENT',
    'PENDING_ADMIN',
    'PROVISIONING',
    'COMPLETED',
    'REJECTED',
    'CANCELLED',
    'EXPIRED'
);

CREATE TYPE "ClubInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

CREATE TABLE "Club" (
    "id" TEXT NOT NULL,
    "anonymousId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT,
    "normalizedName" TEXT,
    "activeNameKey" TEXT,
    "colorHex" TEXT,
    "status" "ClubStatus" NOT NULL DEFAULT 'PROVISIONING',
    "league" "ClubLeague" NOT NULL DEFAULT 'LEAGUE_D',
    "clubPoints" INTEGER NOT NULL DEFAULT 0,
    "discordRoleId" TEXT,
    "discordCategoryId" TEXT,
    "discordTextChannelId" TEXT,
    "discordVoiceChannelId" TEXT,
    "memberRegularizationStartedAt" TIMESTAMPTZ(3),
    "memberRegularizationDueAt" TIMESTAMPTZ(3),
    "leadershipRegularizationStartedAt" TIMESTAMPTZ(3),
    "leadershipRegularizationDueAt" TIMESTAMPTZ(3),
    "provisioningAttempts" INTEGER NOT NULL DEFAULT 0,
    "provisioningLastError" TEXT,
    "approvedAt" TIMESTAMPTZ(3) NOT NULL,
    "dissolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Club_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Club_color_check" CHECK ("colorHex" IS NULL OR "colorHex" ~ '^#[0-9A-F]{6}$'),
    CONSTRAINT "Club_points_check" CHECK ("clubPoints" >= 0),
    CONSTRAINT "Club_provisioning_attempts_check" CHECK ("provisioningAttempts" >= 0),
    CONSTRAINT "Club_member_regularization_check" CHECK (
        ("memberRegularizationStartedAt" IS NULL AND "memberRegularizationDueAt" IS NULL)
        OR
        ("memberRegularizationStartedAt" IS NOT NULL AND "memberRegularizationDueAt" IS NOT NULL
            AND "memberRegularizationDueAt" > "memberRegularizationStartedAt")
    ),
    CONSTRAINT "Club_leadership_regularization_check" CHECK (
        ("leadershipRegularizationStartedAt" IS NULL AND "leadershipRegularizationDueAt" IS NULL)
        OR
        ("leadershipRegularizationStartedAt" IS NOT NULL AND "leadershipRegularizationDueAt" IS NOT NULL
            AND "leadershipRegularizationDueAt" > "leadershipRegularizationStartedAt")
    ),
    CONSTRAINT "Club_identity_check" CHECK (
        (
            "status" <> 'DISSOLVED'
            AND "name" IS NOT NULL
            AND "normalizedName" IS NOT NULL
            AND "activeNameKey" IS NOT NULL
            AND "colorHex" IS NOT NULL
            AND "dissolvedAt" IS NULL
        )
        OR
        (
            "status" = 'DISSOLVED'
            AND "name" IS NULL
            AND "normalizedName" IS NULL
            AND "activeNameKey" IS NULL
            AND "colorHex" IS NULL
            AND "discordRoleId" IS NULL
            AND "discordCategoryId" IS NULL
            AND "discordTextChannelId" IS NULL
            AND "discordVoiceChannelId" IS NULL
            AND "dissolvedAt" IS NOT NULL
        )
    ),
    CONSTRAINT "Club_active_resources_check" CHECK (
        "status" <> 'ACTIVE'
        OR (
            "discordRoleId" IS NOT NULL
            AND "discordCategoryId" IS NOT NULL
            AND "discordTextChannelId" IS NOT NULL
            AND "discordVoiceChannelId" IS NOT NULL
        )
    )
);

CREATE TABLE "ClubMembership" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "isFounder" BOOLEAN NOT NULL DEFAULT false,
    "isDirector" BOOLEAN NOT NULL DEFAULT false,
    "joinedAt" TIMESTAMPTZ(3) NOT NULL,
    "leftAt" TIMESTAMPTZ(3),
    "departureReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubMembership_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClubMembership_leadership_check" CHECK (NOT "isFounder" OR "isDirector"),
    CONSTRAINT "ClubMembership_departure_check" CHECK (
        ("leftAt" IS NULL AND "departureReason" IS NULL)
        OR
        ("leftAt" IS NOT NULL AND "departureReason" IS NOT NULL)
    )
);

CREATE TABLE "ClubCreationRequest" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "founderProfileId" TEXT NOT NULL,
    "activeFounderProfileId" TEXT,
    "name" TEXT,
    "normalizedName" TEXT,
    "activeNameKey" TEXT,
    "colorHex" TEXT,
    "status" "ClubCreationStatus" NOT NULL DEFAULT 'DRAFT',
    "draftExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consentExpiresAt" TIMESTAMPTZ(3),
    "adminMessageId" TEXT,
    "adminDiscordUserId" TEXT,
    "decisionReason" TEXT,
    "cancellationReason" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "clubId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubCreationRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClubCreationRequest_color_check" CHECK (
        "colorHex" IS NULL OR "colorHex" ~ '^#[0-9A-F]{6}$'
    ),
    CONSTRAINT "ClubCreationRequest_consent_check" CHECK (
        "consentExpiresAt" IS NULL OR "consentExpiresAt" > "createdAt"
    )
);

CREATE TABLE "ClubCreationInvitation" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "isDirector" BOOLEAN NOT NULL DEFAULT false,
    "status" "ClubInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "deliveryChannelId" TEXT,
    "deliveryMessageId" TEXT,
    "deliveredAt" TIMESTAMPTZ(3),
    "respondedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubCreationInvitation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClubCreationInvitation_response_check" CHECK (
        ("status" = 'PENDING' AND "respondedAt" IS NULL)
        OR
        ("status" <> 'PENDING' AND "respondedAt" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "Club_anonymousId_key" ON "Club"("anonymousId");
CREATE UNIQUE INDEX "Club_activeNameKey_key" ON "Club"("activeNameKey");
CREATE UNIQUE INDEX "Club_discordRoleId_key" ON "Club"("discordRoleId");
CREATE UNIQUE INDEX "Club_discordCategoryId_key" ON "Club"("discordCategoryId");
CREATE UNIQUE INDEX "Club_discordTextChannelId_key" ON "Club"("discordTextChannelId");
CREATE UNIQUE INDEX "Club_discordVoiceChannelId_key" ON "Club"("discordVoiceChannelId");
CREATE INDEX "Club_guildId_status_league_clubPoints_idx"
    ON "Club"("guildId", "status", "league", "clubPoints");
CREATE INDEX "Club_memberRegularizationDueAt_idx" ON "Club"("memberRegularizationDueAt");
CREATE INDEX "Club_leadershipRegularizationDueAt_idx" ON "Club"("leadershipRegularizationDueAt");
CREATE INDEX "Club_approvedAt_idx" ON "Club"("approvedAt");

CREATE INDEX "ClubMembership_clubId_leftAt_idx" ON "ClubMembership"("clubId", "leftAt");
CREATE INDEX "ClubMembership_profileId_leftAt_idx" ON "ClubMembership"("profileId", "leftAt");
CREATE UNIQUE INDEX "ClubMembership_active_profile_key"
    ON "ClubMembership"("profileId") WHERE "leftAt" IS NULL;
CREATE UNIQUE INDEX "ClubMembership_active_founder_key"
    ON "ClubMembership"("clubId") WHERE "leftAt" IS NULL AND "isFounder" = true;

CREATE UNIQUE INDEX "ClubCreationRequest_threadId_key" ON "ClubCreationRequest"("threadId");
CREATE UNIQUE INDEX "ClubCreationRequest_activeFounderProfileId_key"
    ON "ClubCreationRequest"("activeFounderProfileId");
CREATE UNIQUE INDEX "ClubCreationRequest_activeNameKey_key"
    ON "ClubCreationRequest"("activeNameKey");
CREATE UNIQUE INDEX "ClubCreationRequest_adminMessageId_key"
    ON "ClubCreationRequest"("adminMessageId");
CREATE UNIQUE INDEX "ClubCreationRequest_clubId_key" ON "ClubCreationRequest"("clubId");
CREATE UNIQUE INDEX "ClubCreationRequest_idempotencyKey_key"
    ON "ClubCreationRequest"("idempotencyKey");
CREATE INDEX "ClubCreationRequest_guildId_status_createdAt_idx"
    ON "ClubCreationRequest"("guildId", "status", "createdAt");
CREATE INDEX "ClubCreationRequest_draftExpiresAt_idx" ON "ClubCreationRequest"("draftExpiresAt");
CREATE INDEX "ClubCreationRequest_consentExpiresAt_idx"
    ON "ClubCreationRequest"("consentExpiresAt");

CREATE UNIQUE INDEX "ClubCreationInvitation_requestId_profileId_key"
    ON "ClubCreationInvitation"("requestId", "profileId");
CREATE UNIQUE INDEX "ClubCreationInvitation_deliveryMessageId_key"
    ON "ClubCreationInvitation"("deliveryMessageId");
CREATE INDEX "ClubCreationInvitation_profileId_status_idx"
    ON "ClubCreationInvitation"("profileId", "status");

ALTER TABLE "ClubMembership"
    ADD CONSTRAINT "ClubMembership_clubId_fkey"
    FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubMembership"
    ADD CONSTRAINT "ClubMembership_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubCreationRequest"
    ADD CONSTRAINT "ClubCreationRequest_founderProfileId_fkey"
    FOREIGN KEY ("founderProfileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubCreationRequest"
    ADD CONSTRAINT "ClubCreationRequest_activeFounderProfileId_fkey"
    FOREIGN KEY ("activeFounderProfileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubCreationRequest"
    ADD CONSTRAINT "ClubCreationRequest_clubId_fkey"
    FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubCreationInvitation"
    ADD CONSTRAINT "ClubCreationInvitation_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "ClubCreationRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClubCreationInvitation"
    ADD CONSTRAINT "ClubCreationInvitation_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
