# SOPO

**Sistema De Organização De Partidas Online** para o servidor Strikers Club no Discord.

Esta versão contém a fundação técnica, a Etapa 1 de jogadores, a Etapa 2 de clubes (criação,
dissolução, saída, remoção por votação da Diretoria, substituição de diretor, sucessão de fundador,
regularização automática, a Liga de Clubes com reorganização semanal e reset bimestral de pontos, e
a Contratação/Transferência), a Etapa 3 de **partidas comuns 5v5/6v6** (RF-PAR, Mix e Normal) e a
Etapa 4 de **campeonato** (RF-CAM) — completa e interativa a partir da 1.14.0. Os Pontos de Clube só
se movem com resultados de campeonato. A partir da 1.15.0 o **app web** é público e ganhou **login
pelo Discord** com painel de organizador, e cada clube tem um **contador de títulos** permanente.

## O que funciona na versão 1.15.0

Esta versão abre o **app web** e adiciona os títulos de campeonato:

- **Títulos acumulados por clube:** cada vez que um clube vence um campeonato, ganha **+1 título**.
  O contador é **permanente e cumulativo** (nunca é zerado, ao contrário dos pontos que resetam a
  cada 2 meses) e **não muda a colocação na liga**. Aparece no painel **RANKING CLUBES** do Discord
  (nova coluna 🏆) e na web.
- **App web público com abas:** **Jogadores** (Score Mundial), **Clubes** (todos os clubes, liga,
  pontos, títulos, fundador e diretores) e **Campeonatos** (chave, confrontos, placar e campeão **ao
  vivo**, atualizando sozinho a cada 15s como o canal `@CAMP`).
- **Login pelo Discord (opcional):** quem entra com o Discord e tem o cargo `ORGANIZADOR` vê o
  **painel do organizador na web** — criar campeonato, aprovar/reprovar clubes, sortear a chave,
  marcar horários, publicar, abrir check-in, gerar sala, registrar resultado e aplicar W.O. As duas
  interfaces (Discord e web) operam sobre o mesmo backend; as ações da web disparam os mesmos avisos
  `@CAMP`, o canal dos fundadores e a sala no Discord. Sem login configurado, o site fica só de
  leitura pública e o bot funciona igual (veja `docs/HOSPEDAGEM_24_7.md`, Parte 6).

## O que funciona na versão 1.14.0

Esta versão constrói o **módulo interativo de campeonato (RF-CAM)** completo, sobre a fundação da
1.13.0. Com o bot rodando, o campeonato acontece inteiro pelo Discord, e a torcida acompanha na web:

- **painel do organizador** no canal `championship` (só o cargo `ORGANIZADOR` — ter `ADMIN` não dá
  acesso; qualquer organizador pode gerir, para se revezarem): criar o campeonato (idioma +
  modalidade 5v5/6v6), aprovar/reprovar inscrições com **congelamento na 8ª**, **sortear a chave**,
  definir os horários (com validação de intervalo mínimo), **publicar** e gerir cada confronto;
- **inscrição pelo fundador** com o botão *Inscrever meu clube* (valida cargo de fundador, cargo do
  clube, fundador no banco, clube ativo sem regularização e o mínimo de membros da modalidade);
- **canal só-de-fundadores** criado para os 8 clubes escolhidos, onde combinam os horários;
- **escalação** de 5–6 titulares e até 3 reservas pelo fundador/diretor, **check-in** com confirmação
  de presença, **sala STRIKERS CLUB** com senha de duas letras enviada só aos dois clubes;
- **registro de resultado pelos dois clubes**: quando coincidem, aplica na hora (vencedor **+1 ponto
  de clube**, título **+3**, **+40/−20 de MMR** a quem confirmou presença) e avança a chave; quando
  divergem, fica em **RESULTADO DIVERGENTE** para o organizador decidir; há **W.O.** e correção
  administrativa auditada;
- **placar ao vivo** no canal de campeonato, marcando **@CAMP** (nunca @everyone), com botão de
  opt-in do cargo `CAMP`; **um campeonato por idioma** de cada vez;
- **app web** com a seção *Campeonatos em andamento* (chave, confrontos, placar e campeão ao vivo).

## O que funciona na versão 1.13.0

Esta versão traz um conjunto de mudanças de regra e **começa o sistema de campeonato**:

- os dois canais temporários de equipe de cada partida (em `PARTIDAS EM ANDAMENTO`) agora são
  canais de **voz** — cada time conversa por voz durante o jogo;
- o painel do **RANKING CLUBES** passou a mostrar **até 8 clubes por liga por página**, e a bacia
  de excedentes (antes "Aguardando Liga D") agora aparece como **"SEM LIGA"**;
- as **ligas se reorganizam a cada semana** (o 1º de cada liga sobe, o último desce) em vez de uma
  vez por mês, e os **pontos de clube são zerados a cada 2 meses** — mas os clubes **permanecem na
  liga atual** no reset, para evitar pontos infinitos e um líder inalcançável. Um agendador roda de
  hora em hora e dispara cada operação só quando chega sua vez (idempotente por tempo);
- **começou o sistema de campeonato (RF-CAM):** a fundação de baixo risco já está no código — o
  schema (`Championship`, `ChampionshipEntry`, `ChampionshipMatch`, migração
  `20260726000000_championships`) e o domínio puro (regras de inscrição, estrutura da chave de 8
  clubes / 2 lados / 7 partidas, pontuação +1/+3/+40/−20, um campeonato por idioma), com testes. O
  painel do organizador no Discord, o canal só-de-fundadores, o placar ao vivo e o app web são o
  próximo módulo, sobre esta fundação (veja `docs/PAINEL_CAMPEONATO_ESPEC.md`).

## O que funciona na versão 1.12.0

Esta versão constrói o **sistema de partidas comuns 5v5 e 6v6** (RF-PAR), Mix e Normal:

- uma partida nasce por um post `/partida` no fórum de partida do idioma (`start-a-match` /
  `organizar-partida`); quem abre escolhe **5v5** ou **6v6** e o modo **MIX** (times sorteados) ou
  **NORMAL** (jogadores escolhem o lado por botões), e já entra como participante;
- a fila exige 10 (5v5) ou 12 (6v6) jogadores e **exatamente dois goleiros**, sempre em times
  opostos; enche em até 5 minutos ou é cancelada;
- check-in obrigatório ao encher (3 minutos + 2 de tolerância); quem falta perde 10 de MMR e fica
  10 minutos bloqueado. O mesmo vale para o **PRONTO** depois que a sala é publicada;
- dois **canais temporários** de equipe são criados em `PARTIDAS EM ANDAMENTO` (cada time só vê o
  seu; `ADMIN` e `ORGANIZADOR` veem os dois) e apagados quando a partida termina;
- a sala (`Partida <MIX|NORMAL> QUEUE#XXX>`), a senha de duas letras e o host são publicados só no
  post original;
- a votação do resultado abre 5 minutos após o início e fica 15 minutos; a maioria (6 de 10 ou 7
  de 12) decide o vencedor, o painel mostra os votos ao vivo. Sem maioria, todos perdem 30 de MMR;
- o resultado aplica MMR (**+20 a +25** aos vencedores, o mesmo de perda aos perdedores, sorteado
  uma vez por partida, piso zero), atualiza vitórias/derrotas e reativa o jogador no Score Mundial;
- um `ADMIN` pode corrigir um resultado depois, com justificativa, revertendo o MMR anterior antes
  de aplicar o novo (tudo auditado);
- ao reiniciar, toda partida não terminal é cancelada sem penalidade e seus canais/post são
  removidos (RF-PAR-012);
- os posts de ajuda **Partida Mix** e **Partida Normal** passaram de "em breve" para as regras do
  jogo já valendo.

Os Pontos de Clube continuam **intocados** por partidas Mix/Normal — eles são exclusivos do
campeonato (RF-CAM), o próximo módulo. Duas peças do RF-PAR ficaram deliberadamente de fora desta
entrega, documentadas para a próxima rodada: o arquivamento da transcrição dos canais por 7 dias
(RF-PAR-006) e a detecção automática de padrões suspeitos (`EM ANÁLISE`, RF-PAR-011) — o estado
`UNDER_REVIEW` já existe no banco para quando a heurística for construída.

## O que funciona na versão 1.11.0

Esta versão enriquece os **posts de ajuda** e fecha um bug de teste pré-existente:

- cada post do fórum de ajuda agora traz, além do resumo, **onde cada ação é feita** (o canal/fórum
  certo) e uma seção de **regras e requisitos** daquela função, tirados da especificação do projeto
  — por exemplo, o post de Clubes lista que um clube precisa de pelo menos 5 membros e é dissolvido
  em 5 dias se ficar abaixo disso, entre outras regras;
- novo post **Fundador de clube**, explicando o que o fundador **pode** (dissolver, substituir
  diretor, transferir a fundação, inscrever o clube em campeonato) e o que **não pode** (sair
  direto, ser removido por votação, assinar em outro clube sem antes passar a fundação);
- os posts de **Campeonato**, **Partida Mix** e **Partida Normal** continuam marcados como "em
  breve", mas já trazem as regras previstas (pontuação, MMR, check-in, votação de resultado etc.),
  para o servidor já nascer documentado;
- agora são **8 posts por fórum de ajuda** (antes 7);
- correção de um bug de teste pré-existente em `clubs.test.js`: cinco mocks não tinham três métodos
  que a recuperação de estado do controlador chama, o que faria seis testes falharem ao rodar de
  verdade.

A especificação do **painel de campeonato** (o que a pessoa responsável pediu: criar evento, idioma,
clubes, partida atual/próxima, horários, placar ao vivo com pontos ao clube, escalação
titular/reserva, canal por idioma atualizado ao vivo, canal só dos fundadores dos clubes que vão
jogar, acesso só-`ORGANIZADOR`, um campeonato por idioma, revezamento entre organizadores) foi
registrada em `docs/PAINEL_CAMPEONATO_ESPEC.md` para a construção futura — o módulo em si (RF-CAM)
depende do motor de partidas (RF-PAR) e ainda não foi construído.

## O que funciona na versão 1.10.0

Esta versão fecha pontas soltas de idioma e de canal, e prepara a estrutura para o módulo de
partidas (RF-PAR), ainda não construído nesta entrega:

- **restrição de canal para comandos**: `/jogador pesquisar` só funciona no canal `world-score`, e
  os subcomandos de `/clube` só funcionam no canal de texto do próprio clube — fora do canal
  certo, em vez de um erro genérico, o SOPO aponta o canal correto (com menção clicável, quando
  souber qual é);
- **prioridade de idioma corrigida**: a resolução de idioma por cargo (respostas pessoais e
  classificação de origem de clube) agora segue uma prioridade estrita e simples — inglês, depois
  português, depois espanhol, não importa quantos cargos a pessoa tenha ao mesmo tempo;
- canal `help-chat` (EN) / `ajuda-chat` (ES - BR) em cada categoria de idioma, logo **acima** do
  fórum de ajuda: como só o bot publica posts no fórum, este é o canal onde os membros conversam
  livremente e se ajudam entre si, com uma mensagem de apresentação publicada pelo bot na criação;
- fórum de partida por idioma (`start-a-match` em EN, `organizar-partida` em ES - BR), reservado
  para quando um post `/partida` for abrir uma fila (RF-PAR-001) — antes um único fórum global,
  agora um por idioma, igual ao de contratação; o motor de filas, times, confirmação e votação em
  si (RF-PAR) fica para uma próxima entrega;
- canais `world-score` e `club-ranking` agora são **só-de-botões**: ninguém além do bot e do
  `ADMIN` escreve texto ali, toda a interação é pelos botões do painel fixo;
- o placar do **RANKING CLUBES** (`club-ranking`) passa a ser um card gráfico gerado, no mesmo
  formato visual do Score Mundial de jogadores, em vez de campos de texto no embed.

Confirmado explicitamente com quem pediu: os Pontos de Clube (`Club.clubPoints`) e os bônus de MMR
de clube continuam reservados **exclusivamente** para resultados de campeonato (RF-CAM) — o futuro
módulo de partidas (RF-PAR, Mix e Normal) nunca vai tocar nesse campo, mesmo depois de construído.

## O que funciona na versão 1.9.0

Esta versão reorganiza a **estrutura inicial do servidor** criada no provisionamento automático,
para o servidor já nascer completo e documentado:

- as comunidades de idioma agora são **duas categorias**: `EN` (inglês) e `ES - BR` (português e
  espanhol mesclados numa só, visível a quem tem o cargo `PORTUGUÊS` **ou** `ESPANHOL`);
- cada categoria de idioma ganha um **fórum de ajuda** (`help` / `ajuda-ayuda`) onde o bot publica
  sozinho, na primeira execução, um post explicativo por tópico do projeto — Scores, Ranking de
  clubes/Liga, Campeonato, Clube, Partida Mix, Partida Normal e Contratação (em inglês no fórum EN;
  em português e espanhol no fórum ES - BR). Campeonato, Partida Mix e Partida Normal ainda não
  foram construídos: os posts explicam o que está por vir;
- cada categoria de idioma ganha também um **fórum de contratação** próprio (`join-a-club` /
  `entrar-no-clube`) — o módulo RF-CON passa a vigiar os dois ao mesmo tempo — e um canal
  **procurar time** (`find-a-team` / `procurar-time`) livre para juntar gente para jogar;
- o provisionamento agora também cria os recursos **reservados** para as próximas etapas (ainda sem
  efeito): os cargos `ORGANIZADOR` e `CAMP`, o fórum `ORGANIZAR PARTIDA` (RF-PAR), a categoria
  `PARTIDAS EM ANDAMENTO`, e os canais `championship` e `founders` (RF-CAM) — o servidor já nasce
  com toda a estrutura do projeto;
- o provisionamento automático continua rodando **uma única vez** e sem duplicar nada, inclusive os
  posts de ajuda (retomados de onde pararam se o bot cair no meio).

As versões 1.8.0–1.9.0 trazem a **Liga de Clubes** (RF-CLB) e a **Contratação/Transferência** de
jogadores (RF-CON) sobre o que já existia na Etapa 2:

- painel público **RANKING CLUBES** no canal `club-ranking`, paginado por liga (A a D) e por lista
  de espera da Liga D, sempre trilíngue, recriado automaticamente se a mensagem fixa for apagada;
- manutenção automática da liga (1.13.0), por um agendador que roda de hora em hora, idempotente
  por tempo: **reorganização semanal** (promoção e rebaixamento entre ligas adjacentes, com
  preenchimento quando uma liga superior tem menos de 5 clubes ativos, troca com a bacia "SEM
  LIGA", e desempate por títulos, vitórias, saldo de gols, gols marcados e sorteio auditável — sem
  zerar pontos) e **reset de pontos a cada 2 meses** (zera pontos e estatísticas, mantendo cada
  clube na liga atual);
- limite de 60 vagas de clube de origem inglesa e 40 de origem português+espanhol, verificado na
  aprovação de cada clube;
- candidatura de contratação ou transferência iniciada por um post no fórum de contratação do
  idioma (`join-a-club` em EN, `entrar-no-clube` em ES - BR) com o título `/entrar-clube`,
  `/join-club` ou `/unirse-club`;
- painel privado de decisão da Diretoria dentro de uma thread **privada** no canal `club-signings`
  (CONTRATAÇÃO), visível somente a quem possuir **ao mesmo tempo** o cargo global `DIRETORIA` e o
  cargo do clube escolhido; 2 votos iguais encerram a decisão (unanimidade dos 2 diretores sob
  Liderança Irregular);
- assinatura ou cancelamento do contrato em até 24 horas após a aprovação, com limite de 15
  membros por clube aplicado de forma atômica (a primeira assinatura concluída vence a vaga);
- transferência nunca deixa um jogador vinculado a dois clubes ao mesmo tempo; se o candidato for
  fundador ou diretor do clube de origem, a assinatura fica bloqueada até a sucessão
  (`/clube indicar-sucessor`) ou substituição (`/clube substituir-diretor`) ser concluída lá;
- limpeza automática a cada 1 minuto dos canais `world-score` e `club-ranking`, mantendo somente a
  respectiva mensagem fixa e evitando acúmulo de mensagens do bot;
- os comandos `/clube` (e subcomandos) e `/jogador` agora aparecem traduzidos como sugestão de
  digitação no próprio cliente do Discord, em inglês, português ou espanhol, conforme o idioma
  configurado no cliente de quem está digitando — independentemente dos cargos de idioma da
  pessoa no servidor.

Como já era desde a 1.7.0, toda resposta do módulo de clubes (formulários, botões, DMs, mensagens
de erro, painéis do canal do clube) é sempre trilíngue — inglês, português e espanhol, nessa
ordem — com a bandeira do país correspondente (🇺🇸 EUA, 🇧🇷 Brasil, 🇪🇸 Espanha) no início e no fim
de cada trecho traduzido; o mesmo vale para o novo painel de Liga de Clubes e para a contratação. A
única exceção continua sendo o painel administrativo de aprovação/reprovação de clubes e o modal
de reprovação, sempre em inglês, independentemente de quem estiver com o cargo `ADMIN` — por ser
uma tela de uso interno da administração, não de jogadores. O módulo de perfil de jogador (Etapa
1: perfil, Score Mundial pessoal, busca por `/jogador pesquisar`) continua respondendo em um único
idioma escolhido pelos cargos da pessoa, com prioridade estrita e fixa — inglês, depois português,
depois espanhol, não importa quantos cargos a pessoa tenha ao mesmo tempo; sem nenhum cargo, o
padrão é inglês (veja "O que funciona na versão 1.10.0" acima); o painel público do Score Mundial
permanece trilíngue, como já era.

- servidor Fastify, API e painel React;
- PostgreSQL como fonte oficial dos dados;
- criação de perfil no Discord com 500 MMR;
- posições Goleiro, Defensor, Meio-campista e Atacante;
- sincronização de um único cargo de posição;
- ranques Amador, Base, Profissional e Jogador de Alto Rendimento;
- Score Mundial público em card gráfico, com 10 jogadores por página e cinco controles de navegação;
- placar pessoal em card gráfico, progresso de ranque e busca pelo comando `/jogador pesquisar`;
- respostas pessoais em um único idioma (inglês, português ou espanhol) conforme os cargos da
  pessoa; painel público sempre trilíngue (inglês, português e espanhol);
- mensagem pública recuperada se for apagada e republicada para permanecer no final do canal;
- confirmação imediata de comandos, botões e seletores antes de consultas demoradas;
- isolamento de interações com proteção contra cliques simultâneos e componentes de versões antigas;
- bloqueio seguro de uma segunda execução antes que ela tente conectar o mesmo bot ao Discord;
- limite de tempo nas conexões e consultas ao PostgreSQL para evitar espera indefinida;
- respostas privadas do Score Mundial removidas automaticamente após um minuto;
- ocultação do placar após 30 dias sem partida concluída;
- anonimização irreversível do perfil quando o membro sai do servidor;
- livro de lançamentos de MMR, auditoria e proteção contra ações repetidas;
- criação de clube iniciada por `/criar-clube`, `/create-club` ou `/crear-club` no título do fórum;
- formulário visual de nome, cor, quatro jogadores e dois diretores;
- consentimento individual em 15 minutos, por DM ou pelo post quando a DM falhar;
- todas as respostas do módulo de clubes (formulários, botões, DMs, erros, avisos no canal do
  clube) sempre trilíngues — inglês, português e espanhol — com a bandeira do país correspondente
  no início e no fim de cada trecho;
- aprovação ou reprovação por `ADMIN`, com comentário obrigatório na reprovação; o painel
  administrativo e o modal de reprovação são sempre em inglês, independentemente do idioma de
  quem está com o cargo `ADMIN` (única exceção ao formato trilíngue, por ser tela interna da
  administração);
- criação automática do cargo colorido e dos canais de texto e voz privados do clube, dentro de
  uma das 8 categorias compartilhadas de clube (não uma categoria exclusiva por clube);
- atribuição dos cargos de clube, `FUNDADOR` e `DIRETORIA` aos cinco membros iniciais;
- recuperação automática de prazos, convites, análise e provisionamento após reiniciar o bot;
- dissolução manual do clube pelo fundador com `/clube dissolver`, exclusão dos recursos do
  Discord e identificador anônimo preservado para o histórico;
- saída voluntária de jogador comum com `/clube sair`, preservando posição, MMR e histórico;
- remoção de jogador comum por votação da Diretoria (`/clube remover`), com prazo de 12 horas e
  expiração automática sem decisão;
- substituição de diretor e preenchimento de vaga aberta com `/clube substituir-diretor`;
- sucessão do fundador por indicação conjunta dos dois diretores remanescentes com
  `/clube indicar-sucessor`;
- transferência voluntária e imediata da fundação para outro integrante do clube com
  `/clube transferir-fundacao`, sem precisar sair do servidor ou dissolver o clube;
- sincronização real dos cargos `FUNDADOR`/`DIRETORIA` no Discord em toda mudança de liderança;
- processamento automático da saída do servidor Discord, com abertura do prazo obrigatório de 5
  dias para regularizar a liderança quando necessário;
- regularização automática por falta de membros ou de liderança, com dissolução automática do
  clube caso o prazo de 5 dias vença sem correção;
- provisionamento automático do servidor Discord na primeira conexão: cargos, canais, o fórum
  global de criação de clubes, duas categorias por idioma (`EN` e `ES - BR`, cada uma com chat de
  texto e voz, canal de ajuda livre, fórum de ajuda com posts explicativos, fórum de contratação,
  fórum de partida e canal procurar time) e as 8 categorias compartilhadas de clube (`CLUBS 1` a
  `CLUBS 8`), com um `.env.discord-generated` gerado com os IDs reais — executa uma única vez, sem
  duplicar;
- painel público **RANKING CLUBES** (`club-ranking`), em card gráfico no mesmo formato visual do
  Score Mundial, paginado por liga (até 8 clubes cada) e pela bacia **SEM LIGA**, com a manutenção
  automática da liga (reorganização semanal + reset de pontos bimestral, veja acima);
- limite de 60 clubes de origem inglesa e 40 de origem português+espanhol;
- candidatura de contratação/transferência pelos fóruns de contratação por idioma (`join-a-club` /
  `entrar-no-clube`; `/entrar-clube`, `/join-club` ou `/unirse-club`), com painel de decisão da
  Diretoria em thread privada no canal
  `club-signings` (CONTRATAÇÃO), acesso restrito a quem tiver o cargo `DIRETORIA` **e** o cargo do
  clube ao mesmo tempo, assinatura em até 24 horas e limite de 15 membros por clube;
- canais `world-score` e `club-ranking` só-de-botões: ninguém além do bot e do `ADMIN` escreve
  texto ali, toda a interação é pelos botões do painel fixo (substitui a limpeza automática de
  mensagens usada até a 1.9.0);
- comandos `/clube` e `/jogador` (com subcomandos e opções) sugeridos pelo próprio Discord em
  inglês, português ou espanhol, conforme o idioma do cliente de quem está digitando;
- testes, análise de código, build e verificação de execução automatizados.

As vitórias, derrotas e alterações de MMR, assim como os títulos, vitórias de campeonato e gols
usados no desempate da liga, serão alimentados pelo módulo de partidas e de campeonato (ainda não
construídos) — até lá, os Pontos de Clube permanecem em zero para todos os clubes, o que é
esperado nesta entrega.

## Programas necessários

1. [Node.js 24.18 LTS](https://nodejs.org/)
2. [Docker Desktop](https://www.docker.com/products/docker-desktop/)
3. [VS Code](https://code.visualstudio.com/)
4. GitHub Desktop, opcional, para trabalhar visualmente com o Git

Depois de instalar o Node.js, habilite o pnpm:

```bash
corepack enable
corepack prepare pnpm@11.15.1 --activate
```

No Windows, execute `corepack enable pnpm` uma vez em um PowerShell aberto como administrador. Se
o PowerShell bloquear `pnpm.ps1`, use `pnpm.cmd` em todos os comandos; não é necessário reduzir a
política de segurança do sistema.

## Instalação ou atualização

Na pasta desta versão do projeto:

```bash
pnpm setup
pnpm dev
```

No seu PowerShell, use:

```powershell
pnpm.cmd setup
pnpm.cmd dev
```

O `setup` preserva um `.env` existente, instala as dependências, inicia o PostgreSQL e aplica todas
as migrações pendentes. O `dev` inicia:

- painel: <http://localhost:5173>
- API: <http://localhost:3000/api/health>

Para encerrar, pressione `Ctrl+C`. O PostgreSQL pode permanecer ligado para a próxima execução.

## Ativar as Etapas 1 e 2 no Discord

O projeto mantém o Discord desligado por segurança até que canal, cargos e token sejam informados.
Siga [docs/CONFIGURAR_DISCORD.md](docs/CONFIGURAR_DISCORD.md). O painel web pode ser usado antes
disso, desde que o PostgreSQL esteja iniciado.

Nunca publique o arquivo `.env`, nunca coloque o token diretamente no código e nunca envie o token
em mensagens ou conversas.

## Comandos principais

| Comando | Finalidade |
|---|---|
| `pnpm setup` | Prepara ou atualiza todo o ambiente local |
| `pnpm dev` | Inicia servidor e painel |
| `pnpm check` | Executa todas as verificações antes de uma entrega |
| `pnpm security:audit` | Verifica vulnerabilidades graves conhecidas |
| `pnpm preview:discord` | Gera prévias dos cards em `tmp/discord-ui/` sem conectar ao Discord |
| `pnpm db:studio` | Abre o editor visual do banco |
| `pnpm backup` | Cria um backup em `backups/` |
| `pnpm restore caminho.dump` | Restaura um backup após confirmação explícita |
| `pnpm deploy` | Constrói e inicia os contêineres de produção |
| `pnpm logs` | Acompanha os registros dos contêineres |

## Estrutura resumida

```text
apps/server        Bot Discord, API e tarefas
apps/web           Painel React
packages/core      Regras de negócio
packages/database  Prisma e PostgreSQL
packages/config    Configuração validada
packages/contracts Contratos de dados
packages/i18n      Inglês, português e espanhol
infra              Docker e HTTPS
scripts            Comandos guiados
docs               Requisitos, arquitetura e manuais
```

## Documentos oficiais

- [Especificação funcional v1.0](docs/SOPO_ESPECIFICACAO_REQUISITOS_v1.0.md)
- [Arquitetura técnica v1.0](docs/SOPO_ARQUITETURA_TECNICA_v1.0.md)
- [Situação da Etapa 1](docs/ETAPA_1.md)
- [Situação da Etapa 2](docs/ETAPA_2.md)
- [Configuração do Discord](docs/CONFIGURAR_DISCORD.md)
- [Glossário](docs/GLOSSARIO.md)

Antes de publicar qualquer mudança, execute `pnpm check`. Uma alteração não deve ser publicada
enquanto esse comando apresentar erro.
