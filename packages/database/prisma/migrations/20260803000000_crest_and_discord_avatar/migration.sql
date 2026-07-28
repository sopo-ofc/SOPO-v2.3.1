-- Escudo do clube por URL (item 3c) e avatar do Discord do jogador (item 3a), v2.2.1. Colunas
-- aditivas e anuláveis; idempotentes (IF NOT EXISTS) para reprocessar com segurança.
ALTER TABLE "Club" ADD COLUMN IF NOT EXISTS "crestUrl" TEXT;
ALTER TABLE "PlayerProfile" ADD COLUMN IF NOT EXISTS "discordAvatarUrl" TEXT;
