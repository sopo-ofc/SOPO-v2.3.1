# Configurar as Etapas 1 e 2 no Discord

Faça primeiro em um servidor de teste. O painel e os testes locais funcionam com o Discord
desligado.

## 1. Criar o aplicativo

1. Acesse o [Discord Developer Portal](https://discord.com/developers/applications).
2. Escolha **New Application** e use o nome `SOPO`.
3. Abra **Bot** e crie o bot quando solicitado.
4. Em **Privileged Gateway Intents**, ative **Server Members Intent**.

Essa intenção permite acompanhar cargos, saídas e retornos. O SOPO não solicita conteúdo de
mensagens.

## 2. Canal e cargos — criados automaticamente

A partir da versão 1.6.0 você não precisa mais criar nada disso à mão. Na primeira vez que o SOPO
conectar ao servidor de teste com `DISCORD_ENABLED=true` (mesmo com `DISCORD_CLUBS_ENABLED` e
`DISCORD_PLAYER_RANKING_ENABLED` ainda em `false` — veja a etapa 5), ele mesmo cria:

- o canal de texto do Score Mundial (`world-score`), **só-de-botões**: ninguém além do bot e do
  `ADMIN` escreve texto ali, tudo é feito pelos botões do painel;
- os cargos `Goleiro`, `Defensor`, `Meio-campista` e `Atacante`;
- os cargos de idioma `INGLÊS`, `PORTUGUÊS` e `ESPANHOL`;
- o canal de texto `club-creation` (criado a partir da versão 1.15.19), onde o jogador usa o
  comando `/criar-clube`. O bot fixa nele uma mensagem de ajuda trilíngue e, a cada `/criar-clube`,
  abre um **tópico privado** onde conduz a criação e insere os `ADMIN` para a aprovação — o antigo
  canal `club-approval` deixa de ser usado para isso;
- o canal do tipo **Fórum** `CLUB CREATION`, mantido apenas como reserva de entrada (o fluxo oficial
  passou a ser o comando `/criar-clube`);
- os cargos globais `ADMIN`, `FUNDADOR` e `DIRETORIA`;
- o canal `club-ranking`, **também só-de-botões**, com o painel público da Liga de Clubes
  (RF-CLB-005) — uma imagem gerada no mesmo formato visual do Score Mundial;
- o canal `club-signings` — este é o canal **CONTRATAÇÃO**: nele o jogador usa `/entrar-clube` (a
  partir da versão 1.15.19; o bot fixa ali a ajuda) e o bot cria, para cada candidatura, um tópico
  **privado** com o fluxo do candidato e outro com o painel de decisão da Diretoria (RF-CON-003);
- o canal de texto `matches` (criado a partir da versão 1.15.20), onde o jogador usa `/partida` para
  abrir uma fila. O bot fixa ali a ajuda e, a cada `/partida`, abre um **tópico público** com a fila
  (todos entram por lá). Os fóruns `start-a-match` / `organizar-partida` seguem como reserva;
- **duas categorias por idioma** — `EN` (inglês) e `ES - BR` (português e espanhol mesclados numa
  só categoria, visível a quem tem o cargo `PORTUGUÊS` **ou** `ESPANHOL`). Cada categoria de
  idioma traz a estrutura básica de convívio e mais cinco recursos:
  - um canal de texto (`text-chat`) e um de voz (`voice-chat`);
  - um canal `help-chat` (EN) / `ajuda-chat` (ES - BR), logo **acima** do fórum de ajuda, onde
    qualquer membro pode conversar livremente, pedir ajuda e responder a outros a qualquer
    momento — já que ninguém além do bot abre posts novos no fórum de ajuda ao lado. Na primeira
    vez que o canal é criado, o bot publica uma mensagem de apresentação explicando o propósito
    do canal e apontando para os posts de referência do fórum de ajuda;
  - um **Fórum de ajuda** (`help` em EN, `ajuda-ayuda` em ES - BR) onde o bot publica sozinho, na
    primeira execução, um post explicativo para cada tópico do projeto, **com as regras e
    requisitos de cada função e o canal onde ela é feita** — **Scores**, **Ranking de
    clubes/Liga**, **Campeonato**, **Clube**, **Fundador de clube** (o que o fundador pode e não
    pode fazer), **Partida Mix**, **Partida Normal** e **Contratação** (no fórum EN em inglês; no
    fórum ES - BR em português e espanhol). Os membros não abrem posts novos ali, mas podem
    comentar dentro de cada tópico;
  - um **Fórum de contratação** (`join-a-club` em EN, `entrar-no-clube` em ES - BR), onde começa
    uma candidatura de contratação ou transferência (RF-CON). O bot vigia os dois fóruns ao mesmo
    tempo;
  - um **Fórum de partida** (`start-a-match` em EN, `organizar-partida` em ES - BR), reservado
    para quando um post `/partida` for abrir uma fila (RF-PAR-001) — antes um único fórum global
    "ORGANIZAR PARTIDA", agora um por idioma, igual ao de contratação;
  - um canal `find-a-team` (EN) / `procurar-time` (ES - BR), livre, para juntar gente para jogar;
- oito categorias `CLUBS 1` a `CLUBS 8`, compartilhadas entre muitos clubes: é dentro delas que o
  canal de texto (`Chat-<Clube>`) e de voz (`Voz-<Clube>`) de cada clube aprovado são criados, um
  por clube, cada canal com o próprio cargo colorido do clube — nunca uma categoria por clube.
  Isso existe para não esbarrar nos limites do Discord de 50 categorias por servidor e 50 canais
  por categoria, mesmo com muitos clubes ativos ao mesmo tempo.

Além desses, o provisionamento já cria os recursos **reservados** para as próximas etapas (partidas
e campeonato), ainda sem efeito nesta versão, para o servidor nascer completo:

- os cargos globais `ORGANIZADOR` (administra os campeonatos) e `CAMP` (marca o público das
  mensagens de campeonato);
- um fórum de partida por categoria de idioma (`start-a-match` em EN, `organizar-partida` em
  ES - BR — veja a lista de recursos por idioma acima), onde um post `/partida` vai abrir uma fila
  (RF-PAR-001);
- a categoria `PARTIDAS EM ANDAMENTO`, onde os dois canais de **voz** temporários de cada partida
  serão criados (RF-PAR-006) — nasce vazia;
- o canal `championship`, para as mensagens de campeonato (RF-CAM-004);
- o canal `founders` (FUNDADORES), restrito a `FUNDADOR`, `ORGANIZADOR` e `ADMIN`, onde
  organizadores e fundadores negociam confrontos e horários (RF-CAM-009).

Nenhum desses recursos reservados precisa de configuração agora; eles só passam a ter efeito quando
os módulos de partidas e campeonato forem construídos.

Essa rotina roda **uma única vez**: depois de concluída com sucesso, o SOPO nunca mais cria esses
recursos, mesmo reiniciando várias vezes — evitando duplicar cargos e canais. Se o servidor já
tinha algum desses cargos ou canais com o mesmo nome (por exemplo, de uma configuração manual
anterior), o SOPO reconhece e reaproveita em vez de duplicar; se algum já estava configurado no
`.env` atual (mesmo com nome diferente), o SOPO usa exatamente esse identificador.

Depois que os cargos existirem (ao final da etapa 5, primeira execução), abra Configurações do
servidor > Cargos e coloque o cargo do bot **acima dos quatro cargos de posição, de `FUNDADOR` e
de `DIRETORIA`**. O Discord não permite que um bot gerencie cargos posicionados acima dele. Os
cargos coloridos de cada clube serão criados automaticamente abaixo do cargo do bot.

## 3. Convidar o bot

Em **OAuth2 > URL Generator**, marque os escopos:

- `bot`;
- `applications.commands`.

Conceda somente estas permissões:

- View Channels;
- Send Messages;
- Embed Links;
- Attach Files;
- Read Message History;
- Manage Messages;
- Manage Roles;
- Manage Channels;
- Manage Threads;
- Send Messages in Threads;
- Create Private Threads.

O SOPO não precisa da permissão geral **Administrator**. `Manage Messages` (**Gerenciar Mensagens**)
é o que permite ao bot **manter limpos os canais `world-score` e `club-ranking`**, apagando tudo
menos o painel fixo a cada 60 s (o "zelador de canais"). Sem essa permissão o bot consegue postar o
painel, mas **não consegue apagar** as demais mensagens: cada tentativa falha com "Missing
Permissions" e o canal vai acumulando mensagens. `Manage Channels` permite criar e remover os dois
canais privados de cada clube dentro das categorias compartilhadas `CLUBS 1`–`CLUBS 8`.
`Manage Threads` permite encerrar os posts de criação nos prazos aprovados. `Create Private
Threads` é usada apenas no canal `club-signings` (CONTRATAÇÃO), para criar a thread privada do
painel de decisão de cada candidatura (RF-CON-003).

> **Já convidou o bot sem `Manage Messages`?** Não precisa reconvidar. Vá em **Configurações do
> Servidor → Cargos → [cargo do bot] → Permissões**, ative **Gerenciar Mensagens** e salve. A
> limpeza dos canais passa a funcionar em segundos, sem reiniciar nem reprovisionar o bot. Uma
> permissão concedida no cargo do bot vale em todos os canais (a menos que algum canal a negue
> explicitamente, o que não é o caso do `world-score` nem do `club-ranking`).

No fórum `CLUB CREATION` e nos fóruns de contratação (`join-a-club` e `entrar-no-clube`), confirme
especificamente que o cargo do bot possui **View Channel** e **Send Messages in Threads**. Nos
fóruns de ajuda (`help` e `ajuda-ayuda`), o bot precisa de **View Channel**, **Send Messages** (é
ele quem publica os posts explicativos) e **Send Messages in Threads**. No canal administrativo,
confirme **View Channel**, **Send Messages**, **Embed Links** e **Read Message History**. No canal
`club-signings` (CONTRATAÇÃO), confirme **View Channel**, **Create Private Threads**, **Send
Messages in Threads** e **Manage Threads**.

## 4. Copiar as identificações mínimas

Ative **Configurações do usuário > Avançado > Modo desenvolvedor** no Discord. Clique com o botão
direito nos elementos e use **Copiar ID** para obter apenas:

- ID do aplicativo;
- ID do servidor.

Os demais identificadores (canais, cargos, categorias) você não precisa copiar à mão — o SOPO
gera todos eles sozinho na etapa 5 e escreve os IDs reais em um arquivo pronto para colar.

## 5. Preencher o `.env` em duas etapas

**Primeira etapa — só o mínimo, para o SOPO criar o resto:**

Abra o arquivo `.env` da raiz no VS Code e preencha apenas:

```dotenv
DISCORD_ENABLED=true
DISCORD_TOKEN=cole_o_token_somente_aqui
DISCORD_CLIENT_ID=id_do_aplicativo
DISCORD_GUILD_ID=id_do_servidor

DISCORD_PLAYER_RANKING_ENABLED=false
DISCORD_CLUBS_ENABLED=false
```

Não acrescente aspas e não coloque espaços em torno de `=`. O `.gitignore` impede o envio do
`.env`, mas confirme isso antes de qualquer publicação.

Inicie o SOPO uma vez (veja a etapa 6). Ao conectar, ele cria automaticamente todos os cargos,
canais e categorias descritos na etapa 2 e grava um arquivo novo, `.env.discord-generated`, na
raiz do projeto, já preenchido com os IDs reais criados no seu servidor. Confirme no terminal a
mensagem "Provisionamento automático do Discord concluído" antes de continuar. Encerre o SOPO com
`Ctrl+C`.

**Segunda etapa — aplicar os IDs gerados:**

Abra `.env.discord-generated` e `.env` lado a lado. Para cada linha de `.env.discord-generated`,
**apague a linha equivalente que já existia no `.env`** (mesmo nome de variável, mesmo que esteja
em branco) e cole a nova no lugar dela — não apenas acrescente as linhas novas no fim do arquivo.
Se uma variável aparecer duas vezes no `.env` (uma em branco e outra preenchida), o SOPO usa a
**última ocorrência** — se a de baixo estiver em branco, ele vai se comportar como se o valor
nunca tivesse sido preenchido, mesmo com o valor certo escrito mais acima. Depois de colar, dê uma
conferida rápida: nenhuma variável `DISCORD_...` deve aparecer mais de uma vez no arquivo.

Depois, troque as duas linhas abaixo para `true`:

```dotenv
DISCORD_PLAYER_RANKING_ENABLED=true
DISCORD_CLUBS_ENABLED=true
```

Confirme na etapa 2 que o cargo do bot está acima dos cargos de posição, `FUNDADOR` e `DIRETORIA`
antes de iniciar novamente. Depois de aplicado, você pode apagar `.env.discord-generated`; ele não
é lido pelo SOPO — serve só para essa colagem manual.

## 6. Aplicar a atualização e testar

No PowerShell, dentro da pasta do projeto:

```powershell
pnpm.cmd setup
pnpm.cmd dev
```

Repita esses dois comandos para a primeira execução (etapa 5, gera os IDs) e novamente depois de
aplicar `.env.discord-generated` ao `.env`. Na segunda execução em diante, o bot registra
`/jogador pesquisar` no servidor e cria a mensagem fixa no canal configurado. O Score Mundial e o
perfil são imagens PNG geradas localmente pelo próprio SOPO; não dependem de site externo.

### Teste da Etapa 1 — jogadores

Teste nesta ordem:

1. clique em **Criar perfil / Crear perfil**;
2. escolha uma posição;
3. confirme o cargo recebido e o card atualizado no Score Mundial;
4. use **My score / Meu placar / Mi puntuación** e confira o card de perfil e a barra de progresso;
5. use `/jogador pesquisar` mencionando o perfil criado;
6. teste a troca de idioma com os cargos `INGLÊS`, `PORTUGUÊS` e `ESPANHOL` (veja a hierarquia
   completa em "Teste da troca para um idioma por pessoa" mais abaixo);
7. teste os botões de primeira página, anterior, atualizar, próxima e última página;
8. apague a mensagem fixa e confirme que o bot cria outra.

Desde esta versão, cada resposta pessoal (perfil, respostas de botão, DMs) aparece em **um único
idioma**, escolhido pelos cargos da pessoa — veja a hierarquia completa mais abaixo. O painel
público do Score Mundial continua reunindo os três idiomas na mesma mensagem, na ordem inglês,
português e espanhol.

As respostas que mostram **“Só você pode ver esta mensagem”** no canal do Score Mundial são
apagadas automaticamente pelo SOPO após 1 minuto.

Quando outra mensagem for enviada no canal configurado, o SOPO publicará o painel atualizado no
final do canal e removerá a cópia anterior. Mensagens muito próximas são agrupadas para que apenas
uma nova cópia seja criada.

### Teste da Etapa 2 — criação de clube

A partir da versão 1.15.19, a criação de clube é feita por **comando de barra** num canal de texto —
não mais por um post de fórum. Ao iniciar, o SOPO cria o canal `club-creation` (se ainda não existir)
e fixa nele uma mensagem trilíngue explicando o comando. Para os administradores enxergarem o tópico
privado da análise, o cargo `ADMIN` precisa ter **Manage Threads** (ou ser administrador do servidor).

Use cinco contas de teste com perfis de jogador já criados. Uma sexta conta com o cargo `ADMIN`
facilita a validação, mas uma das cinco também pode ser administradora.

1. no canal `club-creation`, confira a mensagem de ajuda fixada e use o comando `/criar-clube`
   (também aceitos `/create-club` e `/crear-club`); confirme que o bot abre um **tópico privado** e
   responde, só para você, com o link do tópico;
2. dentro do tópico, clique em **Start • Começar • Comenzar**, informe nome e cor e selecione quatro
   jogadores;
3. selecione dois desses quatro como diretores;
4. confirme que cada convidado recebeu **Aceitar/Recusar** por DM;
5. bloqueie a DM de uma conta e repita depois para conferir a alternativa dentro do tópico;
6. aceite com os quatro e confirme que os membros com o cargo `ADMIN` foram **inseridos no próprio
   tópico** e que o painel de **Approve/Reject** apareceu ali dentro — não mais num canal
   administrativo à parte;
7. reprove uma tentativa e confirme que o comentário é obrigatório e aparece para o fundador;
8. em uma nova tentativa, um `ADMIN` clica em **Approve** dentro do tópico;
9. confirme o cargo colorido e os canais `Chat-<Clube>` e `Voz-<Clube>`, criados dentro de uma
   das categorias compartilhadas `CLUBS 1`–`CLUBS 8` (não uma categoria exclusiva para este
   clube);
10. confirme os cinco cargos de clube, `FUNDADOR` no autor e `DIRETORIA` no fundador e nos dois
    diretores escolhidos;
11. confirme que uma conta sem clube nenhum não consegue visualizar `Chat-<Clube>` nem
    `Voz-<Clube>`; repita com uma conta de **outro** clube e confirme que ela pode ver a
    categoria compartilhada (por causa do próprio clube dela), mas continua sem acesso aos canais
    deste clube;
12. durante um teste separado, encerre o SOPO logo após a aprovação, inicie novamente e confirme
    que o provisionamento continua sem duplicar o que já foi criado.

Também teste, fora do canal `club-creation`, o comando `/criar-clube` e confirme que o SOPO apenas
aponta o canal certo, de forma privada. Teste ainda um nome repetido, um convidado que já pertence a
clube e uma recusa. Um rascunho sem avanço expira em cinco minutos; os consentimentos expiram em 15
minutos. O fórum `CLUB CREATION` continua funcionando como reserva de entrada — se preferir, pode
apagá-lo do servidor, pois o fluxo oficial passou a ser o comando.

Se o bot já tinha sido convidado antes da versão 1.2.0, habilite **Attach Files / Anexar arquivos**.
Se ele já estava no servidor antes da versão 1.3.0, habilite também **Manage Channels**, **Manage
Threads** e **Send Messages in Threads** antes de ativar `DISCORD_CLUBS_ENABLED`.

### Teste da Etapa 2 — dissolução de clube

Com um clube já ativo (veja o roteiro anterior):

1. no canal `Chat-<Clube>`, use `/clube dissolver` com uma conta que **não** é o fundador e
   confirme a mensagem informando que somente o fundador pode dissolver;
2. use `/clube dissolver` como fundador e confirme o aviso com os botões **Dissolver clube** e
   **Cancelar**;
3. clique em **Cancelar** e confirme que o clube continua ativo, com cargo e canais intactos;
4. use `/clube dissolver` novamente e desta vez clique em **Dissolver clube**;
5. confirme a mensagem de confirmação enviada no próprio canal do clube antes da exclusão;
6. confirme que o cargo colorido, `Chat-<Clube>` e `Voz-<Clube>` foram excluídos, mas que a
   categoria compartilhada (`CLUBS 1`–`CLUBS 8`) continua existindo com os canais de outros
   clubes intactos;
7. confirme que `FUNDADOR` e `DIRETORIA` foram removidos de todos os antigos integrantes;
8. confirme a DM de confirmação recebida pelo fundador;
9. confirme que o antigo fundador consegue iniciar um novo clube imediatamente, sem período de
   espera;
10. durante um teste separado, encerre o SOPO logo depois de clicar em **Dissolver clube** (antes
    da exclusão terminar), inicie novamente e confirme que a limpeza dos recursos restantes do
    Discord continua sozinha, sem duplicar exclusões nem travar.

### Teste da Etapa 2 — saída, remoção e sucessão de liderança

Com um clube já ativo (veja "Teste da Etapa 2 — criação de clube"), cinco pessoas — fundador, dois
diretores e dois jogadores comuns.

Se você não tiver cinco pessoas disponíveis, use contas extras (alts) do Discord: cada conta extra
é gratuita e pode ficar logada em uma janela anônima/privada diferente do navegador (ou em um perfil
separado do Discord no celular), enquanto a conta principal fica na janela normal. Assim, uma única
pessoa consegue controlar as contas dos "jogadores comuns" e confirmar cada botão e DM sem precisar
convidar mais gente — o SOPO não diferencia uma conta alternativa de uma conta principal.

**Saída voluntária (RF-DIS-005)**

1. com um diretor (não-fundador), use `/clube sair` e confirme a mensagem informando que um diretor
   precisa ser substituído antes de poder sair;
2. com o fundador, use `/clube sair` e confirme a mensagem informando que o fundador não pode sair
   pelo botão (precisa dissolver o clube ou completar a sucessão);
3. com um jogador comum, use `/clube sair`, confirme o aviso com **Sair do clube** / **Cancelar**;
4. clique em **Cancelar** e confirme que o vínculo continua ativo;
5. use `/clube sair` novamente e clique em **Sair do clube**;
6. confirme o aviso publicado no canal do clube e que o MMR e o histórico do jogador continuam
   intactos em `/jogador pesquisar`;
7. repita a saída com outro jogador comum até restar menos de cinco membros ativos e confirme que
   a regularização de 5 dias por falta de membros é mencionada (consulte a coluna
   `memberRegularizationDueAt` do clube no banco, ou aguarde o prazo em um ambiente de teste com
   relógio adiantado, para confirmar a dissolução automática).

**Remoção por votação da Diretoria (RF-DIS-006)**

1. com um jogador comum ainda no clube, um diretor usa `/clube remover <jogador> <motivo>`;
2. confirme o painel **Remover / Manter** publicado no canal do clube com o motivo informado;
3. com os outros dois diretores, vote uma vez cada; confirme que um terceiro clique do mesmo
   diretor é recusado como "já votou";
4. teste os dois desfechos em tentativas separadas: duas decisões **Remover** encerram a votação e
   removem o jogador (preservando MMR e histórico); duas decisões **Manter** encerram a votação sem
   remover ninguém;
5. em uma terceira tentativa, não vote e confirme — depois de 12 horas, ou adiantando o relógio em
   ambiente de teste — que a votação expira sozinha e é cancelada pelo ciclo de recuperação (a cada
   30 segundos).

**Substituição de diretor (RF-DIS-007)**

1. como fundador, use `/clube substituir-diretor <substituto> <diretor>` indicando um diretor ativo
   e um membro comum como substituto;
2. confirme que o substituto recebeu o convite **Aceitar/Recusar** por DM (ou no canal do clube, se
   a DM estiver bloqueada);
3. clique em **Recusar** e confirme que o diretor atual continua na função;
4. proponha novamente e clique em **Aceitar**; confirme no canal do clube que o substituto passou a
   integrar a Diretoria e o diretor anterior deixou de integrar.

**Saída do servidor e sucessão do fundador (RF-DIS-008)**

1. com uma conta de jogador comum, saia do próprio servidor de teste (não apenas do clube);
2. confirme que o SOPO encerra o vínculo automaticamente e publica o aviso no canal do clube;
3. repita saindo do servidor com um diretor (não-fundador) e confirme o aviso informando que o
   fundador tem 5 dias para indicar um substituto;
4. como fundador, use `/clube substituir-diretor <substituto>` **sem** informar o diretor atual, e
   confirme que o SOPO preenche a vaga aberta (em vez de pedir um diretor ativo para trocar);
5. por fim, saia do servidor com a conta do fundador; confirme que o SOPO abre a sucessão
   obrigatória e que os dois diretores remanescentes recebem a orientação de usar
   `/clube indicar-sucessor`;
6. com um diretor remanescente, use `/clube indicar-sucessor <nome>`; confirme a mensagem de
   "aguardando o outro diretor";
7. com o outro diretor, indique um nome diferente e confirme que a indicação não avança sozinha;
8. repita indicando o **mesmo** nome dos dois diretores e confirme que o convite **Aceitar/Recusar**
   é enviado ao indicado somente quando os dois concordam;
9. aceite o convite e confirme no canal do clube que o indicado assumiu como fundador(a);
10. se o indicado já era um dos dois diretores remanescentes, confirme que uma terceira
    substituição de diretor é aberta automaticamente (a Diretoria precisa sempre de três pessoas);
11. durante um teste separado, derrube o SOPO entre a saída do servidor e a confirmação do aviso no
    canal, reinicie e confirme que o ciclo de recuperação processa a saída sozinho (esse é o
    mecanismo que evita a corrida entre a anonimização do perfil e o processamento da saída do
    clube — os dois acontecem no mesmo evento do Discord, mas de forma independente).

Se o membro que saiu do servidor retornar depois, confirme que ele **não** recupera o vínculo
antigo automaticamente — é necessário criar um perfil novo com `Criar perfil / Crear perfil` e
ingressar em um clube normalmente.

### Teste da Etapa 2 — transferência voluntária de fundação

Com um clube já ativo (veja "Teste da Etapa 2 — criação de clube"). Este comando é diferente de
`/clube indicar-sucessor`: não exige que o fundador tenha saído do servidor, é imediato (sem
convite para aceitar) e só pode ser usado pelo próprio fundador, no canal `Chat-<Clube>`, com um
indicado que já pertence ao mesmo clube.

1. com uma conta que **não** é o fundador, use `/clube transferir-fundacao <novo-fundador>` e
   confirme a mensagem informando que somente o fundador pode transferir a fundação;
2. como fundador, tente indicar um jogador que **não** pertence ao clube e confirme a mensagem de
   integrante inválido;
3. como fundador, tente indicar a si mesmo e confirme que a transferência é recusada;
4. como fundador, indique um jogador comum (que ainda **não** é diretor) como novo fundador;
5. confirme no Discord que o jogador indicado recebeu os cargos `FUNDADOR` e `DIRETORIA`, e que o
   antigo fundador perdeu os dois (ele continua no clube, apenas como jogador comum);
6. confirme o aviso trilíngue publicado no canal `Chat-<Clube>` e que **todos** os integrantes
   ativos do clube (não só o novo fundador) receberam uma DM avisando da mudança;
7. repita a transferência, desta vez indicando um dos diretores já existentes como novo fundador;
8. confirme que o antigo fundador **mantém** o cargo `DIRETORIA` (ele só perde `FUNDADOR`), já que
   o indicado já ocupava uma cadeira na Diretoria — a Diretoria continua com exatamente três
   pessoas nos dois casos;
9. confirme que `/clube indicar-sucessor` e `/clube substituir-diretor` (aceitos por DM) também
   passaram a mover corretamente os cargos `FUNDADOR`/`DIRETORIA` no Discord — antes desta versão,
   apenas o banco de dados era atualizado e os cargos reais do Discord ficavam presos com quem
   tinha saído.

### Teste da Etapa 2 — Liga de Clubes

A Liga de Clubes (RF-CLB) reaproveita a mesma chave `DISCORD_CLUBS_ENABLED=true` do restante da
Etapa 2 — não existe uma variável separada para ligá-la. Com pelo menos um clube já aprovado (veja
"Teste da Etapa 2 — criação de clube"):

1. confirme que o canal `club-ranking` recebeu uma mensagem fixa com o painel **RANKING CLUBES**
   — a partir da 1.10.0 é uma imagem gerada, no mesmo formato visual do Score Mundial de
   jogadores, sempre trilíngue — mostrando o clube recém-aprovado na página da Liga D com 0
   pontos;
2. use os botões de navegação (primeira, anterior, atualizar, próxima, última) e confirme que cada
   uma das quatro ligas (A, B, C, D) aparece em sua própria página, com **até 8 clubes** cada,
   seguida da página **"SEM LIGA"** (nome novo da 1.13.0; era "AGUARDANDO LIGA D") quando houver
   clubes excedentes;
3. aprove um nono clube (com os oito primeiros já em Liga D) e confirme que o nono entra como
   **"SEM LIGA"**, em vez de Liga D, e aparece na página correspondente do painel;
4. apague a mensagem fixa do painel manualmente no Discord e confirme que o SOPO recria uma nova
   mensagem no lugar, sem duplicar;
5. abra o clube pela busca do painel e confirme que aparecem nome, fundador, diretores, pontos do
   mês, liga e um histórico (fica vazio até o módulo de campeonato existir — isso é esperado nesta
   entrega);
6. **cadências (1.13.0):** a reorganização das ligas passou a ser **semanal** (o 1º de cada liga
   sobe, o último desce) e o zeramento de pontos é **a cada 2 meses**, mantendo cada clube na liga
   atual. As duas rodam por um agendador de hora em hora, cada uma só quando chega sua vez; com
   todos os clubes em 0 ponto, a reorganização não move ninguém (é o esperado até o campeonato
   existir e dar pontos);
7. lembre-se: pontos de clube, promoção/rebaixamento úteis e títulos dependem dos resultados do
   campeonato (RF-CAM), cujo **módulo interativo ainda não faz parte** desta entrega (a fundação —
   schema e regras — já está no código) — por isso os pontos de todos os clubes devem continuar em
   zero até essa peça ser construída.

### Teste da Etapa 2 — Contratação e transferência de jogador

A partir da versão 1.15.19, a candidatura também é feita por **comando de barra** `/entrar-clube`,
no canal `club-signings` (CONTRATAÇÃO), onde o SOPO fixa uma mensagem de ajuda trilíngue. Os fóruns
`join-a-club` / `entrar-no-clube` continuam funcionando como reserva de entrada.

Use uma conta com perfil de jogador já criado (sem clube) e um clube já ativo com os três cargos de
Diretoria preenchidos (veja "Teste da Etapa 2 — criação de clube").

1. no canal `club-signings`, confira a mensagem de ajuda fixada e use `/entrar-clube` fora dele para
   confirmar que o SOPO apenas aponta, de forma privada, o canal certo;
2. use `/entrar-clube` (também aceitos `/join-club` e `/unirse-club`) no canal `club-signings` e
   confirme que o bot abre um **tópico privado** só para o candidato e responde com o link e a
   seleção de clube dentro dele;
3. selecione o clube de destino e confirme a seleção de posição em seguida (Goleiro, Defensor,
   Meio-campista ou Atacante);
4. selecione uma posição e confirme que uma **segunda** thread privada — o painel de decisão da
   Diretoria — foi criada dentro do canal `club-signings` (CONTRATAÇÃO), com os botões
   **Aprovar/Reprovar**;
5. com uma conta que **não** é diretor deste clube (não tem o cargo `DIRETORIA` **e** o cargo
   específico deste clube ao mesmo tempo), confirme que ela **não enxerga** essa thread privada
   de jeito nenhum — nem mesmo sabendo o nome dela;
6. com uma conta que tem **somente** o cargo `DIRETORIA` (de outro clube, sem o cargo deste
   clube específico), confirme que ela também **não** foi adicionada à thread — o acesso exige os
   dois cargos ao mesmo tempo, não um ou outro;
7. com os três diretores deste clube (que têm os dois cargos simultaneamente), confirme que os
   três conseguem ver e votar na thread privada;
8. vote **Aprovar** com dois diretores e confirme que a candidatura fecha como aprovada, que o
   painel na thread privada trava contra novos votos, e que o candidato recebe (no tópico privado da
   sua candidatura) os botões **Assinar contrato** / **Cancelar contrato** com o prazo de 24 horas;
9. em uma nova tentativa, vote **Reprovar** com dois diretores e confirme que a candidatura é
   encerrada como reprovada e o post é removido depois de 2 minutos;
10. em uma nova tentativa aprovada, clique em **Assinar contrato** e confirme: o jogador recebe o
    cargo do clube e a posição escolhida, uma mensagem de boas-vindas é publicada, e o post é
    removido após 2 minutos;
11. repita todo o fluxo com um jogador que **já pertence a outro clube** (transferência) e
    confirme que o painel mostra origem e destino; ao assinar, confirme que o vínculo com o clube
    de origem só é desfeito no momento exato da assinatura — nunca deixando o jogador vinculado
    aos dois clubes ao mesmo tempo;
12. repita a transferência com o próprio **fundador** do clube de origem e confirme que a
    assinatura é recusada até que ele use `/clube indicar-sucessor` para completar a sucessão no
    clube de origem; repita com um **diretor** do clube de origem e confirme que a assinatura é
    recusada até que o fundador de lá use `/clube substituir-diretor`;
13. em uma nova candidatura aprovada, não clique em nada por 24 horas (ou adiante o relógio em um
    ambiente de teste) e confirme que o SOPO cancela sozinho, avisa o candidato e apaga o post
    após 2 minutos;
14. tente abrir uma segunda candidatura enquanto a primeira ainda está em andamento e confirme que
    o SOPO recusa, informando que já existe uma candidatura ativa;
15. deixe um clube chegar a 15 membros ativos e tente assinar um contrato aprovado para esse
    clube; confirme que a assinatura é recusada por limite de membros e a candidatura é cancelada
    automaticamente.

### Teste dos canais só-de-botões (World Score e Club Ranking)

A partir da versão 1.10.0, `world-score` e `club-ranking` são canais **só-de-botões**: ninguém
além do bot e do cargo `ADMIN` pode escrever texto ali — toda a interação acontece pelos botões
do painel fixo.

1. com uma conta comum (sem o cargo `ADMIN`), tente enviar uma mensagem de texto no canal
   `world-score`; confirme que o Discord recusa o envio (o campo de mensagem fica desabilitado
   para quem não tem permissão de enviar mensagens no canal);
2. repita o mesmo teste no canal `club-ranking` e confirme o mesmo bloqueio;
3. com uma conta `ADMIN`, confirme que ela **consegue** enviar mensagens nos dois canais
   (reservado para manutenção pontual, ex.: avisos da equipe);
4. envie uma mensagem com essa conta `ADMIN` em `world-score` e aguarde até 1 minuto; confirme que
   o SOPO republica o painel fixo do Score Mundial logo em seguida, movendo-o para o final do
   canal (sem apagar a mensagem do ADMIN);
5. repita o mesmo teste em `club-ranking` e confirme que o painel **RANKING CLUBES** também é
   republicado no final;
6. confirme que o próprio painel fixo **nunca** é apagado por esse processo, mesmo depois de
   várias rodadas.

### Teste dos comandos sugeridos em três idiomas

1. com o idioma do **cliente** do Discord (Configurações do usuário > Idioma) em inglês, digite
   `/` e confirme que o comando aparece como `/club` e `/player` (com a descrição também em
   inglês), mesmo que a pessoa não tenha nenhum cargo de idioma do SOPO — essa sugestão vem do
   próprio Discord, não dos cargos;
2. repita com o idioma do cliente em português (Brasil) e confirme `/clube` e `/jogador`;
3. repita com o idioma do cliente em espanhol e confirme `/club` e `/jugador`;
4. confirme que os subcomandos de `/clube` (`dissolver`, `sair`, `remover`,
   `substituir-diretor`, `indicar-sucessor`, `transferir-fundacao`) e as opções de cada um também
   aparecem traduzidos ao trocar o idioma do cliente.

### Teste dos fóruns de ajuda e da estrutura por idioma

Estes recursos são criados no provisionamento inicial (não dependem de `DISCORD_CLUBS_ENABLED`).

1. abra o fórum de ajuda `help`, dentro da categoria `EN`, e confirme que o bot publicou oito
   posts, um para cada tópico: **Scores**, **Club ranking & leagues**, **Championship**,
   **Clubs**, **Club founder — powers & limits**, **Mix match**, **Normal match** e
   **Hiring & transfers**, todos em inglês;
2. abra o fórum de ajuda `ajuda-ayuda`, dentro da categoria `ES - BR`, e confirme os mesmos oito
   tópicos, cada post trazendo o texto em português **e** em espanhol (um bloco para cada idioma);
3. confirme que cada post traz uma seção de **regras** (com os requisitos daquela função) e diz em
   qual canal a ação é feita; em especial, o post **Fundador de clube** lista o que o fundador pode
   e o que **não** pode fazer;
4. confirme que os posts de **Partida Mix** e **Partida Normal** trazem as regras do jogo (já
   construído nesta entrega) e que o de **Campeonato** avisa que o recurso ainda está por vir (mas
   já traz as regras previstas) — isso é esperado nesta entrega;
5. com uma conta comum (não-administradora), confirme que ela **não** consegue abrir um post novo
   no fórum de ajuda, mas **consegue** comentar dentro de um post existente;
6. confirme que o canal `help-chat` aparece **logo acima** do fórum `help`, dentro da categoria
   `EN`, e que o bot publicou nele uma mensagem de apresentação explicando o propósito do canal;
7. confirme o mesmo para o canal `ajuda-chat`, logo acima do fórum `ajuda-ayuda`, dentro da
   categoria `ES - BR` — a mensagem de apresentação deve trazer o texto em português **e** em
   espanhol (um bloco para cada idioma);
8. com uma conta comum, confirme que ela **consegue** escrever livremente em `help-chat` /
   `ajuda-chat` (diferente do fórum de ajuda ao lado, onde só o bot abre posts novos) — é ali que
   os membros pedem ajuda e respondem uns aos outros;
9. no canal `find-a-team` (categoria `EN`) ou `procurar-time` (categoria `ES - BR`), confirme que
   um membro do idioma correspondente consegue escrever normalmente para juntar gente para jogar;
10. reinicie o SOPO e confirme que **nenhum** post de ajuda nem a mensagem de apresentação do
    `help-chat`/`ajuda-chat` são duplicados (são criados uma única vez, no provisionamento
    inicial).

### Teste do provisionamento automático do servidor

Use um servidor de teste vazio (sem os cargos e canais das etapas anteriores) e `DATABASE_ENABLED`
já em `true`.

1. preencha o `.env` apenas com `DISCORD_ENABLED=true`, `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` e
   `DISCORD_GUILD_ID`, mantendo `DISCORD_PLAYER_RANKING_ENABLED=false` e
   `DISCORD_CLUBS_ENABLED=false`;
2. inicie o SOPO e confirme no terminal a mensagem "Provisionamento automático do servidor Discord
   — isto acontece uma única vez", seguida de "Provisionamento automático do Discord concluído";
3. no servidor, confirme que foram criados os cargos `ADMIN`, `FUNDADOR`, `DIRETORIA`, `Goleiro`,
   `Defensor`, `Meio-campista`, `Atacante`, `INGLÊS`, `PORTUGUÊS`, `ESPANHOL` e os reservados de
   campeonato `ORGANIZADOR` e `CAMP`;
4. confirme os canais `world-score`, `club-approval` (visível somente a `ADMIN`), `club-ranking`,
   `club-signings`, `championship` e `founders` (este último visível apenas a `FUNDADOR`,
   `ORGANIZADOR` e `ADMIN`), e o fórum global `CLUB CREATION`;
5. confirme as **duas** categorias de idioma `EN` e `ES - BR`, cada uma com um canal de texto
   `text-chat`, um de voz `voice-chat`, um canal `help-chat` / `ajuda-chat` (logo acima do fórum
   de ajuda), um fórum de ajuda (`help` / `ajuda-ayuda`), um fórum de contratação (`join-a-club` /
   `entrar-no-clube`), um fórum de partida (`start-a-match` / `organizar-partida`) e um canal
   `find-a-team` / `procurar-time`;
6. com uma conta sem nenhum cargo de idioma, confirme que nenhuma das duas categorias de idioma
   aparece na lista de canais;
7. atribua o cargo `INGLÊS` a essa conta e confirme que somente a categoria `EN` passa a ficar
   visível; atribua depois `PORTUGUÊS` **ou** `ESPANHOL` e confirme que a categoria `ES - BR` fica
   visível (os dois cargos enxergam a mesma categoria mesclada);
8. confirme as oito categorias `CLUBS 1` a `CLUBS 8` e a categoria reservada `PARTIDAS EM
   ANDAMENTO`, todas vazias (sem canal nenhum dentro delas ainda) — os canais de cada clube só são
   criados quando um clube é aprovado (veja "Teste da Etapa 2 — criação de clube") e os de partida
   quando o módulo de partidas existir;
9. confirme que o arquivo `.env.discord-generated` foi criado na raiz do projeto, com todos os IDs
   reais preenchidos (nenhum campo em branco), incluindo `DISCORD_CLUB_CATEGORY_1_ID` a
   `DISCORD_CLUB_CATEGORY_8_ID`, `DISCORD_CLUB_CANDIDACY_FORUM_EN_ID`,
   `DISCORD_CLUB_CANDIDACY_FORUM_ES_BR_ID` e os reservados `DISCORD_ROLE_ORGANIZER_ID`,
   `DISCORD_ROLE_CAMP_ID`, `DISCORD_MATCH_FORUM_EN_ID`, `DISCORD_MATCH_FORUM_ES_BR_ID`,
   `DISCORD_MATCHES_CATEGORY_ID`, `DISCORD_CHAMPIONSHIP_CHANNEL_ID` e
   `DISCORD_FOUNDERS_CHANNEL_ID`;
10. encerre o SOPO e inicie novamente; confirme que a mensagem de provisionamento **não** aparece
    desta segunda vez e que nenhum cargo ou canal foi duplicado;
11. durante um teste separado, derrube o SOPO no meio do provisionamento (por exemplo, logo depois
    de os cargos aparecerem no servidor, antes dos canais) e inicie novamente; confirme que ele
    retoma de onde parou — sem recriar os cargos já existentes — até concluir e gravar
    `.env.discord-generated`.

### Teste da troca para um idioma por pessoa (inglês, português e espanhol)

A partir desta versão, cada resposta pessoal (perfil, DMs de convite, botões de confirmação) é
exibida em **um único idioma**, escolhido pelos cargos de idioma da pessoa. Já as mensagens
compartilhadas (painel público do Score Mundial, avisos no canal do clube, o post inicial de
criação na thread) continuam trilíngues, sempre na ordem inglês, português e espanhol. Use cinco
contas de teste (ou contas alternativas) para cobrir as cinco combinações de cargos.

1. com uma conta que tem **somente** o cargo `INGLÊS`, use **Criar perfil**; confirme que o modal,
   os botões e a resposta de confirmação aparecem inteiramente em inglês;
2. com uma conta que tem **somente** o cargo `PORTUGUÊS`, repita e confirme que tudo aparece em
   português;
3. com uma conta que tem **somente** o cargo `ESPANHOL`, repita e confirme que tudo aparece em
   espanhol;
4. com uma conta que tem os cargos `INGLÊS` **e** `PORTUGUÊS` (dois cargos), repita e confirme que
   a resposta aparece em **português** (a hierarquia de dois cargos prioriza português);
5. com uma conta que tem os cargos `PORTUGUÊS` **e** `ESPANHOL` (dois cargos), repita e confirme
   que a resposta aparece em **português**;
6. com uma conta que tem os cargos `INGLÊS` **e** `ESPANHOL` (dois cargos, sem português), repita e
   confirme que a resposta aparece em **inglês**;
7. com uma conta que tem os três cargos (`INGLÊS`, `PORTUGUÊS` e `ESPANHOL`), repita e confirme que
   a resposta aparece em **inglês** (o inglês é sempre o principal quando a pessoa tem os três);
8. com uma conta **sem nenhum** dos três cargos de idioma, repita e confirme que a resposta aparece
   em **inglês** (idioma padrão quando a pessoa não indicou nenhum);
9. confirme que o painel público do Score Mundial continua mostrando os três idiomas juntos na
   mesma mensagem, na ordem inglês, português e espanhol, independentemente de quem clicar nos
   botões;
10. no fórum `CLUB CREATION`, confirme que o post de boas-vindas (enviado pelo bot na própria thread) é
    trilíngue, e que a resposta pessoal a cada convite de aceitar/recusar (por DM) aparece no
    idioma da pessoa convidada, e não no idioma de quem criou o clube;
11. no canal `Chat-<Clube>`, proponha uma remoção com `/clube remover` e confirme que o painel de
    votação publicado no canal é trilíngue, mesmo que os três diretores tenham cargos de idioma
    diferentes entre si.

### Teste das partidas 5v5 e 6v6 (Mix e Normal)

A partir da versão 1.15.20, a partida começa por um **comando de barra** `/partida` num canal de
texto dedicado (`matches`, criado no boot, com a ajuda fixada), e não mais por um post de fórum — o
fórum de partida segue como reserva. Os botões dos painéis agora ficam em inglês e o resultado é
decidido pelo **jogador de maior MMR** da partida, com janela de contestação para o outro time.

As partidas comuns (RF-PAR) ligam automaticamente com o banco disponível — não dependem de
`DISCORD_CLUBS_ENABLED`. Cada jogador de teste precisa ter um perfil criado no `world-score`. Para
5v5 são necessárias 10 contas; use um servidor de teste com contas alternativas.

1. no canal `matches`, confira a mensagem de ajuda fixada e use `/partida` fora dele para confirmar
   que o SOPO só aponta, de forma privada, o canal certo;
2. use `/partida` no canal `matches` escolhendo **formato** (5v5) e **modo** (MIX); confirme que o
   bot abre um **tópico público** com o painel da fila (`QUEUE#001`), você já dentro como
   participante, e responde a você em privado com o link do tópico;
3. com outras 9 contas, clique em **Join** até a fila encher (10/10) e confirme que **exatamente
   dois** jogadores precisam clicar em **Be goalkeeper** — enquanto não houver dois goleiros, a fila
   não avança para o check-in; confirme também que a terceira tentativa de virar goleiro é recusada;
4. com a fila cheia e dois goleiros, confirme que o painel muda para o **check-in**, mencionando
   quem falta confirmar; confirme com todos e verifique que, no MIX, o bot sorteia os dois times
   (um goleiro em cada lado), cria os dois canais de **voz** temporários em `PARTIDAS EM ANDAMENTO`
   (cada equipe entra e enxerga só o seu canal de voz) e publica no tópico a sala
   `Partida MIX QUEUE#001`, a senha de duas letras e o host;
5. confirme que, se alguém **não** confirmar o check-in dentro de 3 + 2 minutos, a partida é
   cancelada, os ausentes perdem 10 de MMR (veja o `world-score`) e ficam 10 minutos sem conseguir
   entrar em outra fila;
6. com todos confirmando, clique em **READY** com os 10 jogadores e confirme que a partida começa;
   confirme que faltar o READY em 2 minutos cancela a partida com a mesma penalidade de 10 de MMR;
7. cinco minutos após o início, confirme que o painel de **relato** abre no tópico e que só o
   jogador de **maior MMR** consegue escolher o vencedor (outra conta clicando recebe o aviso de que
   só o maior MMR reporta); com o maior MMR, clique em **Team A won** (ou B);
8. confirme que aparece a janela de **contestação**: um jogador do time **não** apontado como
   vencedor clica em **Contest result** e a partida é **anulada sem mudança de MMR** (nem +, nem −);
9. repita e, desta vez, **não** conteste; confirme que, ao fim da janela, o resultado é aplicado —
   vencedores ganham de +20 a +25 de MMR e perdedores perdem o mesmo valor —, os canais temporários
   são apagados e o tópico é apagado em seguida;
10. confirme que os **pontos de clube não mudam** com uma partida Mix/Normal (eles são só de
    campeonato) — os pontos no `club-ranking` continuam iguais;
11. repita o fluxo escolhendo **modo** NORMAL e confirme que, no lugar do sorteio, os jogadores
    escolhem o lado pelos botões **Join Team A/B**, que um lado cheio ou dois goleiros no mesmo lado
    são recusados, e que os times travam quando os dois ficam completos e válidos;
12. abra uma partida, deixe a janela de relato chegar ao fim **sem ninguém relatar** e confirme que
    a partida é **anulada sem mudança de MMR**;
13. com uma partida em andamento, reinicie o SOPO e confirme que a partida é cancelada sem
    penalidade, os canais temporários são removidos e o tópico recebe o aviso de cancelamento por
    reinício (RF-PAR-012).

### Teste do campeonato (RF-CAM)

O campeonato (RF-CAM) liga automaticamente quando o canal `championship` existe (criado no
provisionamento), o serviço de clubes está ativo (`DISCORD_CLUBS_ENABLED=true`) e o banco está
disponível. Para um teste completo você precisa do cargo `ORGANIZADOR` numa conta, de **oito clubes
ativos** (cada um com seu fundador e o mínimo de membros da modalidade) e de contas de jogador com
perfil no `world-score`. É um teste grande — use um servidor de teste com contas alternativas e, se
quiser, comece com clubes pequenos de 5 membros para o modo 5v5.

1. como proprietário do servidor, conceda o cargo `ORGANIZADOR` à conta que vai organizar; confirme
   que ter apenas `ADMIN` **não** dá acesso — com uma conta só-`ADMIN`, clique em **Criar
   campeonato** no painel fixo do canal `championship` e confirme que o bot recusa (RF-CAM-001);
2. com a conta `ORGANIZADOR`, no canal `championship`, clique em **Criar campeonato**, preencha o
   idioma `EN` e a modalidade `5` no formulário e confirme que o bot cria o campeonato, publica o
   placar ao vivo marcando **@CAMP** (nunca @everyone) e abre as inscrições;
3. com um fundador de clube ativo, clique em **Inscrever meu clube** e confirme a inscrição; confirme
   que uma conta que **não** é fundadora é recusada, e que um clube com menos de 5 membros (5v5) ou
   inativo/em regularização também é recusado (RF-CAM-002);
4. inscreva os oito clubes; com a conta `ORGANIZADOR`, clique em **Painel do organizador**, use o
   menu **Decidir uma inscrição pendente** e **Aprovar** cada uma; confirme que, ao aprovar a
   **oitava**, as inscrições congelam, qualquer pendente restante é reprovada como `VAGAS
   PREENCHIDAS` e o campeonato passa para a fase de montagem da chave;
5. no painel do organizador, clique em **Montar chave (sorteio)** e confirme que o bot sorteia os
   oito clubes nos quatro confrontos iniciais, cria o canal **`camp-fundadores-en`** contendo apenas
   os fundadores dos oito clubes (e os organizadores) e atualiza o placar ao vivo marcando @CAMP;
6. clique em **Definir horários**, escolha cada um dos 7 confrontos e informe o horário no formato
   `AAAA-MM-DD HH:MM` (Horário de Brasília); confirme que **Publicar chave** é recusado enquanto
   faltar horário ou enquanto um confronto dependente começar menos de 40 minutos depois de um
   confronto que o alimenta (RF-CAM-007); ajuste e confirme que a publicação passa a ser aceita;
7. com um fundador ou diretor de um dos clubes que jogam o primeiro confronto, clique em **Escalar
   meu clube**, escolha o confronto, selecione os **5 titulares** e, se quiser, até **3 reservas**, e
   clique em **Salvar escalação**; confirme que escalar um número errado de titulares ou alguém que
   não é membro do clube é recusado (RF-CAM-010);
8. no painel do organizador, use **Gerir um confronto**, escolha o primeiro confronto e clique em
   **Gerar sala**; confirme que o bot envia o nome **STRIKERS CLUB** e uma senha de **duas letras**
   apenas aos canais de texto dos dois clubes envolvidos (RF-CAM-006);
9. no mesmo confronto, clique em **Abrir check-in** e confirme que o bot anuncia o check-in no canal
   `championship` marcando @CAMP, que os jogadores escalados conseguem **Confirmar presença** e que a
   escalação fica bloqueada a partir daí (RF-CAM-007);
10. a partir da versão 1.15.20, **só o ORGANIZADOR define o resultado**: com a conta `ORGANIZADOR`,
    abra o **Organizer panel**, escolha o confronto e use **Report result** — escolha o vencedor e
    informe os gols do mandante e do visitante e a forma de decisão (`normal`, `ouro` ou `penaltis`);
    confirme que o resultado é aplicado — o clube vencedor ganha **+1 ponto de clube** (veja o
    `club-ranking`), os titulares e reservas que confirmaram presença ganham **+40** e os do perdedor
    perdem **20** de MMR (veja o `world-score`), e a chave avança;
11. confirme que uma conta que **não** é `ORGANIZADOR` — mesmo sendo fundador ou diretor de um clube
    do confronto — **não** consegue registrar o resultado (o botão de registro por clube saiu do
    painel público; só o organizador mexe no vencedor e no placar);
12. leve o campeonato até a **grande final** e confirme que o clube campeão recebe **+3 de bônus** de
    título além do +1 da vitória, e que o placar ao vivo e o app web mostram o campeão;
13. num confronto, deixe um clube não abrir a escalação/não confirmar e, pelo painel do organizador,
    aplique **W.O.** para o clube presente; confirme que ele avança e recebe **+1 ponto**, sem MMR
    (RF-CAM-007);
14. clique em **Receber avisos (CAMP)** e confirme que o bot concede o cargo `CAMP` (e remove ao
    clicar de novo) — só quem tem `CAMP` é marcado nos avisos do campeonato;
15. abra o app web (`SOPO_WEB_ORIGIN`) e confirme que a seção **Campeonatos em andamento** mostra a
    chave, os confrontos, o placar e o campeão ao vivo;
16. com um confronto em check-in aberto (sem resultado aplicado), reinicie o SOPO e confirme que o
    confronto volta para **agendado** com o check-in reaberto e as confirmações limpas (RF-CAM-012);
17. tente **Criar campeonato** de novo no idioma `EN` enquanto o primeiro ainda não terminou e
    confirme que o bot recusa (um campeonato por idioma de cada vez); confirme que criar em `ES_BR`
    é aceito em paralelo.

### Login pelo Discord e painel do organizador na web (opcional)

O app web já mostra tudo que é público (jogadores, clubes com títulos, campeonatos ao vivo) sem
login. Para os organizadores administrarem o campeonato **também pela web**, ligue o login pelo
Discord. Precisa do site publicado (o Render já dá HTTPS pronto; veja `docs/HOSPEDAGEM_24_7.md`).

1. no **Discord Developer Portal** → seu aplicativo → **OAuth2** → **Redirects** → adicione
   exatamente `https://SEU_DOMINIO/api/auth/discord/callback` e salve;
2. na mesma tela, em **Client Secret**, clique em **Reset Secret** e copie o valor;
3. no `.env`, preencha `SOPO_WEB_ORIGIN=https://SEU_DOMINIO`,
   `DISCORD_OAUTH_CLIENT_SECRET=<o client secret>` e `SOPO_SESSION_SECRET=<uma frase longa e
   aleatória sua>` (o `DISCORD_CLIENT_ID`, o `DISCORD_TOKEN`, o `DISCORD_GUILD_ID` e o
   `DISCORD_ROLE_ORGANIZER_ID` você já tem); suba de novo o SOPO;
4. abra o site, clique em **Entrar com Discord** e autorize; confirme que uma conta **com** o cargo
   `ORGANIZADOR` passa a ver o **Painel do organizador** na aba Campeonatos, e que uma conta **sem**
   o cargo vê só as informações públicas;
5. pelo painel web, crie um campeonato, aprove clubes, sorteie a chave, marque horários e publique;
   confirme que cada ação **também** aparece no Discord (o placar ao vivo no canal `championship`
   marcando `@CAMP`, o canal `camp-fundadores-*` e a sala nos canais dos clubes) — as duas interfaces
   usam o mesmo backend;
6. confirme que registrar um resultado pelo painel web aplica os pontos de clube, os títulos e o MMR
   exatamente como pelo Discord, e que o placar ao vivo na web atualiza sozinho (a cada 15s).

> Se você **não** configurar as variáveis de OAuth, nada quebra: o site fica só de leitura pública e
> o campeonato é administrado pelo painel do organizador dentro do Discord.

## Novidades da versão 2.0.0 — país do clube, desafios entre clubes e Steam

A partir da versão 2.0.0, três recursos novos aparecem no bot e no site: o clube passa a ter um
**país**, os fundadores ganham um canal de **desafios amistosos entre clubes** (com histórico de
partidas), e o perfil do jogador pode ser **enriquecido com a Steam** (selo verificado, "jogando
agora", conquistas e totais de carreira). Nenhum deles é obrigatório: sem a chave da Steam, o vínculo
fica desligado e o resto funciona igual; o país e os desafios já vêm ligados junto com o módulo de
clubes.

### País do clube

Ao criar um clube com `/criar-clube`, logo depois de informar **nome** e **cor**, o bot pede o
**país** que o clube representa (menu com bandeira). O país aparece no painel de detalhe do clube no
Discord e na coluna **País** da tabela de clubes no site.

Roteiro de teste:

1. use `/criar-clube` no canal `club-creation`, clique em **Start**, preencha nome e cor e confirme
   que, em seguida, aparece o menu **Club country** com as bandeiras;
2. escolha um país e confirme que o fluxo segue normalmente para a seleção dos 4 jogadores e dos 2
   diretores (o país não altera o resto da criação);
3. após a aprovação do clube, abra o painel de detalhe do clube (no `club-ranking`) e confirme que o
   país aparece com bandeira e nome;
4. no site, aba **Clubes**, confirme que a coluna **País** mostra a bandeira + nome do clube.

### Canal dos fundadores — desafios amistosos entre clubes

No canal exclusivo dos fundadores (`DISCORD_FOUNDERS_CHANNEL_ID`), um fundador usa `/desafio` para
chamar **um clube específico** ou **abrir para uma liga inteira**. O outro clube aceita, jogam, e o
resultado é **reportado por um lado e confirmado pelo outro** — só então entra no **histórico de
partidas** dos dois clubes (visível no detalhe do clube no site). É **amistoso**: não altera pontos
de liga nem MMR.

Roteiro de teste:

1. com a conta de um **fundador**, no canal dos fundadores, use `/desafio` escolhendo outro clube em
   **club** (o campo tem sugestões conforme você digita) e, se quiser, uma **note**; confirme que o
   bot publica um painel do desafio com os botões **Accept** / **Decline** / **Cancel**;
2. confirme que **só o fundador do clube desafiado** consegue clicar em **Accept** (com outra conta,
   sem ser fundador do alvo, o bot recusa com uma mensagem privada);
3. com o fundador do clube desafiado, clique em **Accept** e confirme que o painel muda para
   **Accepted** com os botões **Report result** e **Cancel**;
4. clique em **Report result**, informe os gols de cada lado e confirme que o painel passa a mostrar
   o placar reportado com **Confirm result** / **Contest**;
5. confirme que **quem reportou não consegue confirmar** o próprio placar (o bot avisa que o outro
   clube é quem confirma); com o **outro** fundador, clique em **Confirm result** e confirme que o
   painel fecha como **Played**;
6. no site, abra o detalhe de cada um dos dois clubes e confirme que o amistoso aparece em
   **Amistosos recentes** com o placar e o resultado (vitória/derrota/empate);
7. repita abrindo um desafio **para uma liga** (deixando **club** em branco e escolhendo **league**)
   e confirme que qualquer fundador de um clube daquela liga consegue aceitar.

### Steam no perfil do jogador

Com `STEAM_API_KEY` configurada, o jogador entra no site, abre a aba **Perfil** e clica em **Vincular
Steam**. O login é feito na própria Steam (OpenID). Depois de vinculado, o perfil passa a exibir o
selo **Steam verificado**, "jogando agora", conquistas e totais de carreira — tanto no site quanto no
cartão de status do Discord.

Roteiro de teste:

1. no Render, defina `STEAM_API_KEY` (gerada em <https://steamcommunity.com/dev/apikey>) e
   `STEAM_APP_ID=1952920`; faça o deploy;
2. no site, faça login com o Discord, abra a aba **Perfil** e clique em **Vincular Steam**; confirme
   que você é levado ao login da Steam e, ao voltar, o perfil mostra o selo **Steam verificado**;
3. entre no jogo pela Steam e confirme que, poucos minutos depois, o perfil (site e cartão do Discord
   pelo `/meu-score`) mostra **jogando agora**;
4. confirme que **conquistas** e **tempo de jogo** aparecem; clique em **Desvincular** e confirme que
   os dados da Steam somem do perfil;
5. tente vincular, com **outra** conta do jogo, a **mesma** conta Steam já usada e confirme que o bot
   recusa com "já vinculada a outro jogador".

> Observação: nenhum recurso da 2.0.0 é obrigatório. O fórum de criação de clube deixou de ser
> exigido (a criação é pelo `/criar-clube`); se você apagou esse fórum, pode remover
> `DISCORD_CLUB_CREATION_FORUM_ID` do ambiente sem medo — o bot não cai mais por causa disso.

## Se o Discord mostrar “O aplicativo não respondeu”

Confirme que existe somente uma instância do SOPO e consulte
<http://localhost:3000/api/health>. O serviço `discord` deve estar como `ready`. Desde a versão
1.3.2, o SOPO impede operações simultâneas da mesma pessoa, isola uma interação expirada e recusa
uma segunda execução antes que ela conecte o mesmo bot. Sempre encerre a execução anterior com
`Ctrl+C` antes de iniciar outra.

No PowerShell, confirme qual processo ocupa a porta da API:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen |
  Select-Object LocalAddress, LocalPort, OwningProcess
```

Se aparecer um processo mesmo depois de encerrar o SOPO, consulte o nome sem expor qualquer dado
secreto:

```powershell
Get-Process -Id ID_EXIBIDO_ACIMA
```

Encerre apenas se o nome for `node` e você tiver certeza de que é a execução antiga do SOPO:

```powershell
Stop-Process -Id ID_EXIBIDO_ACIMA
```

Inicie uma única vez com `pnpm.cmd dev` e mantenha esse terminal aberto. Confirme também que o campo
`version` em `/api/health` corresponde à versão da pasta atual. Os erros do Discord aparecem no
terminal em poucas linhas e não incluem os bytes das imagens.

## Segurança

- não envie o token em conversas, capturas de tela ou documentos;
- não coloque o token em arquivos `.js`;
- se o token vazar, redefina-o imediatamente no Developer Portal;
- mantenha o servidor de teste separado do Strikers Club oficial até concluir a validação.
