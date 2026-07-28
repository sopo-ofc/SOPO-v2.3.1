-- Escalação do amistoso (item 4a, 2.2.1): quem jogou por cada clube, para aplicar MMR aos jogadores
-- (o amistoso NÃO altera pontos de clube). Colunas aditivas/anuláveis; idempotentes.
ALTER TABLE "ClubChallenge" ADD COLUMN IF NOT EXISTS "challengerLineup" JSONB;
ALTER TABLE "ClubChallenge" ADD COLUMN IF NOT EXISTS "opponentLineup" JSONB;
