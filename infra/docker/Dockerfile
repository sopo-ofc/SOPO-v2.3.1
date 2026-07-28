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

# Fontes para o @napi-rs/canvas desenhar os cards (RANKING, perfil, clubes). A imagem "slim" não traz
# nenhuma fonte, e sem fonte todo o TEXTO dos cards sai invisível. A família DejaVu fica em
# /usr/share/fonts/truetype/dejavu/ — o caminho que o visuals.js registra.
RUN apt-get update \
    && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core \
    && fc-cache -f \
    && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@11.15.1 --activate

WORKDIR /app
COPY --from=build /app /app

EXPOSE 3000

ENTRYPOINT ["/app/infra/docker/entrypoint.sh"]
