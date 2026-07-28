# Painel de Campeonato (RF-CAM) — especificação capturada

Este documento registra os requisitos do **painel de organizadores de campeonato** conforme
pedidos pela pessoa responsável pelo projeto. **Status (1.14.0): CONSTRUÍDO E INTERATIVO.** A
fundação da 1.13.0 (schema + domínio puro) ganhou o repositório (`championship-repository.js`), o
serviço (`championships/service.js`), o controlador de Discord (`discord/championship.js`) e a rota
web (`GET /api/championships` + a seção *Campeonatos em andamento* no `apps/web`). Todas as funções
pedidas foram implementadas: criar o evento, escolher o idioma, gerir/aprovar os clubes, definir
horários, placar ao vivo entregando os pontos ao clube, escalação de titulares/reservas, canal
por idioma atualizado ao vivo marcando `@CAMP`, canal só-de-fundadores dos clubes escolhidos, acesso
só-`ORGANIZADOR`, um campeonato por idioma e gestão por qualquer organizador. Migração
`20260727000000_championship_play`. Roteiro de teste em `docs/CONFIGURAR_DISCORD.md`.

> **Decisão de implementação:** o placar ao vivo reaproveita o canal `championship` único já
> provisionado (cada campeonato mantém uma mensagem editada, rotulada pelo idioma e marcando
> `@CAMP`), em vez de criar um canal por idioma — evita mexer no provisionamento e cobre o requisito
> com no máximo dois campeonatos ativos (um EN, um ES-BR). O painel de **escrita** do organizador
> vive no Discord (RF-CAM-001, "painel interativo dentro do Discord"); a web é a interface de
> **leitura** ao vivo. A desistência formal com aprovação do organizador (RF-CAM-002) tem o suporte
> pronto no repositório/serviço, mas ainda não tem botão dedicado — na prática o organizador aplica
> W.O. ao clube ausente, que cobre o efeito competitivo.

## Dependência e ordem de construção

O motor de partidas (RF-PAR) já foi construído na 1.12.0 (Mix/Normal). O campeonato reaproveita seus
conceitos (check-in, escalação, aplicação de MMR/resultado). Próximo passo: repositório + serviço +
painel do organizador do campeonato sobre a fundação já pronta.

Regra de negócio já confirmada e que atravessa tudo: **os Pontos de Clube e os bônus de MMR de
clube (+40 vitória / −20 derrota) são exclusivos das partidas de campeonato.** As partidas Mix e
Normal (RF-PAR) nunca movem `Club.clubPoints`.

## 0. Regras de pontuação e liga confirmadas na 1.13.0

- Vitória numa partida de campeonato: **+1 ponto de clube**; título do campeonato: **+3 de bônus**
  (constantes `CHAMPIONSHIP_WIN_POINTS` / `CHAMPIONSHIP_TITLE_BONUS` no domínio).
- No MMR de campeonato: vencedores **+40**, perdedores **−20** (piso zero); W.O. dá +1 ponto ao
  adversário e nenhum MMR.
- As **ligas se reorganizam a cada semana** (1º sobe, último desce) e os **pontos de clube são
  zerados a cada 2 meses**, com os clubes permanecendo na liga atual (evita líder inalcançável).
  Já implementado em `runWeeklyReorganization` / `runPointsReset` (veja RF-CLB-003/004). O
  campeonato é a fonte desses pontos.
- Um campeonato por idioma de cada vez (enum `ChampionshipLanguage` = EN / ES_BR; a unicidade será
  imposta no repositório/serviço do próximo módulo).

## 1. Funções do painel do organizador

O painel do organizador (Discord e web, ver seção 3) deverá permitir:

- **Criar o campeonato** (o "evento").
- **Escolher o idioma do campeonato** (EN ou ES - BR) — define em qual canal de campeonato por
  idioma o painel publica e atualiza.
- **Gerir os clubes** inscritos: ver as 8 inscrições, aprovar/reprovar (RF-CAM-002).
- **Partida atual do campeonato**: qual confronto está em andamento.
- **Próxima partida**: qual é o próximo confronto da chave.
- **Definir o horário** de cada partida (RF-CAM-007 / RF-CAM-009), no Horário de Brasília.
- **Placar ao vivo durante o jogo**, registrando o vencedor ao final de cada partida do campeonato
  e **entregando os Pontos de Clube ao clube vencedor** (RF-CAM-005 / RF-CAM-011).
- **Escalação de titulares e reservas** de cada jogo (RF-CAM-010): 5 titulares no 5v5 ou 6 no 6v6,
  até 3 reservas.

O painel deverá **atualizar ao vivo**, em um **canal específico de campeonato de cada idioma**, o
andamento (jogadores escalados, placar, etapa da chave). Isso refina o RF-CAM-004 (mensagens ao
canal de campeonato marcando `CAMP`): o canal é por idioma e o conteúdo é mantido atualizado, não só
um aviso pontual.

## 2. Canal só-de-fundadores dos clubes que vão jogar (refino do RF-CAM-009)

Quando o organizador escolher os clubes que vão jogar, o bot deverá **criar um canal exclusivo com
apenas os fundadores de cada clube participante**. É lá que eles se comunicam para organizar o
campeonato — combinar os horários das partidas — de modo que nem todos precisem jogar na mesma hora
ou em sequência (cada partida dura **30 minutos ou mais**, ver RF-CAM-008).

Diferença em relação ao `FUNDADORES` global já provisionado: aquele é o canal permanente onde
organizadores e fundadores negociam em geral; este é um **canal por campeonato**, restrito aos
fundadores **dos 8 clubes efetivamente escolhidos** para aquela competição. A decisão de
implementação (canal temporário dedicado por campeonato vs. uso do `FUNDADORES` com permissões
ajustadas) fica para o desenho da build, mas o requisito é: **só os fundadores dos clubes que vão
jogar têm acesso**.

## 3. Acesso e governança

- **Só quem tem o cargo `ORGANIZADOR`** acessa o painel. Ter apenas `ADMIN` **não** dá acesso aos
  controles de campeonato (RF-CAM-001).
- **Qualquer organizador pode gerir o campeonato**, para que os organizadores possam se revezar
  caso um não possa comparecer (RF-CAM-001: as duas interfaces operam sobre o mesmo backend e banco;
  toda ação é auditada com o autor).
- As duas interfaces (painel no Discord + app web externo autenticado pelo Discord) operam sobre o
  mesmo backend/banco, validam o cargo `ORGANIZADOR` e auditam quem fez cada ação.

## 4. Um campeonato por idioma (novo requisito)

O painel poderá criar **apenas um campeonato por idioma de cada vez**. Isso evita mesclar dois
campeonatos que aconteçam no mesmo período: enquanto houver um campeonato ativo (não concluído/
cancelado) para um idioma, o painel bloqueia a criação de outro **para aquele mesmo idioma**. Um
idioma pode ter o seu enquanto o outro idioma tem o dele — o bloqueio é por idioma, não global.

> Este item **não** estava no `SOPO_ESPECIFICACAO_REQUISITOS_v1.0.md` e é uma decisão nova desta
> conversa. Deve ser incorporado ao RF-CAM quando o módulo for construído.

## 5. Exclusão do post de partida ao terminar (item do motor de partidas)

Pedido relacionado ao RF-PAR (não ao campeonato em si, mas registrado aqui junto): os fóruns de
criar partida já existem **um por categoria de idioma** (`start-a-match` / `organizar-partida`,
entregue na 1.10.0). Quando uma partida terminar — **a maioria votar no time vencedor** — o **post
da partida deverá ser apagado** (RF-PAR-006/009: canais temporários e encerramento). Isso será
implementado junto com o motor de partidas.

## 6. Mapa com o RF-CAM já especificado

O grosso já está em `SOPO_ESPECIFICACAO_REQUISITOS_v1.0.md` (§4.7): administração por `ORGANIZADOR`
com dupla interface (RF-CAM-001); 8 clubes, inscrição só pelo fundador com validações e
aprovação/reprovação/congelamento na 8ª (RF-CAM-002); chave de 2 lados de 4, 7 partidas em 2 dias
(RF-CAM-003); comunicação ao canal marcando `CAMP` (RF-CAM-004); pontuação — vitória +1, título +3,
+40/−20 de MMR, W.O. dá +1 sem MMR (RF-CAM-005); sala com nome e senha de duas letras (RF-CAM-006);
calendário, W.O. e intervalo mínimo de 10 min (RF-CAM-007); duração 2×10 min + intervalo, gol de
ouro e pênaltis (RF-CAM-008); definição de confrontos/horários negociada no `FUNDADORES` com
confirmação dos fundadores e publicação com 48 h de antecedência (RF-CAM-009); modalidade única e
escalação titulares/reservas com substituições no intervalo (RF-CAM-010); registro do resultado por
clube com estado `RESULTADO DIVERGENTE` quando não coincide (RF-CAM-011); e retomada `PAUSADO POR
REINÍCIO` (RF-CAM-012).

**Novo/refinado nesta conversa, a incorporar ao construir o RF-CAM:**

1. Um campeonato por idioma de cada vez (seção 4).
2. Canal só com os fundadores **dos clubes escolhidos** para aquele campeonato (seção 2).
3. Canal de campeonato **por idioma**, atualizado ao vivo pelo painel com escalações, placar e
   etapa (seção 1).
4. Lista explícita de funções do painel (seção 1), a virar os controles concretos do painel do
   Discord e do app web.

## 7. Pendências a confirmar antes da build

- App web externo (RF-CAM-001 / §5.8): o `apps/web` atual é um painel mínimo sem autenticação.
  Construir o painel web autenticado pelo Discord é um esforço próprio, a ser dimensionado.
- Formato exato do "placar ao vivo" (mensagem editada continuamente vs. sequência de mensagens) e
  do canal de campeonato por idioma (reaproveitar o `championship` já provisionado, hoje único, ou
  criar um por idioma como os demais recursos por idioma).
