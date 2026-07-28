-- Títulos de campeonato acumulados por clube (pedido do projeto): +1 sempre que o clube vence um
-- campeonato. NÃO influencia a colocação na liga e NUNCA é resetado (o reset bimestral zera só os
-- campos `monthly*` e `clubPoints`, nunca este). Cumulativo para sempre.
ALTER TABLE "Club" ADD COLUMN "championshipTitles" INTEGER NOT NULL DEFAULT 0;
