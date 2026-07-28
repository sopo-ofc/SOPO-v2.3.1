-- Nome opcional do campeonato: o organizador pode dar um nome ao criar (coluna nullable, campeonatos
-- antigos ficam sem nome). E um terceiro idioma/região "EU" além de EN e ES_BR. `ADD VALUE` é
-- permitido dentro da transação da migração no PostgreSQL 12+ desde que o novo valor não seja USADO
-- na mesma transação — aqui só o declaramos; o uso acontece em tempo de execução, depois.
ALTER TYPE "ChampionshipLanguage" ADD VALUE IF NOT EXISTS 'EU';
ALTER TABLE "Championship" ADD COLUMN "name" TEXT;
