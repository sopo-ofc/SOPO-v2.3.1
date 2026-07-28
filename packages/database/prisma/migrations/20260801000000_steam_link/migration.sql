-- Vínculo com a Steam (2.0.0): SteamID64, campos de exibição e cache de estatísticas no perfil.
-- Todas as colunas são anuláveis (perfis existentes ficam sem vínculo até o jogador logar na Steam)
-- e não participam da constraint de identidade `PlayerProfile_identity_check`.
ALTER TABLE "PlayerProfile" ADD COLUMN "steamId" TEXT;
ALTER TABLE "PlayerProfile" ADD COLUMN "steamPersonaName" TEXT;
ALTER TABLE "PlayerProfile" ADD COLUMN "steamAvatarUrl" TEXT;
ALTER TABLE "PlayerProfile" ADD COLUMN "steamProfileUrl" TEXT;
ALTER TABLE "PlayerProfile" ADD COLUMN "steamLinkedAt" TIMESTAMPTZ(3);
ALTER TABLE "PlayerProfile" ADD COLUMN "steamData" JSONB;
ALTER TABLE "PlayerProfile" ADD COLUMN "steamFetchedAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "PlayerProfile_steamId_key" ON "PlayerProfile"("steamId");
