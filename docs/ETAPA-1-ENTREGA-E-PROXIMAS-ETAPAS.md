# Etapa 1 entregue — formatos de campeonato (2.0.0) + plano das etapas 2, 3 e 4

Data: 26/07/2026. Este documento tem duas partes: **(A)** o que foi implementado e como validar, e
**(B)** o plano detalhado das etapas 2, 3 e 4 (amistosos, fotos/pódio e identidade visual).

---

# PARTE A — Etapa 1: KNOCKOUT (ida e volta) + ROUND_ROBIN (liga)

## A.1 Resumo do que mudou

Os dois formatos coexistem. O organizador escolhe na criação; o mata-mata legado de **jogo único**
que já está no banco continua funcionando sem alteração.

| Arquivo | O que foi feito |
|---|---|
| `packages/core/src/championships/domain.js` | **+6 funções puras** (abaixo) |
| `packages/core/src/championships/service.js` | `buildTwoLeggedSchedule({ championshipId, seededClubIds, rng? })` |
| `packages/core/src/index.js` | exporta os novos símbolos |
| `packages/core/src/championships/two-legged.test.js` | **novo — 22 testes** |
| `packages/database/src/championship-repository.js` | avanço por confronto nos **2 blocos** + correções de tie-awareness |
| `packages/contracts/src/index.js` | contrato Zod de campeonato, com `format` e `standings` |
| `apps/server/src/app.js` | `format` nos DTOs, criação com `format`, geração e publicação ramificadas |
| `apps/server/src/discord/championship.js` | escolha de formato, geração, rótulos e exibição (agregado / tabela) |
| `apps/web/src/App.jsx` | chave por confronto com agregado, tabela da liga, seletor de formato |
| `apps/web/src/i18n.strings.json` | **18 chaves novas × 8 idiomas = 144 strings** |

Nenhuma migração nova foi necessária: `ChampionshipFormat` e `Championship.format` já existiam
(`20260802000100_championship_format`).

## A.2 Domínio — funções novas (`@sopo/core`)

```js
tieOfSlot(slot)                              // "AFV" → "AF"; "R01M3" e "AF" → eles mesmos
legSlotsForTie(tie)                          // "AF" → ["AF", "AFV"]
seedTwoLeggedInitials(entrantSlots, rng?)     // 14 posições; 1ª rodada semeada, mando invertido na volta
resolveTieWinner(firstLeg, secondLeg)         // agregado + cobertura de W.O. sem placar
validateTwoLeggedSchedule(schedules)          // agenda das 14 partidas
validateChampionshipSchedule(format, schedules) // ponto único de chamada, ramifica por formato
CHAMPIONSHIP_SECOND_LEG_SUFFIX = "V"
```

### Por que `resolveTieWinner` e não só `resolveTieAggregate`

`resolveTieAggregate` **lança `TIE_INCOMPLETE` quando um jogo não tem placar** — e um W.O. grava
vencedor mas **nunca grava placar** (`applyWalkover` só escreve `state`, `winnerClubId`,
`decisionType`). Sem o wrapper, um W.O. legítimo do organizador estouraria dentro da transação.
A regra do fallback é a mesma do projeto:

- os dois jogos com placar → **agregado**; empate → **vencedor do 2º jogo** (sem gols fora);
- algum jogo por W.O. → quem **ganhou os dois jogos** avança; um para cada → **vencedor do 2º jogo**.

Os `tiebreak` possíveis são `AGGREGATE`, `SECOND_LEG` e `WALKOVER_LEGS`, e vão para o `auditLog` na
ação nova `championship.tie.resolved`.

## A.3 Repositório — avanço por confronto

Um helper único, `advanceTwoLeggedTieInTx`, é chamado nos **dois** blocos (resultado normal e
W.O./correção) e devolve `true`/`false`:

- **`false`** → o confronto tem só 1 leg: é a chave **legada de jogo único** e o avanço clássico
  `nextSlotFor(slot)` segue exatamente como antes (regressão preservada por construção);
- **`true`** → é ida e volta: se falta um jogo, **não faz nada** e espera; com os dois vencidos,
  `resolveTieWinner` decide e o vencedor entra nos **dois** jogos do confronto seguinte com o **mando
  invertido** (`next.slot` no campo de `next.as`, `next.slot + "V"` no campo oposto), e os dois legs
  passam de `PENDING` → `SCHEDULED` quando os dois clubes ficam conhecidos. Sem `next` (GF), coroa.

A resolução só dispara quando o **último** dos dois legs fecha (o primeiro a fechar encontra o outro
sem vencedor e retorna cedo), então a idempotência por partida/transação Serializable se mantém.

Também foi extraído `crownChampionInTx` — ponto único de coroação (+3, `monthlyTitles`,
`championshipTitles`, `state: COMPLETED`), agora usado pela liga, pelo mata-mata e pelo W.O. da
final. O caminho de W.O. na final passou a gravar `championship.title` no `auditLog`, que antes não
gravava.

### Três bugs de tie-awareness que apareceram e foram corrigidos

Não estavam no escopo original, mas quebrariam a chave nova:

1. **`applyWalkover`, duplo W.O.** — `!nextSlotFor(match.slot)` é `true` para **qualquer** slot de
   volta (`nextSlotFor("A1V")` cai no `default` e devolve `null`). Um duplo W.O. em `A1V` encerraria
   o campeonato inteiro. Agora passa pelo helper, que só encerra sem campeão no duplo W.O. da final
   com os **dois** jogos dela fechados.
2. **`adminCorrectResult`, `isFinal`** — mesmo problema: corrigir `A1V` era tratado como corrigir a
   final e revertia `-3` de pontos e `-1` de título de quem não era campeão. Agora `isFinal` usa o
   **confronto** (`nextSlotFor(tie)`), e no ida e volta o título é revertido do
   `championship.championClubId` (o campeão do **agregado**, que pode não ser o vencedor do jogo
   corrigido), não do vencedor do leg.
3. **`adminCorrectResult`, congelamento da progressão** — passou a olhar `checkInOpenedAt` nos
   **dois** legs do confronto seguinte, e a restauração usa `advancedClubIdBefore` (quem realmente
   estava lá) em vez de `previousWinnerClubId`, o que também deixa o caminho legado mais correto.

## A.4 Regras de formato aplicadas

- **Congelamento**: `shouldFreezeEnrollmentsForFormat` nos 3 pontos do repositório, no painel do
  Discord e no `enrollableClubs` da API. **8** no mata-mata, **16** na liga.
- **Publicação**: na liga o horário é **opcional** — nenhuma rodada espera outra e são até 240 jogos,
  então exigir 240 horários manuais era inviável. No mata-mata todo confronto continua exigindo
  horário, porque a chave tem dependência. Ficou documentado no código.
- **Menu de horários (Discord)**: o `StringSelectMenu` aceita 25 opções; agora mostra primeiro os
  jogos **sem horário** (fila de trabalho) e informa quantos faltam.
- **Sem prazos**: nenhum timer foi adicionado. O campeonato só termina com todas as partidas
  vencidas ou por encerramento manual.

## A.5 Exibição

- **Discord, mata-mata**: agrupado por confronto — `Ida`, `Volta`, e a linha
  `➡️ Avança: X (X 3–1 Y) · agregado`.
- **Discord, liga**: tabela monoespaçada `# CLUBE P V D SG PTS`.
- **Site, mata-mata**: um `Card` por confronto com os dois jogos e o agregado; a chave legada de jogo
  único continua caindo na tabela simples de antes.
- **Site, liga**: tabela `POS/CLUBE/P/V/D/SG/PTS` (calculada no servidor, para o front não duplicar o
  desempate) + a lista de jogos.

## A.6 Estado da verificação — leia antes de rodar `pnpm check`

Rodei tudo. **`pnpm check` não fecha verde, e já não fechava antes das minhas mudanças.** O que medi:

| Etapa | Resultado |
|---|---|
| `pnpm db:generate` | ✅ |
| `pnpm build` (servidor + web) | ✅ |
| Testes de campeonato (`domain.test.js` + `two-legged.test.js`) | ✅ **48/48** |
| `pnpm test` (suíte inteira) | ⚠️ **217 passam, 21 falham** — em 9 arquivos, **nenhum de campeonato** |
| `pnpm check:code` (Biome) | ⚠️ **53 erros no repositório**, pré-existentes |
| `pnpm typecheck` | ⚠️ **~900 erros**, pré-existentes |

Como comprovei que é pré-existente:

- **Biome**: `apps/server/src/discord/league-scheduler.js`, que **não toquei**, falha sozinho. O
  código do projeto foi escrito com linhas mais longas que o `lineWidth: 100` do `biome.json`, em 114
  arquivos. **Meus 10 arquivos estão limpos** (formatei e apliquei os *safe fixes*): sobrou 1 erro, o
  `useExhaustiveDependencies` em `App.jsx:1066`, que é um `useEffect` de expansão de detalhes que eu
  não escrevi (e cuja "correção" sugerida — somar `details` às dependências — criaria laço infinito).
- **Testes**: os 9 arquivos que falham são de clubes, contratação, liga, partidas, bootstrap,
  channel-janitor, club-ranking e a aba de jogadores do site. Filtrei a saída procurando qualquer
  menção ao meu código (`useSlotLabel`, `groupTies`, `tieOf`, `ChampionshipTieList`, …): **zero
  ocorrências**. As duas falhas de `App.test.jsx` são "elemento não encontrado" na aba de jogadores.
- **Typecheck**: 370 erros em `App.jsx` e 135 em `championship.js` sozinhos — é a folga de JSDoc do
  projeto, não regressão. Deixei meu arquivo de teste novo tipado para não somar ruído.

Para deixar o Biome verde de uma vez (formatação, sem mudar lógica):

```bash
pnpm format
```

Isso reformata ~114 arquivos. **Recomendo rodar num commit separado, só de formatação**, antes ou
depois deste, para o diff da feature não se misturar com o da formatação. Não rodei por conta
própria justamente por isso.

## A.7 O que ainda falta validar (staging, item 6 do seu pedido)

Isto **não** foi feito — precisa de um banco. Não toquei no banco de produção. Rode contra staging:

```bash
pnpm db:migrate
```

1. **Liga**: criar com formato LIGA, inscrever ≤16 clubes, gerar as rodadas (16 clubes → **240**
   jogos; 8 → 56; 4 → 12), publicar sem horários, jogar tudo, conferir a tabela e o campeão = líder.
2. **Mata-mata ida e volta**: criar, 8 clubes, conferir **14** partidas, jogar os 2 jogos de cada
   confronto, e conferir os três casos de avanço: agregado normal, **empate no agregado indo para o
   vencedor do 2º jogo**, e um confronto com W.O. num dos legs.
3. **Regressão**: um mata-mata legado de jogo único (7 partidas, slots sem "V") tem de continuar
   avançando por `nextSlotFor` e coroando na `GF`.
4. **Correção administrativa** num leg de `A1V` e num leg de `GF`/`GFV`, conferindo pontos e título
   (é onde estavam os 3 bugs do item A.3).

---

# PARTE B — Etapas 2, 3 e 4

## B.1 Etapa 2 — Partidas amistosas entre clubes (sem pontos de clube)

**Decisão de arquitetura:** modelo **novo**, não reaproveitar `ChampionshipMatch`. O amistoso não tem
chave, não tem slot, não tem agregado e não pode encostar em `clubPoints`. Misturar os dois no mesmo
modelo é o caminho mais curto para um amistoso vazar +1 ponto de clube.

**A regra que não pode falhar:** hoje os Pontos de Clube só se movem em
`championship-repository.js`. O repositório de amistosos **não deve conter nenhum
`clubPoints: { increment }` / `{ decrement }`**. Vale escrever um teste que garanta isso.

### Ponto que preciso que você decida

Você disse "não ganha pontos de clube". Sobre o **MMR dos jogadores**, não disse. As duas leituras
são defensáveis:

- **(a) sem MMR** — amistoso é treino, não mexe em ranking nenhum. É o que eu recomendo, e é o que
  mantém o amistoso 100% fora do competitivo.
- **(b) com MMR (+40/−20)** — dá incentivo a jogar, mas aí o amistoso vira uma forma de subir no
  ranking de jogadores sem campeonato, e dois clubes amigos podem farmar MMR à vontade.

Se não responder, implemente **(a)**.

### Passo a passo

1. **Schema** (`packages/database/prisma/schema.prisma`) + migração
   `20260803000100_club_friendly`:
   ```prisma
   enum FriendlyState { PROPOSED ACCEPTED DECLINED SCHEDULED IN_PROGRESS AWAITING_RESULT RESULT_DISPUTED COMPLETED CANCELLED }

   model ClubFriendly {
     id                String        @id @default(uuid())
     guildId           String
     homeClubId        String
     awayClubId        String
     teamSize          Int
     state             FriendlyState @default(PROPOSED)
     proposedByDiscordUserId String
     scheduledAt       DateTime?     @db.Timestamptz(3)
     roomName          String?
     roomPassword      String?
     homeScore         Int?
     awayScore         Int?
     winnerClubId      String?
     decisionType      ChampionshipDecisionType?
     resultAppliedAt   DateTime?     @db.Timestamptz(3)
     createdAt         DateTime      @default(now()) @db.Timestamptz(3)
     updatedAt         DateTime      @updatedAt @db.Timestamptz(3)
     lineups           ClubFriendlyLineup[]
     @@index([guildId, state])
     @@index([homeClubId]) @@index([awayClubId])
   }
   ```
   `ClubFriendlyLineup` espelha `ChampionshipLineup` (profileId, discordUserId, role, confirmed).
2. **Domínio** `packages/core/src/friendlies/domain.js`: `assertFriendlyProposal` (clubes diferentes,
   os dois ativos e fora de regularização, membros ≥ `teamSize`), `FRIENDLY_STATES`,
   `isTerminalFriendlyState`, `resolveFriendlyEffects` → **explicitamente `{ clubPoints: 0, mmr: 0 }`**.
   Reaproveite `assertLineup` e `generateChampionshipRoomPassword` de `@sopo/core`.
3. **Serviço** `packages/core/src/friendlies/service.js` + **repositório**
   `packages/database/src/friendly-repository.js`, no mesmo padrão: transação `Serializable`,
   `auditLog` (`friendly.propose`, `friendly.accept`, `friendly.result`), idempotência por partida.
   O `submitResult` pode reusar `submissionsAgree`.
4. **Discord** `apps/server/src/discord/friendly.js`: painel com "Propor amistoso" (select de clube
   adversário) → o fundador do outro clube aceita/recusa por botão → escalação → sala → resultado.
   Registre o controlador em `bootstrap.js` junto dos outros.
5. **API**: `GET /api/friendlies` (leitura pública), `POST /api/friendlies` (propor),
   `POST /api/friendlies/:id/decision`, `.../result`. Contrato Zod em `packages/contracts`.
6. **Web**: aba "Amistosos" ou uma seção dentro de Partidas. Deixe **visualmente marcado** que não
   valem pontos — um `Badge` "amistoso" resolve.
7. **Testes**: domínio puro + um teste que confirme que aplicar um resultado de amistoso **não altera
   `clubPoints`**.

## B.2 Etapa 3 — Fotos de perfil do Discord + pódios

Referência: imagem **JOGADORES** (avatares na tabela, "JOGADOR EM DESTAQUE", "TOP ARTILHEIROS" 1‑2‑3)
e imagem **CLUBES** ("CLUBES EM DESTAQUE" em 3 cards, "CLUBE EM ASCENSÃO").

### Avatares dos jogadores

1. **Schema**: `PlayerProfile.discordAvatarHash String?`. Migração
   `20260803000200_player_avatar`.
2. **Sincronização** (`apps/server/src/discord/`): o avatar do Discord muda, então guarde o **hash** e
   monte a URL na leitura. Atualize o hash: no bootstrap (varredura dos membros da guild), no
   `guildMemberUpdate`, e oportunisticamente a cada interação do usuário
   (`interaction.user.avatar`).
3. **URL** (monte no DTO da API, não no front):
   ```js
   // Avatar do Discord: com hash, o CDN serve por tamanho; sem hash, o avatar padrão é derivado do id.
   function discordAvatarUrl(discordUserId, avatarHash, size = 128) {
     if (avatarHash) {
       const ext = avatarHash.startsWith("a_") ? "gif" : "png";
       return `https://cdn.discordapp.com/avatars/${discordUserId}/${avatarHash}.${ext}?size=${size}`;
     }
     const index = Number((BigInt(discordUserId) >> 22n) % 6n); // regra atual do Discord
     return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
   }
   ```
4. **Contrato**: `avatarUrl: z.string().nullable()` em `playerRankingItemSchema` e
   `playerProfileResponseSchema`.
5. **Onde exibir**: avatar na tabela do ranking, no perfil, e **no placar** — no site e nos embeds do
   Discord (`setThumbnail`/`setAuthor({ iconURL })` em `match.js` e `championship.js`).
6. **CSP**: hoje está `helmet(..., { contentSecurityPolicy: false })` em `app.js:76`, então o CDN
   passa. **Se um dia ligar a CSP**, precisa de `img-src 'self' https://cdn.discordapp.com data:`.

### Escudos dos clubes — o que você pediu agora

Preparado e **em branco**, com o campo já pronto para o fundador preencher com URL depois:

1. **Schema**: `Club.crestUrl String?` (migração `20260803000300_club_crest`). Fica `null` para todos.
2. **Front**: componente `ClubCrest({ club, size })` que renderiza `club.crestUrl` quando existir e,
   quando `null`, um **escudo placeholder** — SVG de escudo em cinza com a inicial do clube, ou com o
   `club.colorHex` que já existe no modelo. É este placeholder que aparece agora, em todo lugar onde
   as imagens mostram escudo (tabela, cards de destaque, placar, pódio).
3. **Contrato/API**: exponha `crestUrl` nos DTOs de clube desde já, sempre `null`.
4. **Futuro (não agora)**: `POST /api/clubs/:id/crest` restrito ao fundador, validando a URL —
   **só `https:`**, host em allowlist (ex.: `cdn.discordapp.com`, `i.imgur.com`), extensão de imagem,
   e `Content-Length` máximo. URL de terceiro carregada no site é vetor de tracking; se quiser fechar
   isso, baixe e reserve a imagem você mesmo em vez de embutir o link.

### Pódios

- **Top 3 jogadores**: o endpoint de ranking já ordena; monte um `podium` com os 3 primeiros
  (avatar, nome, MMR, rank, V×D, aproveitamento).
- **Top 3 clubes**: **já existe** — `GET /api/clubs` monta `podium` com os 3 primeiros, com V×D,
  títulos e aproveitamento (`app.js`, seção "Item 13"). Falta só a apresentação: 3 cards com escudo,
  no formato de "CLUBES EM DESTAQUE" da imagem, com o 1º em destaque (ouro).

## B.3 Etapa 4 — Identidade visual (mais fluida, menos "quadrada")

**Escopo, como você definiu:** não adicionar funcionalidade nenhuma. As imagens são **base visual**;
o conteúdo é o que o programa já tem. Onde a imagem mostra algo que não existe (estádio, artilharia,
"estilo de jogo", notícias, calendário), **ignore** — não invente dado.

### O que ler das imagens

- **Cor**: quase-preto no header/footer, superfícies de conteúdo claras, e **um** amarelo-âmbar
  (~`#F5B912`) como único destaque. Verde/vermelho/azul só em selos de status.
- **Forma**: cantos bem arredondados (cards e botões), filtros em **pílula**, faixas diagonais como
  ornamento, muito espaço em branco, divisórias finas em vez de bordas fortes.
- **Tipografia**: títulos em maiúsculas, condensados e pesados (`FOCO. PAIXÃO. VITÓRIA.`); corpo
  neutro e menor.
- **Layout**: conteúdo principal à esquerda + **coluna lateral** de destaques à direita; toggle
  tabela/grade; tabelas com linhas altas e coluna `#` estreita.

### Como aplicar no Mantine (o projeto já é Mantine, então isto é tema, não reescrita)

1. **Tema central** (onde o `MantineProvider` é criado): `primaryColor` no âmbar com as 10 tonalidades,
   `defaultRadius: "lg"`, `fontFamily` de corpo e `headings.fontFamily` condensada (Archivo /
   Barlow Condensed / Oswald — **auto-hospedada em `apps/web/public`**, não via CDN, para não
   depender de rede externa e não vazar visita a terceiro).
2. **`theme.components`** com `defaultProps` — é o que remove o "quadrado" de uma vez, sem tocar em
   cada JSX: `Card: { radius: "lg", withBorder: true }`, `Button: { radius: "xl" }`,
   `Badge: { radius: "sm" }`, `SegmentedControl: { radius: "xl" }`, `Table: { verticalSpacing: "md" }`.
3. **Resposta à interação** (seu pedido de "mais responsivo às interações"):
   - `transition: transform 150ms ease, box-shadow 150ms ease` nos cards, com `translateY(-2px)` e
     sombra no `:hover`;
   - `:active { transform: scale(0.98) }` nos botões;
   - `:focus-visible` com anel âmbar visível (acessibilidade de teclado);
   - **`Skeleton` em vez de `Loader`** nas tabelas e cards — a tela não "pula" ao carregar;
   - `@media (prefers-reduced-motion: reduce)` zerando as transições.
4. **Responsividade**: `SimpleGrid` com `cols={{ base: 1, sm: 2, lg: 3 }}` nos pódios e destaques;
   `visibleFrom`/`hiddenFrom` para a coluna lateral virar bloco embaixo no mobile; **toda tabela larga
   dentro de `Table.ScrollContainer`** para o corpo da página nunca rolar na horizontal.
5. **Ordem de execução sugerida**: tema e `defaultProps` primeiro (muda o site inteiro de uma vez, com
   diff pequeno) → header/footer → pódios e cards de destaque → tabelas → estados de
   carregamento/hover. Faça um commit por etapa, para poder voltar atrás em qualquer uma.

### Cuidado

`App.jsx` já tem ~2.500 linhas. Antes de crescer mais, extraia os componentes visuais
(`ClubCrest`, `PlayerAvatar`, `Podium`, `StatTile`) para `apps/web/src/components/`. Se a etapa 4
entrar toda dentro do `App.jsx`, a etapa seguinte fica muito mais cara.

---

## Ordem recomendada

**2 → 3 → 4.** O amistoso é backend isolado e não conflita com nada. A etapa 3 mexe no schema e nos
contratos, e já entrega o `ClubCrest`/`PlayerAvatar` que a etapa 4 vai posicionar. Fazer a 4 antes da
3 significa refazer o layout depois, quando os avatares e escudos chegarem.
