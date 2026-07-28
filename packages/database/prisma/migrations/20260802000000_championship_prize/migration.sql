-- Prêmio opcional do campeonato (item 10, 2.0.0). Coluna aditiva e ANULÁVEL: não altera nenhuma
-- linha existente. Escrita com IF NOT EXISTS para ser reprocessável com segurança mesmo que uma
-- migração anterior (de outra versão) já tenha criado a coluna — evita "column already exists".
ALTER TABLE "Championship" ADD COLUMN IF NOT EXISTS "prize" TEXT;
