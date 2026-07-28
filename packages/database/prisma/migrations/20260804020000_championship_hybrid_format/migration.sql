-- Formato de campeonato HÍBRIDO (item 7, 2.2.1): fase de liga (até 16 clubes) e, ao fim, os 8
-- primeiros vão para o mata-mata (quartas de final). Adiciona o valor ao enum. Idempotente.
ALTER TYPE "ChampionshipFormat" ADD VALUE IF NOT EXISTS 'HYBRID';
