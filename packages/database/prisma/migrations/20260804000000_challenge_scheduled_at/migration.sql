-- Horário marcado para o amistoso entre clubes (item 4, 2.2.1). Coluna aditiva e anulável; idempotente.
ALTER TABLE "ClubChallenge" ADD COLUMN IF NOT EXISTS "scheduledAt" TIMESTAMPTZ(3);
