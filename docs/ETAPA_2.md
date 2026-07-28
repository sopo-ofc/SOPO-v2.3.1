# Etapa 2 — Clubes e ranque de clubes

> Status: versão 1.9.0 — partes 1, 2a, 2b, 2c e 2d implementadas (2c — Liga de Clubes e
> contratação/transferência — em 23/07/2026; 2d — reestruturação do servidor por idioma e fóruns de
> ajuda com posts explicativos — em 23/07/2026); provisionamento automático do servidor Discord
> adicionado em 23/07/2026, respostas de clube revertidas para sempre trilíngues com bandeira em
> 23/07/2026; validação com PostgreSQL e Discord reais pendente

## Objetivo desta entrega

Permitir que cinco jogadores formem um clube de maneira verificável, sem criar cargos ou canais
antes dos quatro consentimentos e da aprovação administrativa.

## Parte 1 concluída — criação e estrutura

- [x] início pelo título exato `/criar-clube`, `/create-club` ou `/crear-club` no fórum configurado;
- [x] exclusão agendada de título inválido e rascunho abandonado;
- [x] nome de 3–24 caracteres, normalização, exclusividade e acentos significativos;
- [x] dez cores predefinidas em português/espanhol ou cor HEX;
- [x] seleção de quatro jogadores ativos e sem clube;
- [x] seleção de dois diretores entre os quatro convidados;
- [x] fundador incluído como quinto membro e terceiro integrante da Diretoria;
- [x] quatro consentimentos obrigatórios em 15 minutos;
- [x] convite por DM e alternativa no post quando a DM estiver bloqueada;
- [x] aprovação por um membro com cargo `ADMIN`;
- [x] reprovação com comentário obrigatório e confirmação `OK` do autor;
- [x] criação do cargo colorido, `Chat-<Clube>` e `Voz-<Clube>` (desde a versão 1.6.0, dentro de
      uma das 8 categorias compartilhadas de clube — veja "Provisionamento automático do servidor
      Discord" abaixo — em vez de uma categoria exclusiva por clube);
- [x] acessos privados do clube e atribuição dos cargos `FUNDADOR` e `DIRETORIA`;
- [x] Liga D para as primeiras oito aprovações e lista de espera depois disso;
- [x] banco atualizado antes do Discord e retomada idempotente após reinício;
- [x] auditoria da aprovação, reprovação e conclusão do provisionamento;
- [x] migração PostgreSQL versionada.

## Parte 2a concluída — dissolução manual

- [x] `/clube dissolver` disponível apenas no canal de texto do próprio clube;
- [x] somente o fundador pode iniciar, com confirmação explícita (`Dissolver clube` / `Cancelar`);
- [x] exclusão do cargo colorido, `Chat-<Clube>` e `Voz-<Clube>` (a categoria compartilhada
      nunca é excluída — outros clubes continuam usando-a);
- [x] remoção de `FUNDADOR` e `DIRETORIA` de todos os integrantes;
- [x] encerramento de todos os vínculos ativos e liberação imediata dos cinco jogadores;
- [x] identidade e recursos do Discord removidos do cadastro; identificador anônimo preservado
      para não quebrar referências históricas futuras;
- [x] banco atualizado antes da limpeza do Discord e retomada idempotente após reinício, seguindo
      o mesmo princípio do provisionamento;
- [x] antigo fundador livre para criar um novo clube imediatamente, sem período de espera;
- [x] DM de confirmação ao fundador ao final do processo.

## Parte 2b concluída — regularização, saída, remoção e sucessão de liderança

- [x] `/clube sair` — saída voluntária de um jogador comum, com confirmação explícita
      (`Sair do clube` / `Cancelar`); preserva posição, MMR e histórico (RF-DIS-005);
- [x] fundador não pode sair pelo botão (precisa dissolver ou completar a sucessão) e diretor
      precisa ser substituído antes de poder sair (RF-DIS-005, RF-DIS-007);
- [x] `/clube remover <jogador> <motivo>` — qualquer diretor abre uma votação REMOVER/MANTER no
      canal do clube; os três diretores votam uma vez cada, duas decisões iguais encerram a
      votação, prazo máximo de 12 horas com expiração automática (RF-DIS-006);
- [x] `/clube substituir-diretor <substituto> [diretor]` — o fundador troca um diretor ativo por um
      membro indicado (convite por DM com confirmação), ou preenche uma vaga já aberta por saída de
      diretor do servidor quando `diretor` é omitido (RF-DIS-007, RF-DIS-008);
- [x] `/clube indicar-sucessor <sucessor>` — os dois diretores remanescentes indicam o(a) novo(a)
      fundador(a) após a saída do fundador do servidor; só segue para o convite quando os dois
      concordam no mesmo nome (RF-DIS-008);
- [x] saída do servidor do Discord processada automaticamente: encerra o vínculo, notifica o canal
      do clube e abre — quando necessário — a sucessão do fundador ou a substituição do diretor,
      com prazo obrigatório de 5 dias (RF-DIS-008);
- [x] regularização por falta de membros (abaixo de 5 ativos) e por liderança irregular, ambas com
      prazo de 5 dias, cancelamento automático se corrigidas e dissolução automática caso o prazo
      vença sem correção (RF-DIS-004, RF-DIS-008);
- [x] indicação de sucessor que já é um dos dois diretores remanescentes abre automaticamente uma
      terceira substituição obrigatória, preservando sempre três integrantes na Diretoria;
- [x] rede de segurança contra a corrida entre a anonimização do perfil e o processamento da saída
      do clube no mesmo evento `GuildMemberRemove` (ver "Segurança do fluxo" abaixo);
- [x] `/clube transferir-fundacao <novo-fundador>` — transferência voluntária e imediata da
      fundação para outro integrante do próprio clube, sem precisar sair do servidor nem dissolver
      o clube; só o fundador pode usar, apenas no canal de texto do clube, apenas com integrantes
      ativos do mesmo clube; a Diretoria continua com exatamente três pessoas depois da troca (o
      antigo fundador só perde a cadeira de diretor se o indicado ainda não fosse diretor); todos
      os integrantes ativos do clube são avisados por DM, além do aviso trilíngue no canal;
- [x] sincronização real dos cargos `FUNDADOR`/`DIRETORIA` no Discord em toda mudança de
      liderança — correção de uma falha em que `/clube indicar-sucessor` e
      `/clube substituir-diretor` (após o aceite por DM) só atualizavam o banco de dados, sem
      mover os cargos reais do Discord (ver "Correções de compatibilidade" abaixo).

## Parte 2c concluída — Liga de Clubes e contratação/transferência

- [x] `Club.originLanguage` e limite de vagas por origem de idioma (60 inglesa; português e
      espanhol somados, até 40), verificado atomicamente na aprovação de cada clube (RF-CLB);
- [x] campos mensais de estatística no clube (`monthlyTitles`, `monthlyMatchWins`,
      `monthlyGoalsFor`, `monthlyGoalsAgainst`) — permanecem em zero até o módulo de campeonato
      (RF-CAM) existir, o mesmo princípio já usado para o MMR de jogador aguardando o módulo de
      partidas;
- [x] painel público **RANKING CLUBES** no canal `club-ranking`: paginado por Liga A, B, C, D e
      lista de espera "AGUARDANDO LIGA D" (em grupos de 10), navegação ephemeral, consulta de
      clube (fundador, diretores, pontos, liga e histórico mensal) e recriação automática se a
      mensagem fixa for apagada — mesmo princípio já usado no painel do Score Mundial (RF-CLB-005);
- [x] fechamento mensal automático e idempotente (00:00 America/Sao_Paulo, todo dia 1º):
      promoção/rebaixamento entre ligas adjacentes, preenchimento quando uma liga superior tem
      menos de 5 clubes ativos, elegibilidade de 7 dias desde a aprovação, troca entre a Liga D e
      a lista de espera, arquivamento imutável em `ClubMonthlyClosing` e zeramento dos pontos do
      mês para todos os clubes — reexecutar após uma queda do bot não duplica nem repete o
      fechamento, pois toda a operação roda em uma única transação Serializable (RF-CLB-003/004);
- [x] candidatura de contratação/transferência iniciada por um post no fórum `JOIN A CLUB` com o
      título `/entrar-clube`, `/join-club` ou `/unirse-club` (RF-CON-001);
- [x] seleção de clube de destino e posição desejada; detecção automática de transferência quando
      o candidato já pertence a outro clube (RF-CON-002);
- [x] painel de decisão da Diretoria em uma thread **privada** dentro do canal `club-signings`
      (CONTRATAÇÃO) — acesso restrito a quem possuir, ao mesmo tempo, o cargo global `DIRETORIA` e
      o cargo do clube escolhido, checado cargo a cargo no momento de adicionar cada diretor à
      thread (RF-CON-003);
- [x] votação **Aprovar/Reprovar** com 2 votos iguais encerrando a decisão entre os 3 diretores, ou
      unanimidade dos 2 sob Liderança Irregular (RF-CON-004);
- [x] assinatura ou cancelamento do contrato em até 24 horas após a aprovação; ao assinar, troca o
      cargo de clube e a posição do jogador, nunca deixando um vínculo duplo durante uma
      transferência; limite de 15 integrantes por clube aplicado atomicamente (a primeira
      assinatura concluída vence a vaga; as demais são canceladas automaticamente) (RF-CON-005,
      RF-CLB-006);
- [x] transferência de um fundador ou diretor do clube de origem fica bloqueada até a sucessão
      (`/clube indicar-sucessor`) ou substituição (`/clube substituir-diretor`) ser concluída lá —
      reaproveita os fluxos já existentes da Parte 2b em vez de duplicar a lógica (RF-CON-005);
- [x] canais `world-score` e `club-ranking` só-de-botões desde a 1.10.0 (substituindo a limpeza
      automática usada até a 1.9.0): ninguém além do bot e do `ADMIN` escreve texto ali, toda a
      interação é pelos botões do painel fixo;
- [x] comandos `/clube` (com todos os subcomandos e opções) e `/jogador` com nome e descrição
      localizados em inglês, português e espanhol (`setNameLocalizations`/
      `setDescriptionLocalizations`), sugeridos pelo próprio cliente do Discord conforme o idioma
      configurado por quem está digitando — independente dos cargos de idioma da pessoa;
- [x] fóruns de contratação por idioma (`join-a-club` e `entrar-no-clube`) incluídos no
      provisionamento automático do servidor; o módulo RF-CON vigia os dois ao mesmo tempo (a
      configuração aceita `DISCORD_CLUB_CANDIDACY_FORUM_EN_ID` e `..._ES_BR_ID`, além do singular
      herdado).

## Parte 2d concluída — estrutura do servidor por idioma e fóruns de ajuda

- [x] as comunidades de idioma foram mescladas em **duas** categorias no provisionamento: `EN`
      (inglês) e `ES - BR` (português e espanhol juntos, visível a quem tem o cargo `PORTUGUÊS`
      **ou** `ESPANHOL`);
- [x] cada categoria de idioma recebe a estrutura básica (`text-chat` e `voice-chat`) mais cinco
      recursos (a partir da 1.10.0): um canal `help-chat`/`ajuda-chat` de bate-papo livre logo
      acima do fórum de ajuda, o fórum de ajuda, um fórum de contratação (RF-CON), um fórum de
      partida (RF-PAR-001) e um canal "procurar time" (`find-a-team` / `procurar-time`);
- [x] no fórum de ajuda o bot publica sozinho, na primeira execução, um post por tópico do projeto
      — Scores, Ranking de clubes/Liga, Campeonato, Clube, Partida Mix, Partida Normal e
      Contratação — em inglês no fórum `EN` e em português + espanhol no fórum `ES - BR`;
      Campeonato, Partida Mix e Partida Normal (ainda não construídos) trazem um aviso do que está
      por vir;
- [x] os posts de ajuda são idempotentes: registrados por tópico em `SystemSetting`, uma retomada
      após uma queda só cria os que faltam, sem duplicar; membros não abrem posts novos no fórum de
      ajuda, mas podem comentar dentro de cada tópico;
- [x] o provisionamento passou a criar também os recursos **reservados** de partidas e campeonato
      (ainda sem efeito no motor de filas/times em si): os cargos `ORGANIZADOR` e `CAMP`, um fórum
      de partida por idioma (`start-a-match` / `organizar-partida`, RF-PAR-001, desde a 1.10.0 —
      antes um único fórum global `ORGANIZAR PARTIDA`), a categoria `PARTIDAS EM ANDAMENTO`
      (RF-PAR-006), o canal `championship` (RF-CAM-004) e o canal restrito `founders`/FUNDADORES
      (RF-CAM-009), atendendo ao pedido de já criar todos os canais e cargos do projeto, mesmo os
      de funções ainda não construídas;
- [x] contagem de recursos do provisionamento e testes de bootstrap atualizados para a nova
      estrutura (12 cargos, 2 categorias de idioma + PARTIDAS EM ANDAMENTO, 7 fóruns, 14 posts de
      ajuda, 32 canais no total desde a 1.10.0).

## Provisionamento automático do servidor Discord

- [x] na primeira conexão com `DISCORD_ENABLED=true` e banco de dados disponível, o SOPO cria
      sozinho todos os cargos, canais e categorias necessários para o projeto — incluindo os
      reservados para funções ainda não construídas (ranque de clubes e contratação) — e grava um
      `.env.discord-generated` com os IDs reais, pronto para colar no `.env`;
- [x] inclui duas categorias por idioma (`EN` e `ES - BR`, esta última mesclando português e
      espanhol), cada uma com `text-chat`, `voice-chat`, um canal de ajuda livre (`help-chat`),
      um fórum de ajuda (com posts), um fórum de contratação, um fórum de partida e um canal
      "procurar time", visíveis apenas a quem tem o(s) cargo(s) daquele idioma (veja "Parte 2d"
      acima);
- [x] inclui as 8 categorias compartilhadas de clube (`CLUBS 1` a `CLUBS 8`), onde os canais de
      texto e voz de cada clube aprovado são criados — nunca uma categoria por clube — para não
      esbarrar nos limites do Discord de 50 categorias por servidor e 50 canais por categoria
      mesmo com muitos clubes ativos ao mesmo tempo; as permissões que restringem cada canal ao
      próprio clube ficam no canal, não na categoria compartilhada;
- [x] inclui os recursos reservados de partidas/campeonato (cargos `ORGANIZADOR` e `CAMP`, um
      fórum de partida por idioma, categoria `PARTIDAS EM ANDAMENTO`, canais `championship` e
      `founders`) — criados agora, sem efeito até os módulos correspondentes existirem (veja
      "Parte 2d");
- [x] roda uma única vez — o resultado fica marcado em `SystemSetting` e a rotina nunca mais
      executa, mesmo entre reinícios, para não recriar nem duplicar recursos;
- [x] idempotente e retomável: reconhece por nome um cargo ou canal já existente (por exemplo, de
      uma configuração manual anterior) em vez de duplicar, e retoma de onde parou se o SOPO cair
      no meio do processo, sem repetir o que já foi criado (mesmo princípio já usado no
      provisionamento de cada clube).

## Próximas partes da Etapa 2

- [ ] partidas comuns 5v5/6v6 (RF-PAR): fila, check-in, formação de times, canais temporários de
      sala, MMR aleatório e painel de resultado por maioria de votos.
- [ ] torneio/campeonato entre clubes (RF-CAM), com idioma escolhido pelo organizador (inglês
      apenas, ou formato bilíngue com duas mensagens em português e espanhol); alimenta os títulos,
      vitórias de campeonato e gols usados no desempate da liga (Parte 2c) e a Pontuação de Clube
      mensal, que hoje permanece em zero.

Os dois itens acima dependem um do outro na ordem listada (campeonato precisa de partidas) e ficam
fora do escopo desta entrega — o mesmo princípio já aplicado à Parte 2a, que só avança
funcionalidades cujas dependências já existem no código.

## Segurança do fluxo

A aprovação grava o clube e os cinco vínculos em uma única transação. Somente depois disso o bot
cria recursos no Discord. Cada ID criado é salvo imediatamente. Se o processo for encerrado no
meio, a próxima execução encontra o estado `PROVISIONING`, reutiliza o que já existe e continua a
partir do ponto seguro.

Solicitações, prazos e entregas dos convites também ficam persistidos. O ciclo de recuperação roda
ao iniciar o bot e depois a cada 30 segundos — incluindo agora a expiração de votações de remoção
sem decisão, a varredura de regularização (transforma clubes vencidos em dissolução automática) e
uma varredura de saídas "órfãs".

A saída do servidor do Discord dispara dois ouvintes independentes do mesmo evento
`GuildMemberRemove`: o módulo de jogadores anonimiza o perfil (zerando o vínculo por
`discordUserId`) e o módulo de clubes processa a saída do clube. Para não depender da ordem entre
os dois, o processamento de clubes é identificado pelo `profileId` (estável), não pelo
`discordUserId`, e o módulo de clubes é registrado antes do módulo de jogadores em `client.js` para
reduzir a janela de corrida. Como rede de segurança definitiva, o ciclo de recuperação a cada 30
segundos varre vínculos ativos cujo perfil já esteja anonimizado e processa a saída que porventura
tenha sido perdida.

## Validação automatizada

- esquema Prisma gerado e validado;
- verificação estática de JavaScript e JSDoc;
- regras de nome, cor, integrantes, prazos e recursos testadas;
- componentes com resposta pessoal em um único idioma (inglês, português ou espanhol) e mensagens
  trilíngues no canal do clube, além da análise administrativa, testados;
- repetição simultânea, interação expirada e componente antigo testados sem interromper o bot;
- provisionamento automático do servidor testado: criação completa na primeira execução,
  reaproveitamento de cargos/canais já existentes pelo nome, e retomada sem duplicar depois de uma
  queda no meio do processo;
- build e verificação de execução sem Discord concluídos.

## Validação integrada pendente

O ambiente de construção não possui daemon Docker nem acesso ao servidor Discord. No computador
de desenvolvimento, execute `pnpm.cmd setup`, siga [CONFIGURAR_DISCORD.md](CONFIGURAR_DISCORD.md)
e realize o roteiro de teste da Etapa 2 antes de usar o servidor oficial.

## Correções de compatibilidade

- `23/07/2026` — versão 1.15.2: correção do deploy no Render. O `render.yaml` (Blueprint) foi
  **removido**: no plano **grátis**, o Blueprint do Render recusa o plano Free (erro "Failed sync" —
  "no such plan free for service type web"). O guia passou a orientar a criação pelo **Web Service**
  manual (**New → Web Service**, Runtime **Docker**, Dockerfile Path `./infra/docker/Dockerfile`,
  Instance Type **Free**), que aceita o Free normalmente, com todas as variáveis preenchidas à mão
  (bloco "Add from .env"). Nenhuma mudança de código além da versão.
- `23/07/2026` — versão 1.15.1: **hospedagem pelo Render** (a pedido do projeto). Guia
  `docs/HOSPEDAGEM_24_7.md` reescrito para o Render + Neon (Postgres grátis) + serviço de ping
  (UptimeRobot/cron-job.org batendo em `/api/health` para o plano grátis não hibernar). A porta
  passou a aceitar a `PORT`
  injetada pelo Render (`SOPO_PORT ?? PORT ?? 3000`). O provisionamento agora **imprime no log** o
  bloco de identificadores dos cargos/canais (além do arquivo `.env.discord-generated`), para hosts de
  disco efêmero como o Render — e tolera a falha de gravar o arquivo. Correção importante de build: o
  login pelo Discord passou a tratar cookies **sem** o pacote `@fastify/cookie` (serialização à mão),
  para não exigir uma atualização do `pnpm-lock.yaml` — assim o `docker build` com `--frozen-lockfile`
  continua funcionando (nenhuma dependência nova entrou no projeto).
- `23/07/2026` — versão 1.15.0: **títulos de campeonato + app web público com login pelo Discord.**
  (1) Novo campo `Club.championshipTitles` (migração `20260728000000_championship_titles`): +1 sempre
  que um clube vence um campeonato (final normal ou por W.O.); é **permanente e cumulativo** (o reset
  bimestral nunca o toca) e **não muda a colocação na liga**. Revertido junto na correção
  administrativa de uma final. Exibido no painel RANKING CLUBES (nova coluna 🏆 na imagem e no
  detalhe) e na web. (2) App web reorganizado em abas — **Jogadores**, **Clubes** (todas as
  informações públicas dos clubes: liga, pontos, títulos, fundador, diretores) e **Campeonatos**
  (chave/placar/campeão ao vivo, atualizando a cada 15s). Novas rotas públicas `GET /api/clubs` e
  `GET /api/championships`. (3) **Login pelo Discord** (`apps/server/src/auth.js`, opcional via
  `config.auth.enabled`): OAuth2 authorization-code com `fetch` nativo e sessão em cookie httpOnly
  assinado por HMAC (sem dependência nova — cookies à mão desde a 1.15.1); o cargo `ORGANIZADOR` é resolvido no login
  consultando o membro do servidor com o token do bot. Rotas de escrita do organizador na web
  (criar, aprovar/reprovar, sortear chave, agendar, publicar, check-in, sala, resultado, W.O.,
  cancelar), cada uma protegida por `requireOrganizer`, operando sobre o mesmo `championshipService`
  e disparando os efeitos no Discord (placar `@CAMP`, canal dos fundadores, sala) por uma **ponte**
  (`championshipBridge`) entre o app web e o controlador do Discord no mesmo processo. Sem as
  variáveis de OAuth, o site fica só de leitura pública e o bot funciona igual. Novas variáveis:
  `SOPO_SESSION_SECRET`, `DISCORD_OAUTH_CLIENT_SECRET`, `DISCORD_OAUTH_REDIRECT_URI` (opcional).
  Guia de hospedagem reescrito para o **Render** (Web Service grátis + banco Neon + serviço de ping
  anti-hibernação) com a seção de login pelo Discord. Três revisões
  adversariais (segurança do login, títulos,
  ponte/web) confirmaram as propriedades de segurança (sem bypass de autorização, sessão não
  forjável, sem XSS) e corrigiram: o login passou a exigir o cargo de organizador para ligar (senão
  o painel ficaria mudo), os tokens de sessão e de `state` ganharam um campo de tipo para não serem
  intercambiáveis, e as falhas de efeito no Discord vindas de ações da web passaram a ser engolidas
  e registradas (a gravação no banco nunca é desfeita por um `@CAMP` que falha).
- `23/07/2026` — versão 1.14.0: construído o **módulo interativo de campeonato (RF-CAM)** completo
  sobre a fundação da 1.13.0. Novo repositório, serviço e controlador de Discord: painel do
  organizador no canal `championship` (criar campeonato com idioma + modalidade, aprovar/reprovar
  inscrições com congelamento na 8ª, sortear a chave, definir horários com validação de intervalo,
  publicar, gerir cada confronto), inscrição pelo botão **Inscrever meu clube** (só o fundador, com
  as validações de elegibilidade do RF-CAM-002), **canal só-de-fundadores** criado para os 8 clubes
  escolhidos, escalação de titulares/reservas pelo fundador/diretor, abertura de check-in com
  confirmação de presença, sala **STRIKERS CLUB** com senha de duas letras enviada só aos dois
  clubes, **registro de resultado pelos dois clubes** com aplicação automática quando coincidem e
  estado **RESULTADO DIVERGENTE** quando divergem (resolvido pelo organizador), avanço da chave,
  **+1 ponto de clube** por vitória e **+3 de bônus** de título, **+40/−20 de MMR** aos jogadores
  que confirmaram presença, W.O., correção administrativa com reversão auditada, e retomada
  `PAUSADO POR REINÍCIO` (RF-CAM-012). O placar ao vivo é uma mensagem editada no canal de
  campeonato que marca **@CAMP** (nunca @everyone), com botão de opt-in do cargo `CAMP`. Só o cargo
  `ORGANIZADOR` gere (ter só `ADMIN` não dá acesso), qualquer organizador pode gerir, e há no
  máximo **um campeonato por idioma** ao mesmo tempo (checado na transação e por índice único
  parcial no banco). Nova migração `20260727000000_championship_play` (escalações, registros de
  resultado, sala e o índice único parcial). O app web ganhou a seção **Campeonatos em andamento**
  (chave, confrontos, placar e campeão ao vivo) via a rota `GET /api/championships`. Roteiro de
  teste manual em `docs/CONFIGURAR_DISCORD.md` ("Teste do campeonato (RF-CAM)"). Três revisões
  adversariais (subagentes dedicados) antes da entrega encontraram e corrigiram: os confrontos
  dependentes (semifinais e final) ficavam presos em `PENDING` após o avanço e nunca abriam o
  check-in, o que impedia o MMR das duas últimas rodadas — agora cada confronto é promovido a
  `SCHEDULED` assim que os dois clubes são conhecidos; o registro de resultado passou a exigir que o
  check-in tenha sido aberto (evita aplicar pontos sem MMR); a alternância do cargo `CAMP` passou a
  confirmar a interação antes da chamada ao Discord; o app web passou a incluir os campeonatos
  recém-concluídos (para o campeão aparecer); e o registro de resultado por fundador/diretor ganhou
  um ponto de entrada próprio no painel (**Registrar resultado**).
- `23/07/2026` — versão 1.13.0: (2) canais temporários de equipe das partidas passaram de texto
  para **voz** (`GuildVoice`, permissões Connect/Speak); (3) painel RANKING CLUBES mostra **até 8
  clubes por liga por página** e a bacia de excedentes virou **"SEM LIGA"** (nome interno segue
  `WAITING_LEAGUE_D`); (4) a liga passou a **reorganizar semanalmente** (1º sobe, último desce, sem
  zerar) e a **zerar pontos a cada 2 meses** (clubes ficam na liga atual) — o antigo
  `runMonthlyClosing` virou `runWeeklyReorganization` + `runPointsReset`, com um agendador
  `league-scheduler.js` de hora em hora, idempotente por tempo; domínio com `shouldRunWeeklyReorganization`
  / `shouldRunBimonthlyPointsReset` + testes. (1) **Começou o campeonato (RF-CAM):** schema
  (`Championship`/`ChampionshipEntry`/`ChampionshipMatch` + enums, migração
  `20260726000000_championships`) e domínio puro (`packages/core/src/championships`, inscrição/chave/
  pontuação/um-por-idioma) com testes; painel do organizador, canal de fundadores, placar ao vivo e
  app web são o próximo módulo. (5) mudanças propagadas ao spec RF-PAR-006/RF-CLB-003/004/005,
  posts de ajuda, roteiros e `PAINEL_CAMPEONATO_ESPEC.md`.
- `23/07/2026` — versão 1.12.0: construído o **sistema de partidas comuns 5v5/6v6** (RF-PAR), Mix e
  Normal — schema (MatchQueue/MatchParticipant/MatchVote/MatchPlayerLockout + enums e migração
  `20260725000000_matches`), domínio puro em `packages/core/src/matches` (formação de times,
  apuração de votos, sorteio de MMR, prazos) com testes, repositório atômico
  `packages/database/src/match-repository.js` (MMR + vitórias/derrotas + trava de posição +
  penalidades + reinício + correção admin), serviço em core, e o controlador
  `apps/server/src/discord/match.js` (fóruns `/partida`, painéis, botões, timers em memória, canais
  temporários por equipe, votação ao vivo). Ligado no `client.js`/`index.js`. Posts de ajuda
  Mix/Normal saíram de "em breve". Ficaram documentados para depois: transcrição de 7 dias
  (RF-PAR-006) e detecção automática de fraude (RF-PAR-011, estado `UNDER_REVIEW` já no schema).
  Pontos de clube seguem exclusivos do campeonato. Próximo módulo: campeonato (RF-CAM), veja
  `docs/PAINEL_CAMPEONATO_ESPEC.md`.
- `23/07/2026` — versão 1.11.0: posts de ajuda enriquecidos — cada post passou a dizer onde a ação
  é feita e a trazer uma seção de regras/requisitos daquela função (tirados do
  `SOPO_ESPECIFICACAO_REQUISITOS_v1.0.md`), e foi adicionado o post **Fundador de clube** (o que o
  fundador pode e não pode fazer). São 8 posts por fórum de ajuda agora (antes 7); contagem de
  posts do bootstrap.test.js atualizada (16 threads). Corrigido um bug de teste pré-existente em
  `clubs.test.js`: cinco mocks de `clubService` não tinham `expireBoardRemovalCases`,
  `listOrphanedDepartedMemberships` e `sweepClubRegularization`, que `recoverPersistentWork()`
  chama em `controller.start()` — sem eles, seis testes falhariam ao rodar de verdade. A
  especificação do painel de campeonato pedida (itens do organizador) foi registrada em
  `docs/PAINEL_CAMPEONATO_ESPEC.md` para a build futura do RF-CAM.
- `23/07/2026` — versão 1.10.0: restrição de canal para comandos (`/jogador pesquisar` só em
  `world-score`; subcomandos de `/clube` só no canal de texto do próprio clube, apontando o canal
  certo quando usado no lugar errado); prioridade de idioma por cargo corrigida para estrita e fixa
  (inglês, depois português, depois espanhol, não importa quantos cargos a pessoa tenha ao mesmo
  tempo — substitui a regra combinada da 1.4.0, linha abaixo); novo canal `help-chat`/`ajuda-chat`
  em cada categoria de idioma, logo acima do fórum de ajuda, onde os membros conversam livremente
  (o fórum de ajuda só recebe posts do bot); fórum de partida por idioma (`start-a-match` /
  `organizar-partida`, RF-PAR-001) substituindo o antigo fórum global único `ORGANIZAR PARTIDA` — o
  motor de filas, times, confirmação e votação (RF-PAR) em si fica para uma próxima entrega; canais
  `world-score` e `club-ranking` agora são só-de-botões (ninguém além do bot e do `ADMIN` escreve
  texto ali), substituindo a limpeza automática de mensagens da 1.8.0; o placar do RANKING CLUBES
  passou a ser um card gráfico, no mesmo formato visual do Score Mundial, em vez de campos de texto
  no embed. Confirmado com quem pediu: os Pontos de Clube e os bônus de MMR de clube continuam
  reservados exclusivamente para resultados de campeonato (RF-CAM), nunca para partidas Mix/Normal.
- `23/07/2026` — versão 1.9.0: adicionada a Parte 2d (reestruturação do servidor por idioma e
  fóruns de ajuda — veja a seção acima). As três categorias de idioma foram mescladas em duas
  (`EN` e `ES - BR`); cada categoria de idioma ganhou um fórum de ajuda (com sete posts
  explicativos publicados pelo próprio bot), um fórum de contratação e um canal "procurar time". O
  fórum global `JOIN A CLUB` foi substituído pelos fóruns de contratação por idioma, e o módulo
  RF-CON passou a vigiar os dois ao mesmo tempo (`DISCORD_CLUB_CANDIDACY_FORUM_EN_ID` e
  `..._ES_BR_ID`, mantendo o singular herdado como reserva). O provisionamento também passou a criar
  os recursos reservados de partidas/campeonato (`ORGANIZADOR`, `CAMP`, `ORGANIZAR PARTIDA`,
  `PARTIDAS EM ANDAMENTO`, `championship`, `founders`), atendendo ao pedido de já criar todos os
  canais e cargos do projeto. Testes de bootstrap e contagens de recursos atualizados; nenhuma
  mudança de schema no banco.
- `23/07/2026` — versão 1.8.0: adicionada a Parte 2c (Liga de Clubes e contratação/transferência —
  veja a seção acima). Também adicionada, a pedido do projeto, a localização nativa dos comandos
  `/clube` e `/jogador` (nome e descrição em inglês, português e espanhol via
  `setNameLocalizations`/`setDescriptionLocalizations`), e a limpeza automática a cada 1 minuto dos
  canais `world-score` e `club-ranking`, mantendo somente a respectiva mensagem fixa.
- `23/07/2026` — versão 1.7.0: revertido o sistema de resposta em um único idioma por pessoa no
  módulo de clubes (introduzido na versão 1.4.0). Toda resposta de clube — formulários, botões,
  DMs, mensagens de erro, avisos no canal do clube — voltou a ser sempre trilíngue (inglês,
  português e espanhol, nessa ordem), agora com a bandeira do país correspondente (🇺🇸 EUA, 🇧🇷
  Brasil, 🇪🇸 Espanha) no início e no fim de cada trecho traduzido. A única exceção continua sendo
  o painel administrativo de aprovação/reprovação e o modal de reprovação, sempre em inglês por
  ser tela de uso interno da administração. Também adicionadas ao mapa de traduções em inglês e
  espanhol de erros de clube quatro mensagens que faltavam (identificador de solicitação inválido,
  solicitação de criação não encontrada, solicitação incompleta e conflito de criação), que antes
  vazavam texto em português para uma tela administrativa em inglês. Esta mudança não afeta o
  módulo de perfil de jogador (Etapa 1), que continua respondendo em um único idioma por pessoa.
- `23/07/2026` — versão 1.6.0: adicionado o provisionamento automático do servidor Discord (cargos,
  canais, fórum de criação e três categorias exclusivas por idioma), executado uma única vez na
  primeira conexão, com geração de `.env.discord-generated` já preenchido com os IDs reais —
  reconhece um recurso já configurado no `.env` atual antes de procurar pelo nome, para não
  duplicar canais em um servidor já configurado manualmente. Os canais de cada clube passaram a
  ser criados dentro de uma das 8 categorias compartilhadas (`CLUBS 1`–`CLUBS 8`), em vez de uma
  categoria exclusiva por clube, para não esbarrar nos limites do Discord de 50 categorias por
  servidor e 50 canais por categoria; a dissolução de um clube não apaga mais a categoria
  (compartilhada com outros clubes), só os dois canais e o cargo do próprio clube.
- `23/07/2026` — versão 1.5.0: corrigida uma falha em que o aceite de `/clube indicar-sucessor`
  (sucessão de fundador) e do convite de `/clube substituir-diretor` (substituição de diretor)
  atualizava apenas o banco de dados — os cargos reais `FUNDADOR`/`DIRETORIA` no Discord não eram
  concedidos a quem entrou nem retirados de quem saiu, deixando o Discord fora de sincronia com o
  clube. Adicionado `/clube transferir-fundacao <novo-fundador>`, uma transferência voluntária e
  imediata da fundação (diferente de `indicar-sucessor`, que só é possível depois que o fundador
  sai do servidor): só o próprio fundador pode usar, apenas no canal do clube, apenas com um
  integrante ativo do mesmo clube; a Diretoria é mantida em exatamente três pessoas, e todo o
  clube é avisado por DM além do aviso no canal.
- `23/07/2026` — versão 1.4.0: as respostas pessoais do módulo de clubes (convites por DM, modais,
  confirmações de botão, mensagens de erro) passaram a ser exibidas em um único idioma — inglês,
  português ou espanhol — escolhido pelos cargos de idioma da pessoa (inglês com os três cargos,
  português com dois cargos quando presente, inglês como padrão sem nenhum cargo). As mensagens
  compartilhadas — post inicial de criação na thread, painel de votação de remoção, avisos de
  liderança e de saída no canal do clube — passaram a ser sempre trilíngues, na ordem inglês,
  português e espanhol. O título de criação no fórum `CRIAÇÃO` ganhou a variante `/create-club`,
  ao lado de `/criar-clube` e `/crear-club`. Requer o novo cargo `INGLÊS`
  (`DISCORD_ROLE_ENGLISH_ID`), obrigatório junto com os cargos de português e espanhol.
- `23/07/2026` — versão 1.3.5: adicionada a Parte 2b da Etapa 2 — saída voluntária, remoção por
  votação da Diretoria, substituição de diretor, sucessão de fundador e regularização automática
  com dissolução (veja "Parte 2b" acima). Ordem de registro dos módulos de Discord ajustada em
  `client.js` (clubes antes do ranking de jogadores) para reduzir a janela de corrida entre a
  anonimização de perfil e o processamento de saída de clube no mesmo evento do Discord. Uma
  revisão adversarial antes desta entrega encontrou e corrigiu cinco falhas: recusa de convite de
  liderança (substituição de diretor e sucessão de fundador) sem checar se quem clicou era o
  próprio indicado; `/clube substituir-diretor` sem `diretor` podia preencher o caso de liderança
  errado quando havia mais de um pendente; um diretor podia "ressuscitar" um sucessor já recusado
  ao indicá-lo de novo, por causa de uma aprovação antiga do outro diretor que não era descartada;
  um voto de remoção podia ser concluído mesmo com o clube já em processo de dissolução; e uma
  proposta de remoção podia ser aberta mesmo com a liderança do clube em estado irregular, quando o
  correto é resolver a sucessão ou substituição pendente primeiro.
- `23/07/2026` — versão 1.3.4: corrigida a exclusão automática das respostas privadas do Score
  Mundial (módulo de jogadores), que podia ser cancelada por engano quando mais de uma pessoa
  usava os botões de paginação do painel público fixo ao mesmo tempo.
- `23/07/2026` — versão 1.3.3: adicionada a dissolução manual de clube (`/clube dissolver`, veja
  "Parte 2a" acima). Mensagem de erro ao convidar membros sem perfil ativo passou a citar
  exatamente quem precisa recriar o perfil. Comandos de barra desatualizados que não existem mais
  recebem uma resposta orientando a usar a versão mais recente em vez de deixar a interação
  travada até expirar ("SOPO não respondeu a tempo") — essa resposta foi depois restrita apenas a
  subopções desconhecidas do próprio `/jogador`, para não impedir o novo `/clube` de responder. O
  teste automatizado do modelo de `.env` deixou de depender do diretório de onde o `pnpm test` é
  iniciado, evitando um falso `ENOENT` em execuções no Windows.
- `22/07/2026` — versão 1.3.2: cliques repetidos deixam de abrir transações concorrentes para a
  mesma pessoa, erros de resposta ficam contidos no módulo de clubes e componentes antigos exibem
  uma orientação. Consultas ao PostgreSQL possuem limite de espera, e uma segunda execução local
  é recusada antes de disputar a sessão do bot no Discord.
- `22/07/2026` — versão 1.3.1: todos os botões, modais e seletores de clubes passaram a confirmar
  ou abrir a interação antes de consultar Discord e PostgreSQL. O seletor serializado mantém mínimo
  e máximo de quatro jogadores e agora deixa explícito que o fundador já é o quinto membro. Erros
  transitórios do cliente Discord também deixam de manter a rota de saúde presa em `error` depois
  que a conexão for retomada.
