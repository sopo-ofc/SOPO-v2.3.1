-- Duração selecionável da partida (item 6, v2.2.1). Aditivo e com default; idempotente.
ALTER TABLE "MatchQueue" ADD COLUMN IF NOT EXISTS "durationMinutes" INTEGER NOT NULL DEFAULT 30;
