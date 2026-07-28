-- País do clube (2.0.0): escolhido na criação do clube e exibido no site e nos painéis.
-- Anulável — clubes existentes ficam sem país até um organizador definir (não é obrigatório).
ALTER TABLE "Club" ADD COLUMN "country" TEXT;
ALTER TABLE "ClubCreationRequest" ADD COLUMN "country" TEXT;
