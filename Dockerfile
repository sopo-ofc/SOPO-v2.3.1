# Dockerfile na RAIZ do projeto para o Render (e qualquer host) DETECTAR o modo Docker
# automaticamente. Sem ele, o Render cai no build nativo de Node e roda `pnpm install` no próprio
# serviço grátis de 512 MB — que estoura a memória ("Out of memory (used over 512Mi)"). No modo
# Docker, o build acontece na infraestrutura de build do Render (com mais memória) e o serviço só
# executa o app já pronto. O mesmo build também serve para o Docker Compose local.
#
# Multi-estágio: o estágio `build` instala tudo e compila; o `runtime` recebe o resultado e roda.
FROM node:24.18.0-bookworm-slim AS build

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable && corepack prepare pnpm@11.15.1 --activate

WORKDIR /app
COPY . .

RUN pnpm install --frozen-lockfile
RUN pnpm build
RUN chmod +x /app/infra/docker/entrypoint.sh

FROM node:24.18.0-bookworm-slim AS runtime

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV NODE_ENV=production
# Limita o heap do Node para caber no plano free do Render (512 MB), deixando folga para o driver
# do Postgres e o canvas. Só afeta o runtime (o build acima não usa esta variável). A porta vem da
# variável PORT que o Render injeta (o SOPO lê SOPO_PORT ?? PORT ?? 3000).
ENV NODE_OPTIONS="--max-old-space-size=400"

# Fontes para o @napi-rs/canvas desenhar os cards (RANKING, perfil, clubes). A imagem "slim" não
# traz nenhuma fonte, e sem fonte todo o TEXTO dos cards sai invisível (só as formas aparecem). A
# família DejaVu fica em /usr/share/fonts/truetype/dejavu/ — é justamente o caminho que o visuals.js
# registra. Isto só aumenta o tamanho da imagem (poucos MB); NÃO aumenta a RAM em execução, então
# não reintroduz o estouro de memória do plano free. `fc-cache -f` atualiza o cache de fontes.
RUN apt-get update \
    && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core \
    && fc-cache -f \
    && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@11.15.1 --activate

WORKDIR /app
COPY --from=build /app /app

EXPOSE 3000

ENTRYPOINT ["/app/infra/docker/entrypoint.sh"]
