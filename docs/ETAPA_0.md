# Etapa 0 — Fundação

> Status: concluída em 22/07/2026

## Objetivo

Criar uma base executável, testável e compreensível antes de implementar as regras funcionais.

## Entregas desta etapa

- [x] monorepositório pnpm;
- [x] configuração JavaScript com JSDoc e verificação automática;
- [x] servidor Fastify;
- [x] cliente discord.js desativado por padrão;
- [x] painel React, Vite e Mantine;
- [x] PostgreSQL e Prisma;
- [x] auditoria e outbox iniciais;
- [x] pg-boss preparado para tarefas persistentes;
- [x] catálogos pt-BR e es-ES;
- [x] Vitest e Biome;
- [x] Docker Compose, Caddy e scripts operacionais;
- [x] fluxo de qualidade no GitHub Actions;
- [x] documentação inicial em português.

## Critérios de saída

- [x] `pnpm check` concluído sem erro;
- [x] build do servidor e do painel produzido;
- [x] Prisma Client gerado a partir do esquema;
- [x] 8 arquivos de teste e 23 testes aprovados;
- [x] API, painel compilado e resposta HTTP 404 verificados em execução real;
- [x] auditoria de dependências sem vulnerabilidades conhecidas;
- [x] nenhum segredo real presente no repositório.

## Validação operacional pendente

O ambiente usado para construir esta entrega não possui o Docker. Por isso, a criação do contêiner
PostgreSQL e a aplicação real da migração precisam ser confirmadas no computador de
desenvolvimento com `pnpm setup`. O arquivo Compose foi revisado e usa o diretório persistente
exigido pela imagem oficial do PostgreSQL 18.

## Correções de compatibilidade

- `22/07/2026`: a execução interna de `pnpm.cmd` passou a usar `cmd.exe` no Windows, evitando o
  erro `spawnSync pnpm.cmd EINVAL` sem alterar a política de execução do PowerShell.
- `22/07/2026`: servidor e Prisma passaram a localizar explicitamente o `.env` da raiz, mesmo
  quando o comando é executado a partir de uma subpasta do monorepositório.

## Próxima etapa

Etapa 1 — Perfil e ranque de jogadores, começando pelo modelo completo do perfil, criação pelo botão
`CRIAR PERFIL`, posição, lançamentos de MMR e placar paginado.
