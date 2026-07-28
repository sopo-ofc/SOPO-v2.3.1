-- Formato de campeonato (RF-CAM, 2.0.0): mata-mata (padrão histórico) ou liga de pontos corridos
-- (ida e volta). Aditivo e seguro; os campeonatos já existentes recebem KNOCKOUT pelo default.
-- Escrito de forma IDEMPOTENTE (guarda no tipo + IF NOT EXISTS na coluna) para ser reprocessável
-- mesmo que uma migração anterior de outra versão já tenha criado o tipo e/ou a coluna.

-- CreateEnum (ignora se o tipo já existir)
DO $$
BEGIN
  CREATE TYPE "ChampionshipFormat" AS ENUM ('KNOCKOUT', 'ROUND_ROBIN');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

-- AlterTable (idempotente)
ALTER TABLE "Championship" ADD COLUMN IF NOT EXISTS "format" "ChampionshipFormat" NOT NULL DEFAULT 'KNOCKOUT';
