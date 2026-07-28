#!/bin/sh
set -eu

# Aplica as migrações pendentes SEM o pnpm. No plano free do Render (512 MB), o próprio pnpm já custa
# ~100 MB de RAM só para rodar um script — o suficiente para estourar a memória antes do app subir.
# `node --run` executa o script `db:migrate` direto, usando o binário local do prisma (Node 22+).
cd /app/packages/database
node --run db:migrate
cd /app

exec node --enable-source-maps /app/apps/server/dist/index.js
