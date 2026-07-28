# SOPO — Especificação Funcional Consolidada

> Versão: 1.0  
> Data: 22/07/2026  
> Status: **APROVADO E CONGELADO**  
> Aprovação explícita: 22/07/2026  
> Nome completo: **Sistema De Organização De Partidas Online**  
> Fonte histórica: `ADF - IDEIA(4).txt`

## 1. Propósito deste documento

Este documento reorganiza e congela os requisitos aprovados do SOPO sem misturá-los com a implementação. Ele separa:

- o que já foi definido;
- o que é tecnicamente possível no Discord;
- o que precisa de adaptação por limitações da plataforma;
- o registro das decisões de negócio que consolidaram o escopo.

A aprovação final foi registrada em 22/07/2026. A arquitetura pode ser criada e congelada antes do início da implementação.

## 2. Visão do produto

O SOPO — Sistema De Organização De Partidas Online — será um sistema para Discord que atuará como órgão organizador de um RolePlay de clubes e jogadores de futebol no cenário indie de e-sports.

O produto terá seis áreas funcionais iniciais:

1. ranque de jogadores;
2. ranque de clubes;
3. criação e dissolução de clubes;
4. contratação de jogadores;
5. organização de partidas 5v5 e 6v6;
6. criação e administração de campeonatos.

## 3. Papéis, cargos e recursos mencionados

### 3.1 Cargos globais

- `ADMIN`: aprova ou reprova solicitações de criação de clube.
- `FUNDADOR`: identifica o criador de um clube.
- `DIRETORIA`: identifica membros responsáveis por decisões de contratação.
- `CAMP`: utilizado para marcar o público relacionado aos campeonatos.
- `ORGANIZADOR`: permite administrar campeonatos pelos painéis do Discord e da web.
- `PORTUGUÊS`: define português como idioma de resposta do bot.
- `ESPANHOL`: define espanhol como idioma de resposta do bot.
- Cargos de posição: `Goleiro`, `Defensor`, `Meio-campista` e `Atacante`.

### 3.2 Cargos dinâmicos

- Cada clube aprovado recebe um cargo exclusivo com o nome e a cor escolhidos no cadastro.

### 3.3 Canais e fóruns

- Fórum `CRIAÇÃO`.
- Fórum `ENTRE PARA UM CLUBE`.
- Fórum `ORGANIZAR PARTIDA`.
- Canal `RANKING`, destinado à mensagem fixa do placar de jogadores.
- Canal `RANKING CLUBES`, destinado à mensagem fixa do ranque de clubes.
- Categoria `PARTIDAS EM ANDAMENTO`, destinada aos canais temporários das equipes.
- Canal de aprovação de clubes, visível para `ADMIN`.
- Canal `CONTRATAÇÃO`.
- Canal de campeonato.
- Canal `FUNDADORES`, destinado à negociação de confrontos e horários entre fundadores e organizadores.
- Categoria particular de cada clube.
- Canal de texto `Chat-<Nome do Clube>`.
- Canal de voz `Voz-<Nome do Clube>`.

## 4. Requisitos funcionais consolidados

### 4.1 Ranque de jogadores

#### RF-JOG-001 — MMR

Jogadores ganham ou perdem MMR conforme o resultado das partidas organizadas pelo SOPO.

#### RF-JOG-002 — Ranques

Os ranques, em ordem crescente, são:

| Ranque | Faixa de MMR |
|---|---:|
| Amador | `0–799` |
| Base | `800–1199` |
| Profissional | `1200–1599` |
| Jogador de Alto Rendimento | `1600+` |

Todo jogador começa com `500 MMR`, no ranque Amador. O MMR mínimo é `0`.

#### RF-JOG-003 — Painel público

O SOPO manterá uma mensagem fixa no canal `RANKING` com:

- `Score Mundial`: posição, MMR e vitórias x derrotas, exibindo 10 jogadores por página e botões para navegar por toda a classificação;
- `Score Pessoal`: posição, MMR, vitórias x derrotas, percentual de vitórias e posições do jogador;
- `Pesquisar Jogador`: pesquisa por menção e exibição dos mesmos dados do Score Pessoal.

Apesar do nome “Score Mundial”, a classificação considera exclusivamente os membros do servidor Strikers Club. A versão 1.0 do SOPO será vinculada a esse único servidor.

A mensagem fixa será atualizada automaticamente após toda alteração de MMR ou das estatísticas exibidas. Não será necessário executar um comando para atualizar os dados.

A mensagem fixa permanecerá na primeira página. Quando um usuário utilizar os botões de paginação, o bot enviará somente a ele uma resposta efêmera com a página solicitada; a mensagem compartilhada não mudará para os demais usuários.

Se a mensagem fixa for excluída, o bot detectará sua ausência e criará outra automaticamente no mesmo canal, atualizará o identificador armazenado e registrará a recuperação na auditoria. A operação deverá ser idempotente para não criar mensagens duplicadas.

Jogadores com o mesmo MMR serão desempatados, nesta ordem:

1. maior número de vitórias;
2. maior percentual de vitórias;
3. menor número de derrotas;
4. perfil criado há mais tempo no SOPO.

#### RF-JOG-004 — Cadastro e posição do jogador

O canal `RANKING` terá um botão fixo `CRIAR PERFIL`. Um membro sem perfil deverá utilizá-lo para iniciar seu cadastro no SOPO. Se já possuir perfil ativo, o botão não criará duplicação e apenas exibirá seus dados atuais.

No cadastro, o jogador deverá escolher exatamente uma posição entre `Goleiro`, `Defensor`, `Meio-campista` e `Atacante`. O bot criará o perfil com `500 MMR` e estatísticas zeradas, removerá qualquer outro cargo da mesma categoria e concederá a posição selecionada.

Depois do cadastro, o próprio jogador poderá alterar livremente sua posição por um painel. A alteração será bloqueada enquanto ele estiver inscrito em uma partida ativa, desde a entrada na fila até seu encerramento ou cancelamento. Fora desse período, a mudança produzirá efeito imediato e ficará registrada na auditoria.

A posição escolhida em uma contratação continuará substituindo a posição anterior no momento da assinatura, mas poderá ser alterada posteriormente pelo painel nas mesmas condições.

#### RF-JOG-005 — Saída, retorno e inatividade

Quando um jogador sair do servidor Discord:

- seu perfil deixará imediatamente a classificação ativa;
- o vínculo público entre a conta Discord, o perfil, o MMR e o histórico será removido;
- partidas e movimentações antigas permanecerão associadas somente a uma identificação técnica anônima, necessária para preservar a integridade dos resultados históricos;
- o perfil anonimizado não poderá ser restaurado por comando administrativo.

Se a pessoa retornar ao servidor, criará um novo perfil independente, começará com `500 MMR`, estatísticas zeradas e escolherá novamente sua posição. O novo perfil não será religado ao histórico anonimizado anterior.

Um jogador que permanecer no servidor, mas completar 30 dias corridos sem disputar uma partida concluída pelo SOPO, ficará oculto do `Score Mundial`. Seu perfil, MMR e estatísticas serão preservados sem redução. Ao concluir uma nova partida, voltará automaticamente à classificação ativa com os mesmos dados atualizados.

Para quem ainda não tiver disputado nenhuma partida, o período de inatividade será contado desde a criação do perfil. Filas ou partidas canceladas não reiniciarão esse prazo.

### 4.2 Ranque de clubes

#### RF-CLB-001 — Pontuação mensal

- Vitória em partida de campeonato: `+1` ponto.
- Derrota em partida de campeonato: `+0` ponto.
- Título de campeonato: `+3` pontos.

O título rende um bônus adicional de `+3`, acumulado com os pontos de todas as vitórias obtidas no campeonato.

#### RF-CLB-002 — Ligas

As ligas são:

- Liga A;
- Liga B;
- Liga C;
- Liga D.

A Liga A é a maior e a Liga D é a menor.

#### RF-CLB-003 — Promoção e rebaixamento

> **Ajuste 1.13.0 (cadência):** a reorganização das ligas passou a acontecer **a cada semana** (não
> mais mensalmente) — o 1º de cada liga sobe e o último desce, com as mesmas regras de fronteira,
> elegibilidade de 7 dias e troca com a bacia de excedentes descritas abaixo. A reorganização
> semanal **não zera os pontos**. O zeramento de pontos virou uma operação separada, **a cada 2
> meses**, na qual cada clube **permanece na liga atual** (veja RF-CLB-004). A bacia de excedentes,
> antes exibida como "AGUARDANDO LIGA D", passou a ser exibida como **"SEM LIGA"** (o nome interno
> do estado no banco segue `WAITING_LEAGUE_D`). Onde o texto abaixo disser "ao final de cada mês" /
> "mensal", leia "a cada semana" para a movimentação e "a cada 2 meses" para o zeramento.

Ao final de cada mês:

- o primeiro colocado sobe uma liga, exceto se já estiver na Liga A;
- o último colocado desce uma liga, exceto se já estiver na Liga D.

Cada movimentação entre ligas adjacentes será uma troca de um por um: por exemplo, o primeiro da Liga B sobe para a Liga A e o último da Liga A desce para a Liga B.

A troca em uma fronteira só ocorrerá se as duas ligas envolvidas possuírem pelo menos cinco clubes ativos no fechamento. Se uma delas tiver menos de cinco, promoções e rebaixamentos através daquela fronteira ficarão suspensos naquele mês.

Cada liga poderá possuir no máximo oito clubes ativos. Como as promoções e os rebaixamentos são trocas de um por um, uma movimentação mensal normal não ultrapassará esse limite.

Quando uma liga superior possuir menos de cinco clubes, a suspensão normal daquela fronteira será substituída por uma promoção de preenchimento: no fechamento mensal, o primeiro colocado da liga imediatamente inferior subirá sem que outro seja rebaixado em troca. Se o líder ainda não tiver os sete dias exigidos, a vaga passará ao próximo clube elegível na classificação. A promoção só poderá ocorrer se a liga inferior possuir pelo menos seis clubes antes da movimentação, preservando cinco depois da saída. O processo se repetirá nos fechamentos seguintes até a liga superior alcançar cinco clubes.

Todo clube novo começa na Liga D. Para poder ser promovido no fechamento, deverá ter completado pelo menos sete dias de existência, contados desde a aprovação de sua criação. O clube poderá disputar campeonatos e pontuar antes disso.

Se o primeiro colocado ainda não cumprir a idade mínima, a promoção passará ao clube mais bem colocado seguinte que seja elegível. Se nenhum clube elegível for encontrado, nenhuma troca acontecerá naquela fronteira: o último clube da liga superior também permanecerá onde está.

Um clube que estiver no período de regularização por possuir menos de cinco membros continuará participando normalmente da classificação, podendo ser promovido ou rebaixado enquanto ainda estiver ativo.

Se a Liga D já possuir oito clubes quando um novo clube for aprovado, o clube será criado normalmente com o estado `AGUARDANDO LIGA D`. A ordem administrativa da lista continuará registrada pela data de aprovação, mas a entrada competitiva na Liga D será decidida pela classificação mensal de Pontos de Clube.

Clubes em `AGUARDANDO LIGA D` poderão disputar campeonatos, receber Pontos de Clube e aparecer em uma classificação própria da espera. Essa classificação usará os mesmos critérios de desempate das ligas.

No fechamento mensal:

- se a Liga D estiver com oito clubes e houver candidato elegível na espera, o último da Liga D será rebaixado para `AGUARDANDO LIGA D` e o primeiro elegível da espera ocupará sua vaga;
- se a Liga D possuir menos de oito clubes, entrarão, na ordem da classificação da espera, tantos clubes elegíveis quantos forem necessários para completar as oito vagas; ninguém da Liga D será rebaixado nesse preenchimento;
- se não houver clubes suficientes na espera, serão preenchidas somente as vagas para as quais existirem candidatos elegíveis;
- se a espera estiver vazia, o último da Liga D permanecerá na liga;
- a exigência de sete dias também valerá para essa entrada: candidatos inelegíveis serão ignorados, passando-se ao próximo colocado elegível.

A entrada ocorrerá somente no fechamento; depois das movimentações, os pontos de todos os clubes serão zerados, portanto os promovidos começarão a Liga D com zero ponto no novo mês.

Na implantação inicial do SOPO, todos os clubes existentes começarão na Liga D. Os oito primeiros, conforme a ordem de importação e aprovação, ocuparão a liga; os demais entrarão na lista `AGUARDANDO LIGA D`. As Ligas A, B e C começarão vazias e serão preenchidas pelas promoções mensais.

#### RF-CLB-004 — Desempates, reorganização semanal e reset bimestral

> **Ajuste 1.13.0:** o antigo "fechamento mensal" único, que fazia movimentação **e** zeramento de
> uma vez, foi dividido em duas operações agendadas independentes, ambas idempotentes por tempo
> (guarda em `SystemSetting`): a **reorganização semanal** (`runWeeklyReorganization`) aplica a
> promoção/rebaixamento sem zerar pontos; o **reset de pontos bimestral** (`runPointsReset`) zera
> os Pontos de Clube e as estatísticas do período de todos os clubes ativos, **sem mudar de liga**.
> Um agendador roda de hora em hora e chama as duas — cada uma só executa quando chega sua hora.

Clubes com a mesma pontuação mensal serão ordenados pelos seguintes critérios, nesta ordem:

1. maior número de títulos no mês;
2. maior número de vitórias em partidas de campeonato no mês;
3. maior saldo de gols no mês;
4. maior número de gols marcados no mês;
5. sorteio automático e auditável realizado pelo bot.

O fechamento ocorrerá automaticamente às `00:00` do primeiro dia de cada mês, no Horário de Brasília (`America/Sao_Paulo`). O processo deverá:

1. considerar somente resultados finalizados até o encerramento do mês anterior;
2. produzir e arquivar a classificação final de cada liga;
3. aplicar as promoções e os rebaixamentos;
4. aplicar a troca entre a Liga D e a lista de espera;
5. arquivar os Pontos de Clube e estatísticas mensais;
6. iniciar o novo mês com zero Ponto de Clube para todos os clubes ativos, inclusive os que permanecerem na espera.

O fechamento será idempotente: se o bot estiver indisponível à meia-noite, será executado uma única vez assim que o serviço retornar.

Depois de concluído, o fechamento será imutável. Uma correção posterior continuará ajustando MMR e estatísticas históricas, acompanhada de nota de auditoria, mas não recalculará a classificação oficial arquivada nem desfará promoções ou rebaixamentos.

#### RF-CLB-005 — Consulta pública

> **Ajuste 1.13.0:** cada página de liga mostra **apenas os até 8 clubes** daquela liga, e a bacia
> de excedentes (interno `WAITING_LEAGUE_D`) é exibida como **"SEM LIGA"** em vez de "AGUARDANDO
> LIGA D". Desde a 1.10.0 o placar é um card gráfico, no mesmo formato do Score Mundial.

O SOPO manterá uma mensagem fixa no canal `RANKING CLUBES`, atualizada automaticamente após mudanças de Pontos de Clube, estatísticas, situação ou liga. O painel terá páginas para:

- Liga A;
- Liga B;
- Liga C;
- Liga D;
- classificação de `AGUARDANDO LIGA D`.

Cada liga caberá em uma página por possuir no máximo oito clubes. Se a lista de espera ultrapassar uma página, será dividida em grupos de 10 clubes. A mensagem compartilhada permanecerá na primeira página; os botões de navegação responderão de forma efêmera somente ao usuário que os utilizar.

Se a mensagem fixa for excluída, o bot a recriará automaticamente, atualizará seu identificador e evitará duplicações. Além do painel, uma consulta de clube exibirá:

- informações do clube: nome, fundador, diretores, pontuação mensal e liga;
- histórico do clube: partidas em campeonatos e variações de pontuação do mês atual.

#### RF-CLB-006 — Limite de membros

Cada clube poderá possuir no máximo 15 membros ativos, incluindo fundador e diretores. O limite deverá ser validado no início da candidatura e novamente antes da assinatura do contrato.

Uma candidatura aprovada não reservará vaga. Se houver mais contratos aprovados do que vagas disponíveis, a primeira assinatura concluída em transação atômica ocupará a vaga. Os demais contratos que excederem o limite serão cancelados automaticamente, e todos os envolvidos serão notificados.

Se o clube alcançar 15 membros antes da assinatura, o novo vínculo será recusado e a candidatura será encerrada. Em uma transferência, o jogador permanecerá integralmente vinculado ao clube de origem.

### 4.3 Criação de clube

#### RF-CRI-001 — Início pelo fórum

O jogador cria um post no fórum `CRIAÇÃO`. Depois de remover espaços no início e no fim e ignorar diferenças entre maiúsculas e minúsculas, o título deverá ser exatamente um destes gatilhos:

- `/criar-clube`;
- `/crear-club`.

Se o título estiver incorreto, o bot informa o erro e exclui o post após 15 segundos.

Observação: esse texto no título não é tecnicamente um Slash Command executado pelo Discord; será uma palavra-chave que o bot lerá no evento de criação do post.

#### RF-CRI-002 — Elegibilidade

O autor não pode possuir cargo de nenhum clube. Se possuir, o bot informa o erro e exclui o post após 15 segundos.

#### RF-CRI-003 — Abandono

Se o jogador não prosseguir com a criação em até 5 minutos, o post será excluído.

#### RF-CRI-004 — Formulário

O formulário exige:

- nome do clube;
- quatro jogadores diferentes do criador;
- dois diretores que também estejam entre os quatro jogadores;
- cor do clube.

O criador totaliza o quinto membro do clube.

Nenhum jogador ou diretor indicado pode já possuir cargo de outro clube.

#### RF-CRI-005 — Nome do clube

Depois de remover espaços no início e no fim, o nome deverá possuir entre 3 e 24 caracteres. Serão permitidos somente:

- letras, incluindo caracteres acentuados do português e do espanhol;
- números;
- espaços internos;
- hífens.

Dois clubes ativos não poderão possuir o mesmo nome. Para a comparação, o bot removerá espaços externos, reduzirá qualquer sequência de espaços internos a um único espaço e ignorará diferenças entre maiúsculas e minúsculas. Acentos continuarão significativos: por exemplo, `Fênix` e `Fenix` serão nomes diferentes. Hífens também serão preservados na comparação.

A disponibilidade será validada ao enviar o formulário e novamente, de forma atômica, antes do provisionamento.

O nome não poderá ser alterado enquanto o clube estiver ativo. Quando o clube for dissolvido e deixar de ser ativo, o nome será liberado imediatamente e poderá ser utilizado por uma nova criação; os registros históricos continuarão sujeitos à anonimização definida para clubes dissolvidos.

#### RF-CRI-006 — Cores

O criador poderá informar HEX personalizado ou escolher:

| Cor | HEX |
|---|---|
| Preto | `#000000` |
| Branco | `#FFFFFF` |
| Vermelho | `#FF0000` |
| Azul | `#2986CC` |
| Amarelo | `#FFD966` |
| Verde | `#6AA84F` |
| Marrom | `#783F04` |
| Laranja | `#FF7400` |
| Roxo | `#6A329F` |
| Rosa | `#FD67B0` |

A cor não precisará ser exclusiva. Clubes ativos diferentes poderão utilizar o mesmo valor HEX.

#### RF-CRI-007 — Consentimento dos membros

Depois da validação do formulário e antes do envio ao canal de `ADMIN`, os quatro jogadores indicados receberão uma solicitação de participação com `ACEITAR` e `RECUSAR`. A mensagem deixará claro o nome do clube e informará se o convidado também foi indicado para a Diretoria.

Todos os quatro deverão aceitar em até 15 minutos. Durante esse período:

- o post de criação permanecerá aberto;
- uma recusa cancela imediatamente a solicitação;
- a ausência de qualquer aceite ao final do prazo cancela a solicitação;
- a elegibilidade dos cinco membros será validada novamente a cada aceite e antes do envio administrativo.

Se uma DM falhar, o convite será disponibilizado no post de origem com menção ao usuário e interação restrita ao convidado. Somente depois dos quatro aceites a solicitação seguirá para aprovação de `ADMIN`.

#### RF-CRI-008 — Aprovação administrativa

Após a validação, o bot envia os dados para um canal exclusivo de `ADMIN`. Um único administrador pode aprovar ou reprovar.

Em caso de reprovação:

- abre-se um formulário obrigatório de comentário;
- o autor recebe o motivo por DM e no post;
- o post recebe o botão `OK`;
- após `OK`, o bot avisa e exclui o post depois de 1 minuto.

Se a DM não puder ser entregue, a operação continuará e o bot usará o post de origem para exibir o aviso no idioma do autor.

Em caso de aprovação:

- o autor recebe uma mensagem por DM e no post;
- o clube é recebido no servidor Strikers Club [South América];
- o bot provisiona os recursos do clube;
- o post é excluído após 5 minutos.

#### RF-CRI-009 — Provisionamento

O bot deverá:

1. criar o cargo do clube com nome e cor escolhidos;
2. criar uma categoria com o nome do clube;
3. criar `Chat-<Nome do Clube>`;
4. criar `Voz-<Nome do Clube>`;
5. limitar a categoria e os canais aos membros com o cargo do clube;
6. conceder `FUNDADOR` ao criador;
7. conceder o cargo do clube ao criador e aos quatro jogadores;
8. conceder `DIRETORIA` ao fundador e aos dois membros selecionados.

Cada clube terá exatamente três membros em sua Diretoria inicial: o fundador e os dois jogadores selecionados no formulário.

Depois da criação, toda sucessão ou substituição também deverá preservar exatamente três membros distintos na Diretoria.

### 4.4 Dissolução de clube

#### RF-DIS-001 — Autorização

Somente o fundador poderá iniciar a dissolução e apenas no canal de texto do próprio clube.

#### RF-DIS-002 — Confirmação

O bot apresenta:

- `DISSOLUIR CLUBE`;
- `CANCELAR`.

Cancelar encerra a operação sem alterações.

#### RF-DIS-003 — Execução

Ao confirmar, o bot deverá:

- excluir os canais de texto e voz;
- excluir a categoria;
- excluir o cargo do clube;
- remover `FUNDADOR` do criador;
- remover `DIRETORIA` dos diretores;
- retirar o clube dos cadastros ativos.

A política de dissolução foi definida da seguinte forma:

- cargos, canais e categoria são excluídos;
- vínculos com jogadores, fundador e diretores são removidos;
- nomes, membros, IDs de cargos e IDs de canais não permanecem no cadastro histórico público;
- resultados e estatísticas indispensáveis à integridade dos placares antigos permanecem associados a uma identificação anônima;
- a identificação histórica deverá deixar explícito o estado `CLUBE DISSOLVIDO`.

O banco deverá manter um identificador técnico anônimo para que partidas e campeonatos antigos não percam suas referências.

Depois que a dissolução for concluída, o antigo fundador não terá período de espera para criar outro clube. Se continuar elegível e sem vínculo com outro clube, poderá iniciar uma nova solicitação imediatamente.

#### RF-DIS-004 — Dissolução automática por número insuficiente de membros

Um clube deverá manter pelo menos cinco membros ativos. Quando o total ficar abaixo de cinco:

1. o bot inicia um período de regularização de cinco dias corridos;
2. o fundador e a Diretoria são informados de que o clube está em risco de dissolução;
3. se o clube voltar a ter cinco ou mais membros antes do prazo, o contador é cancelado;
4. se continuar com menos de cinco membros ao final do prazo, o clube é dissolvido automaticamente.

Uma nova queda abaixo de cinco membros, depois de um contador cancelado, inicia um novo prazo completo. A dissolução automática executará a mesma limpeza e anonimização histórica definidas em `RF-DIS-003`.

Durante o período de regularização:

- o clube poderá receber candidaturas e concluir contratações ou transferências;
- seus jogadores poderão participar normalmente das filas comuns de jogadores;
- o clube não poderá se inscrever em novos campeonatos;
- o clube não poderá disputar novas partidas oficiais de campeonatos enquanto continuar abaixo do mínimo.

Se um clube ficar abaixo do mínimo durante um campeonato, o prazo de cinco dias continuará valendo para sua dissolução, mas não interromperá o cronograma da competição. O clube ficará sujeito às regras de W.O. do campeonato no mesmo dia.

#### RF-DIS-005 — Saída voluntária de membro

Um jogador comum poderá usar `SAIR DO CLUBE` e confirmar a decisão. Ao concluir:

- o vínculo ativo com o clube e o cargo do clube serão removidos;
- o cargo de posição será preservado;
- o clube e o jogador serão notificados;
- se o total ficar abaixo de cinco, começará o período de regularização de cinco dias.

Um diretor que não seja fundador deverá primeiro concluir sua substituição pelo fluxo já definido: o fundador indica um membro, o substituto aceita e a Diretoria permanece com três integrantes. O fundador deverá primeiro concluir a sucessão da fundação e a reposição necessária da Diretoria. Somente depois da transferência dos cargos a saída poderá ser concluída.

#### RF-DIS-006 — Remoção de jogador comum

Qualquer integrante da Diretoria poderá iniciar, no ambiente privado do clube, uma votação para remover um jogador comum. O alvo não poderá ser o fundador nem um diretor, e o motivo da proposta será obrigatório.

Os três integrantes da Diretoria poderão votar uma única vez em `REMOVER` ou `MANTER`. Assim que dois votos iguais forem alcançados, o painel será encerrado:

- dois votos em `REMOVER` executarão a remoção;
- dois votos em `MANTER` cancelarão a proposta.

A votação permanecerá aberta por no máximo 12 horas. Se o prazo terminar sem dois votos iguais, a proposta será cancelada automaticamente e o encerramento será registrado na auditoria.

Quando a remoção for aprovada, o bot deverá, em uma única operação:

- remover o vínculo ativo e o cargo do clube;
- preservar o MMR, o histórico e o cargo de posição do jogador;
- notificar o jogador no idioma definido por seu cargo, incluindo o motivo informado;
- registrar na auditoria o autor da proposta, o motivo e todos os votos;
- iniciar o período de regularização de cinco dias se o clube passar a ter menos de cinco membros.

A remoção não criará bloqueio nem período de espera. O jogador poderá candidatar-se novamente ao mesmo clube imediatamente, seguindo o fluxo normal de contratação.

Fundador e diretores não poderão ser removidos por este fluxo. Antes disso, deverá ser concluído o processo específico de sucessão ou substituição da liderança.

#### RF-DIS-007 — Substituição de diretor pelo fundador

Somente o fundador poderá substituir um diretor que não seja o próprio fundador. Para isso, indicará como substituto um membro ativo do clube que ainda não pertença à Diretoria.

O diretor atual conservará suas funções enquanto o indicado não aceitar. Após a aceitação, o bot deverá executar a troca em uma única operação:

- conceder `DIRETORIA` ao substituto;
- retirar `DIRETORIA` do diretor substituído;
- manter o antigo diretor como jogador comum do clube, preservando cargo do clube, cargo de posição, MMR e histórico;
- atualizar imediatamente os acessos privados ligados à Diretoria;
- notificar os envolvidos e registrar o fundador, o diretor substituído, o substituto e o aceite na auditoria.

O processo deverá preservar exatamente três integrantes distintos na Diretoria. O fundador não poderá retirar o próprio cargo por este fluxo; sua saída continuará sujeita ao processo de sucessão.

#### RF-DIS-008 — Saída do servidor e regularização da liderança

Quando um membro sair do servidor Discord, seu vínculo ativo com o clube será removido imediatamente. O clube e sua Diretoria serão notificados e, se o total ficar abaixo de cinco membros, começará também o período de regularização definido em `RF-DIS-004`.

Se o membro que saiu era o fundador, os dois diretores restantes terão 5 dias corridos para:

1. escolher conjuntamente um membro ativo do clube como novo fundador;
2. obter a aceitação do indicado;
3. restaurar exatamente três membros distintos na Diretoria.

Os dois diretores deverão concordar com o sucessor. O novo fundador receberá `FUNDADOR` e `DIRETORIA`. Se ele já era um dos dois diretores restantes, também deverá ser indicado e aceitar um terceiro membro ativo que ainda não pertença à Diretoria.

Se o membro que saiu era diretor, mas não fundador, o fundador terá 5 dias corridos para indicar um membro ativo que ainda não pertença à Diretoria e obter seu aceite. Depois do aceite, o indicado receberá `DIRETORIA` e o total de três integrantes será restaurado.

O prazo de regularização da liderança será independente do prazo por quantidade insuficiente de membros. Se qualquer prazo aplicável terminar sem correção, o clube será dissolvido automaticamente conforme `RF-DIS-003`. Se ambas as irregularidades existirem, será necessário corrigir as duas para cancelar todos os contadores.

Durante a regularização da liderança, o clube ficará no estado `LIDERANÇA IRREGULAR`. As operações realizadas em nome do clube ficarão bloqueadas, com estas exceções:

- ações necessárias para indicar, aceitar e efetivar a recomposição da liderança;
- abertura e processamento de candidaturas de contratação ou transferência destinadas ao clube;
- assinatura de contratos já aprovados ou aprovados durante a regularização;
- ações de escalação e check-in de uma partida de campeonato que tenha sido autorizada pelo `ORGANIZADOR`.

Enquanto existirem somente dois diretores, qualquer candidatura exigirá os dois votos de acordo para ser aprovada ou reprovada. O painel não aceitará decisão com apenas um voto. A assinatura continuará sujeita ao limite de 15 membros e às demais validações normais.

Os perfis individuais dos membros continuarão ativos, inclusive para participação nas filas comuns.

Se o fundador ou diretor que saiu retornar ao servidor antes do fim do prazo, nenhum vínculo ou cargo será restaurado automaticamente. Como o perfil anterior foi anonimizado, a pessoa deverá criar um novo perfil, entrar novamente no clube pelo fluxo normal de contratação e somente depois poderá ser indicada para a liderança.

Se o clube possuir partida de campeonato agendada durante `LIDERANÇA IRREGULAR`, um `ORGANIZADOR` decidirá individualmente se o clube poderá disputá-la. Se autorizar, apenas as operações necessárias à escalação e ao check-in daquela partida serão liberadas. Se negar, será aplicado W.O. conforme as regras do campeonato. Se nenhuma decisão for registrada antes da abertura do check-in, o clube perderá automaticamente por W.O. A decisão ou a ausência dela ficará registrada na auditoria.

Essa autorização resolve somente a irregularidade de liderança. Se o clube também estiver com menos de cinco membros, ou não alcançar os seis exigidos em uma partida 6v6, as regras de quantidade mínima continuarão prevalecendo e o clube não poderá jogar.

### 4.5 Contratação de jogadores

#### RF-CON-001 — Início

O jogador cria um post no fórum `ENTRE PARA UM CLUBE`. Depois de remover espaços no início e no fim e ignorar diferenças entre maiúsculas e minúsculas, o título deverá ser exatamente:

- `/entrar-clube`; ou
- `/unirse-club`.

Se estiver incorreta, o bot informa o erro e exclui o post após 15 segundos.

Inicialmente, apenas o autor poderá enviar mensagens no post.

Cada jogador poderá manter somente uma candidatura ativa, seja contratação ou transferência. Uma nova tentativa será recusada enquanto a anterior estiver aguardando decisão, assinatura ou expiração. Ao encerrar o processo por reprovação, cancelamento, expiração ou assinatura, o jogador poderá iniciar outra candidatura.

#### RF-CON-002 — Seleções

O bot solicita:

- o clube desejado, entre os cargos de clube existentes;
- uma única posição desejada entre `Goleiro`, `Defensor`, `Meio-campista` e `Atacante`.

Após a escolha, diretores do clube selecionado também poderão conversar no post.

Um candidato que já pertença a outro clube poderá abrir a candidatura. Nesse caso, o processo será identificado como transferência e deverá mostrar o clube de origem e o clube de destino. A candidatura e sua aprovação não alteram o vínculo atual; a troca ocorre somente quando o jogador assina o novo contrato.

#### RF-CON-003 — Painel da Diretoria

O bot cria uma thread privada dentro do canal de texto `CONTRATAÇÃO` e publica nela os dados da candidatura e o acesso ao post original.

Somente os diretores atuais do clube escolhido serão adicionados à thread. Para visualizar e decidir, o membro deverá possuir simultaneamente:

- o cargo global `DIRETORIA`;
- o cargo do clube escolhido.

O painel privado nunca será publicado como mensagem comum no canal compartilhado.

#### RF-CON-004 — Decisão

O painel terá `APROVAR` e `REPROVAR`.

Cada um dos três diretores terá direito a um voto. A decisão será encerrada assim que alcançar:

- 2 votos em `APROVAR`; ou
- 2 votos em `REPROVAR`.

Depois do encerramento, o painel será bloqueado e não aceitará novos votos.

Como exceção, se o clube estiver em `LIDERANÇA IRREGULAR` e possuir somente dois diretores, ambos deverão votar da mesma forma para encerrar a candidatura. Um único voto nunca será suficiente.

#### RF-CON-005 — Contrato

Após aprovação, o jogador recebe:

- `ASSINAR CONTRATO`;
- `CANCELAR CONTRATO`.

O jogador terá 24 horas, contadas a partir da aprovação, para escolher uma das opções.

Ao assinar:

- se ainda estiver sem clube, recebe o cargo e é registrado no clube escolhido;
- se estiver em outro clube, perde o vínculo e o cargo do clube de origem e, na mesma operação lógica, recebe o vínculo e o cargo do clube de destino;
- perde qualquer cargo anterior entre `Goleiro`, `Defensor`, `Meio-campista` e `Atacante` e recebe exclusivamente a posição escolhida na candidatura;
- recebe a mensagem de boas-vindas;
- o post é excluído após 2 minutos.

A escolha da posição continuará obrigatória no contrato e será aplicada no momento da assinatura. Ela não criará período de bloqueio: depois da conclusão, o jogador poderá alterá-la pelo painel previsto em `RF-JOG-004`, desde que não esteja em uma partida ativa.

A transferência nunca poderá deixar o jogador vinculado simultaneamente a dois clubes. Se a troca não puder ser concluída integralmente, o vínculo original deverá ser preservado e a falha deverá ser enviada para tratamento administrativo.

Se o jogador for o fundador do clube de origem, antes da assinatura ele deverá:

1. indicar um membro ativo como novo fundador;
2. garantir a ocupação de sua vaga na Diretoria;
3. obter a aceitação dos indicados.

O novo fundador sempre receberá `FUNDADOR` e `DIRETORIA`. Se ainda não for diretor, ele próprio ocupará a vaga deixada pelo fundador anterior. Se já for um dos diretores, deverá ser indicado também outro membro ativo que ainda não pertença à Diretoria, preservando o total de três diretores distintos.

Ao concluir a transferência, o antigo fundador perde `FUNDADOR`, `DIRETORIA` e o cargo do clube de origem.

Se o jogador for diretor, mas não fundador, o fundador deverá indicar um membro ativo para a vaga, e esse membro deverá aceitar antes que o contrato com o novo clube possa ser assinado. Ao concluir a transferência, o diretor anterior perde `DIRETORIA` e o cargo do clube de origem.

O clube de origem não aprova nem pode vetar a transferência. Ele será notificado depois que a troca for concluída.

Ao cancelar:

- a Diretoria é notificada;
- o jogador é notificado no post;
- o post é excluído após 2 minutos.

Se o jogador não responder dentro das 24 horas, a contratação será cancelada automaticamente, o jogador e a Diretoria serão notificados e o post será excluído após 2 minutos.

Se uma DM individual falhar, o fluxo continuará e o aviso será publicado no post ou na thread privada correspondente, no idioma do destinatário e sem expor informações fora do ambiente já autorizado.

### 4.6 Partidas 5v5 e 6v6

#### RF-PAR-001 — Criação

Uma partida é iniciada por post no fórum `ORGANIZAR PARTIDA` com o título exato `/partida`, desconsiderando espaços externos e diferenças entre maiúsculas e minúsculas.

O criador escolhe:

- tamanho: 5v5 ou 6v6;
- modo: `MIX` ou `NORMAL`.

O criador será inscrito automaticamente como participante, ocupará uma das vagas e deverá concluir o mesmo check-in exigido dos demais jogadores.

Cada partida recebe um identificador crescente `QUEUE#XXX`.

O SOPO não imporá um limite próprio de filas ou partidas simultâneas. Novas partidas poderão ser criadas enquanto os recursos necessários estiverem disponíveis no Discord; a impossibilidade de criar os canais temporários seguirá o modo de contingência definido em `RF-PAR-006`.

#### RF-PAR-002 — Entrada e goleiros

- 5v5 exige 10 participantes.
- 6v6 exige 12 participantes.
- qualquer participante poderá escolher uma das duas vagas de goleiro, independentemente de seu cargo de posição;
- a partida exige exatamente duas vagas de goleiro ocupadas, e o matchmaking não avançará antes disso;
- a formação das equipes deverá manter exatamente um goleiro escolhido em cada lado;
- participantes de uma partida ativa não podem entrar em outra fila.

#### RF-PAR-003 — Prazo da fila

Se a fila não completar em 5 minutos, ela é cancelada e o post é excluído.

Antes do preenchimento, um participante que não seja o criador poderá usar `SAIR DA FILA`. Sua vaga será reaberta, mas o prazo original de 5 minutos continuará correndo sem reinício ou prorrogação.

Se o criador sair antes do preenchimento, toda a fila será cancelada imediatamente, todos os participantes serão liberados e o post será excluído. A função de host não será transferida.

#### RF-PAR-004 — Check-in

Quando a fila completa:

1. o bot publica uma confirmação de presença;
2. todos os participantes precisam confirmar;
3. após 3 minutos, os ausentes recebem um aviso;
4. é concedido um prazo final de 2 minutos;
5. sem confirmação total, a fila é cancelada e o post é excluído.

Se o criador da fila não confirmar dentro desses prazos, toda a fila será cancelada, mesmo que os demais tenham confirmado. O host não será transferido, e todos os participantes serão liberados.

Cada participante que não confirmar o check-in até o encerramento do prazo perderá `10 MMR` e ficará impedido de entrar ou criar outra fila durante 10 minutos, contados do cancelamento. Participantes que confirmaram não receberão essa penalidade.

#### RF-PAR-005 — Formação dos times

No modo `MIX`:

- o bot distribui os jogadores aleatoriamente;
- os goleiros ficam obrigatoriamente em equipes opostas.

No modo `NORMAL`:

- os jogadores escolhem a equipe por botões;
- cada equipe deve respeitar a capacidade da modalidade;
- os goleiros também precisam ficar em equipes opostas.

Enquanto ainda houver vaga em qualquer uma das equipes, o jogador poderá trocar sua escolha de lado. Quando as duas equipes atingirem a capacidade e mantiverem exatamente um goleiro escolhido em cada lado, a formação será bloqueada e nenhuma troca posterior será aceita.

#### RF-PAR-006 — Canais privados das equipes

Depois que todos concluírem o check-in e as equipes forem formadas definitivamente, o bot criará dois canais de **voz** temporários vinculados ao identificador `QUEUE#XXX`, um para cada equipe (ajuste do projeto na 1.13.0: cada time conversa por voz durante a partida; o chat de texto integrado do canal de voz é usado para a mensagem de apresentação).

Os canais serão criados dentro da categoria fixa `PARTIDAS EM ANDAMENTO`.

O bot configurará as permissões de forma que:

- cada participante visualize e escreva somente no canal de sua própria equipe;
- nenhum participante receba acesso ao canal adversário;
- o bot mantenha acesso aos dois canais para administrar o ciclo da partida;
- membros com `ADMIN` ou `ORGANIZADOR` possam visualizar e moderar os dois canais.

Os dois canais serão excluídos imediatamente quando o resultado for concluído ou quando a fila ou partida for cancelada. A criação, a configuração de permissões e a exclusão deverão ser registradas na auditoria.

Se o bot não conseguir criar ou configurar corretamente os dois canais, removerá qualquer canal parcial que tenha sido criado e continuará a partida somente pelo post original. A falha será informada aos participantes, a `ADMIN` e a `ORGANIZADOR`, sem cancelamento nem penalidade.

Antes da exclusão normal dos canais, o bot arquivará suas mensagens em uma transcrição acessível somente a `ADMIN` e `ORGANIZADOR`. A transcrição incluirá o texto das mensagens e, para cada anexo, somente metadados como nome, tipo, tamanho e referência original; o arquivo anexado não será copiado nem armazenado pelo SOPO.

Os participantes serão informados dessa retenção no início dos canais. A transcrição será eliminada automaticamente após 7 dias corridos; os metadados técnicos de criação, permissões e exclusão permanecerão na auditoria.

#### RF-PAR-007 — Sala

Após a formação, o bot gera:

- nome `Partida <NORMAL|MIX> <QUEUE#XXX>`;
- senha aleatória de exatamente duas letras minúsculas de `a` a `z`;
- o criador da fila como host da sala.

O host não será sorteado nem transferido automaticamente: enquanto a partida continuar válida, essa responsabilidade permanecerá com o criador da fila. Na versão 1.0, o SOPO somente gerará e divulgará o nome, a senha e o host. Ele não criará a sala em um jogo externo. A implementação deverá manter um ponto de extensão para uma possível integração futura, sem tornar essa integração parte do escopo inicial.

O nome da sala, a senha e a identificação do host serão publicados somente no post original em que a fila foi criada e organizada. Essas informações não serão duplicadas nos canais das equipes nem enviadas por DM.

#### RF-PAR-008 — Prontidão, duração e abertura da votação

Depois que o bot publicar os dados da sala, todos os participantes deverão pressionar `PRONTO` no post original. O host não possuirá um botão separado para iniciar a partida.

O prazo para a confirmação completa será de 2 minutos. Se qualquer participante não confirmar dentro desse período, a partida será cancelada automaticamente, os jogadores serão liberados e os dois canais temporários serão excluídos.

Cada participante que não pressionar `PRONTO` dentro do prazo perderá `10 MMR` e ficará impedido de entrar ou criar outra fila durante 10 minutos, contados do cancelamento. Quem tiver confirmado não receberá essa penalidade.

Quando todos confirmarem, o bot registrará o instante oficial de início. Cada partida comum terá duração programada de 10 minutos. Cinco minutos após esse início, o bot abrirá automaticamente o painel de votação do resultado no post original.

#### RF-PAR-009 — Resultado

Os participantes escolhem entre os dois times vencedores. A partida termina quando mais da metade de todos os participantes seleciona o mesmo vencedor.

Depois que o painel abrir no quinto minuto, a maioria poderá concluir o resultado imediatamente, mesmo que os 10 minutos programados ainda não tenham terminado. Nesse caso, a partida será considerada encerrada pelo SOPO e os canais temporários serão excluídos conforme `RF-PAR-006`.

Antes de uma equipe atingir a maioria, cada participante poderá alterar seu voto sem limite. O painel mostrará em tempo real o nome de cada votante, sua escolha atual e os totais das duas equipes. Cada alteração ficará na auditoria. Assim que a maioria for atingida, o painel será bloqueado e nenhuma mudança posterior será aceita.

O painel de votação ficará aberto por 15 minutos, contados de sua publicação. A maioria necessária será:

- 6 votos iguais em partidas 5v5;
- 7 votos iguais em partidas 6v6.

Ao atingir a maioria, o resultado será concluído imediatamente e o MMR será aplicado. Se o prazo terminar sem maioria, todos os participantes perderão `30 MMR` como penalidade fixa pelo não cumprimento da votação, a partida será encerrada e eles serão liberados para outras filas.

Um `ADMIN` poderá corrigir posteriormente tanto um resultado decidido por maioria quanto uma partida encerrada sem maioria. A correção exigirá justificativa, ficará registrada na auditoria e deverá reverter integralmente o lançamento de MMR anterior antes de aplicar o resultado corrigido.

Participantes não terão botão ou fluxo próprio de contestação. A revisão de resultados será exclusiva de `ADMIN`, por meio do painel administrativo e dos alertas automáticos.

#### RF-PAR-010 — MMR da partida

- vencedores ganham um valor aleatório entre 20 e 25;
- perdedores perdem um valor aleatório entre 20 e 25.

O valor será sorteado uma única vez por partida. Todos os vencedores recebem exatamente o mesmo valor e todos os perdedores têm a mesma dedução nominal. A operação será de soma zero somente quando todos os derrotados possuírem saldo suficiente; como o MMR não pode ficar abaixo de zero, o piso poderá tornar a variação líquida positiva.

Penalidades por ausência de maioria são lançamentos separados do resultado normal, possuem valor fixo de `-30 MMR` por participante e respeitam o MMR mínimo de zero.

As penalidades por ausência no check-in ou na confirmação `PRONTO` também serão lançamentos separados, de `-10 MMR` por participante ausente, e respeitarão o MMR mínimo de zero.

A penalidade de ausência e o bloqueio de 10 minutos serão definitivos. Nenhum cargo, incluindo `ADMIN`, `ORGANIZADOR` ou proprietário, possuirá um fluxo de correção manual para esses dois efeitos.

#### RF-PAR-011 — Integridade e combinação de resultados

O SOPO manterá dados de auditoria e executará verificações automáticas para sinalizar padrões suspeitos nas filas comuns, incluindo:

- repetição anormal das mesmas escalações ou adversários;
- votos coordenados ou concentrados em intervalo incomum;
- duração incompatível com uma partida real;
- frequência anormal de correções administrativas;
- sequências de resultados estatisticamente atípicas entre os mesmos participantes.

Os critérios serão indicadores de risco, não prova automática de infração. Quando uma partida for sinalizada antes da aplicação do resultado:

1. o estado muda para `EM ANÁLISE`;
2. os participantes são liberados para entrar em outras filas;
3. qualquer ganho, perda ou penalidade de MMR fica retido;
4. um `ADMIN` revisa o histórico e escolhe confirmar o resultado, corrigi-lo ou cancelar a partida;
5. a decisão exige motivo e fica na auditoria.

Se o padrão suspeito for descoberto somente depois da aplicação do MMR, será utilizado o fluxo administrativo de correção já definido. Uma sinalização automática prevalece sobre a aplicação imediata da penalidade por ausência de maioria até que o `ADMIN` conclua a análise.

#### RF-PAR-012 — Reinício do bot

O estado terminal de resultados já concluídos permanecerá preservado. Entretanto, quando o bot iniciar, qualquer fila ou partida comum que ainda estiver em estado não terminal será cancelada, independentemente da etapa em que se encontrava.

Esse cancelamento deverá:

- liberar todos os jogadores para novas filas;
- não aplicar perda de MMR nem bloqueio por ausência;
- remover os canais temporários existentes, arquivando a transcrição quando tecnicamente possível;
- bloquear componentes antigos do post e informar aos participantes que o cancelamento ocorreu por reinício do serviço;
- registrar a ocorrência na auditoria.

### 4.7 Campeonatos

> **Status 1.14.0 — CONSTRUÍDO.** Todo o RF-CAM foi implementado como módulo interativo: painel do
> organizador no Discord (canal `championship`), inscrição pelo fundador, aprovação/congelamento na
> 8ª, sorteio da chave, canal só-de-fundadores, definição de horários com validação de intervalo,
> publicação, escalação titulares/reservas, check-in com confirmação de presença, sala `STRIKERS
> CLUB` com senha de duas letras, registro de resultado pelos dois clubes com estado `RESULTADO
> DIVERGENTE`, avanço da chave, pontuação (+1 vitória, +3 título, +40/−20 de MMR), W.O., correção
> auditada e retomada por reinício. Refinamentos desta conversa incorporados: **um campeonato por
> idioma** de cada vez; placar ao vivo no canal de campeonato marcando **`@CAMP`** (nunca @everyone),
> com opt-in do cargo `CAMP`; **canal só dos fundadores dos clubes escolhidos**; e app web de leitura
> ao vivo (`GET /api/championships`). Detalhes em `docs/PAINEL_CAMPEONATO_ESPEC.md` e roteiro de
> teste em `docs/CONFIGURAR_DISCORD.md`.

#### RF-CAM-001 — Administração

O proprietário do servidor poderá conceder e remover o cargo global `ORGANIZADOR`. O proprietário e os membros que possuírem esse cargo terão duas interfaces de administração já na versão 1.0:

- painel interativo dentro do Discord;
- aplicação web externa autenticada pelo Discord.

Possuir apenas `ADMIN` não concederá acesso aos controles de campeonato. As duas interfaces deverão operar sobre o mesmo backend e o mesmo banco de dados, validar o cargo `ORGANIZADOR` e registrar em auditoria quem realizou cada ação, evitando divergência entre ações realizadas no Discord e na web.

#### RF-CAM-002 — Inscrições e participantes

Cada campeonato terá exatamente oito clubes aprovados. Somente o fundador poderá inscrever o próprio clube. Para validar a inscrição, o bot deverá confirmar simultaneamente que o usuário:

- possui `FUNDADOR`;
- possui o cargo do clube inscrito;
- consta no banco como fundador atual desse clube;
- representa um clube ativo e sem período de regularização;
- representa um clube com pelo menos cinco membros para campeonato 5v5 ou pelo menos seis membros para campeonato 6v6.

A inscrição ficará pendente até que um membro com `ORGANIZADOR` escolha `APROVAR` ou `REPROVAR`. Somente inscrições aprovadas ocuparão vagas. Ao reprovar, o `ORGANIZADOR` poderá informar um motivo, mas o preenchimento será opcional. Se houver justificativa, ela será enviada ao fundador no idioma correspondente e ficará na auditoria; sem justificativa, o bot enviará uma mensagem genérica de reprovação.

Assim que a oitava inscrição for aprovada, o campeonato ficará com as inscrições permanentemente congeladas: os controles de nova inscrição serão desativados e nenhum outro clube poderá ser adicionado, mesmo se um clube aprovado desistir antes do primeiro jogo. Solicitações ainda pendentes serão encerradas como `VAGAS PREENCHIDAS`.

O fundador ou qualquer diretor do clube poderá solicitar a desistência daquele campeonato. A ação terá confirmação explícita, não dissolverá o clube e ficará pendente até a decisão de um `ORGANIZADOR`. Se for reprovada, o clube continuará inscrito; se for aprovada, a inscrição ficará `DESISTENTE`, não poderá ser restaurada nem substituída, e a vaga correspondente será tratada pelas regras de W.O.

#### RF-CAM-003 — Estrutura dos confrontos

O campeonato acontecerá em dois dias e terá sete partidas. Os oito clubes serão separados em dois lados da chave, com quatro clubes em cada lado:

- Dia 1: duas partidas iniciais do lado A e uma partida entre os dois vencedores, definindo o primeiro finalista;
- Dia 2: duas partidas iniciais do lado B e uma partida entre os dois vencedores, definindo o segundo finalista;
- ainda no Dia 2: a quarta partida será a grande final entre os dois finalistas.

O `ORGANIZADOR` definirá a distribuição inicial dos clubes nos dois lados da chave, os confrontos e os horários, depois de conversar com os fundadores no canal `FUNDADORES`. Se já existir uma inscrição `DESISTENTE` antes da montagem, a posição vazia será incluída em um sorteio auditável junto às posições dos clubes ativos, sem escolha manual de quem receberá o W.O. O registro inicial de placar e vencedor seguirá `RF-CAM-011`, e o `ORGANIZADOR` resolverá divergências ou correções.

#### RF-CAM-004 — Comunicação

O bot envia mensagens predefinidas ao canal de campeonato, variando:

- nomes dos clubes;
- placar;
- etapa e identificação do jogo na chave.

As mensagens marcam o cargo `CAMP`.

#### RF-CAM-005 — Pontuação

Cada clube vencedor recebe os Pontos de Clube definidos no ranque mensal.

Em toda partida efetivamente disputada:

- titulares e reservas elegíveis do clube vencedor recebem `+40 MMR`;
- titulares e reservas elegíveis do clube derrotado perdem `20 MMR`;
- o MMR individual nunca fica abaixo de zero.

O resultado será aplicado por vitória, inclusive nas decisões por gol de ouro ou pênaltis. Para o MMR, são elegíveis todos os titulares que concluíram o check-in e os reservas que confirmaram presença. Esse modelo não é de soma zero: cada partida de campeonato poderá aumentar o total de MMR do servidor.

Em caso de W.O., o adversário avança, recebe `+1` Ponto de Clube e nenhum jogador ganha ou perde MMR. Resultados disputados antes do W.O. permanecem válidos.

#### RF-CAM-006 — Sala do jogo

Para cada confronto, o responsável poderá gerar:

- nome da sala `STRIKERS CLUB`;
- senha aleatória de exatamente duas letras minúsculas de `a` a `z`.

Essas informações devem ser enviadas apenas aos canais de texto dos dois clubes envolvidos.

#### RF-CAM-007 — Calendário e W.O.

As sete partidas deverão acontecer em dois dias, considerados no Horário de Brasília (`America/Sao_Paulo`): três no primeiro dia e quatro no segundo. Cada confronto terá um horário próprio, negociado conforme a disponibilidade dos clubes; não será exigido que todos os participantes do campeonato permaneçam online simultaneamente.

Somente os jogadores escalados para o confronto atual precisarão realizar check-in e permanecer online. Uma partida que dependa do resultado de outra só poderá começar depois que seus dois clubes classificados forem conhecidos e os jogos anteriores estiverem encerrados.

Quando um clube avançar e precisar jogar novamente no mesmo dia, deverá existir um intervalo mínimo de 10 minutos entre o encerramento completo da partida anterior — incluindo prorrogação e pênaltis — e o início do próximo check-in. O painel impedirá a publicação de uma programação que viole esse intervalo em qualquer caminho possível da chave.

O campeonato não aguardará o prazo de cinco dias de regularização de um clube. No horário marcado, os titulares terão 5 minutos para concluir o check-in. Durante essa tolerância, o fundador ou um diretor poderá substituir um titular ausente por um dos reservas já registrados; o substituto deverá confirmar antes do mesmo prazo terminar.

Se um clube não completar a escalação exigida, ficar incapaz de disputar a partida ou for dissolvido durante a competição, perderá por W.O.; o adversário avançará automaticamente. Se os dois clubes falharem no check-in, ambos serão eliminados e ninguém receberá ponto pela partida não realizada. Quando existir um adversário aguardando na fase seguinte, ele avançará por W.O. e receberá o `+1` correspondente. Se os dois clubes falharem na grande final, não haverá campeão, ninguém receberá o ponto da final nem o bônus de `+3`, e os resultados anteriores permanecerão válidos.

#### RF-CAM-008 — Duração das partidas

Cada confronto será disputado em:

1. primeiro tempo de 10 minutos;
2. intervalo de 5 minutos;
3. segundo tempo de 10 minutos.

O placar final regulamentar será a soma dos gols dos dois tempos. Cada partida terá, portanto, 20 minutos jogados e 25 minutos regulamentares incluindo o intervalo. Com a possível prorrogação de gol de ouro, o bloco normal poderá chegar a 30 minutos antes de uma eventual disputa de pênaltis.

Se o placar agregado estiver empatado, a partida entrará em uma prorrogação de no máximo 5 minutos com gol de ouro: o primeiro clube que marcar vencerá imediatamente o confronto. Se ninguém marcar nesse período, a decisão seguirá para os pênaltis.

#### RF-CAM-009 — Definição dos confrontos e horários

Depois que as oito inscrições forem aprovadas e congeladas:

1. o `ORGANIZADOR` abrirá a fase de programação;
2. os horários e confrontos serão conversados com os fundadores dos clubes no canal `FUNDADORES`;
3. o `ORGANIZADOR` registrará no painel os dois clubes, o dia e o horário de início de cada partida;
4. cada fundador confirmará pelo bot o primeiro jogo e todos os horários futuros em que seu clube poderá jogar caso avance;
5. a chave oficial somente poderá ser publicada quando as sete partidas previstas possuírem sua posição e seus horários configurados e confirmados.

Toda a programação deverá ser publicada com pelo menos 48 horas de antecedência do início do campeonato. Os horários oficiais serão informados no Horário de Brasília. No banco, serão armazenados como instantes completos e exibidos com timestamp do Discord, usando o fuso `America/Sao_Paulo`.

Antes da publicação, os oito fundadores deverão ter aceitado todos os horários possíveis de sua trajetória na chave, inclusive a possível final. Dessa forma, os participantes que avançarem já terão confirmado os jogos futuros, mesmo que o adversário ainda não seja conhecido.

Depois da publicação oficial, confrontos, dias e horários serão imutáveis por decisão humana. A única exceção será um atraso causado pela partida anterior da qual o confronto dependa: nesse caso, o próximo check-in será deslocado automaticamente para 10 minutos após o encerramento real. O ajuste será propagado aos confrontos posteriores afetados, atualizará os timestamps, notificará clubes e fundadores envolvidos e ficará registrado na auditoria. Se um clube não comparecer ao horário vigente, será aplicada a regra de W.O.

#### RF-CAM-010 — Modalidade e alterações de elenco

Ao criar o campeonato, o `ORGANIZADOR` escolherá uma única modalidade, 5v5 ou 6v6, válida para as sete partidas.

O campeonato não exigirá composição por posições nem cargo de goleiro. Qualquer escalação de cinco ou seis membros elegíveis do clube, conforme a modalidade, será aceita.

Contratações e transferências envolvendo os clubes inscritos permanecerão permitidas durante todo o campeonato, inclusive entre os dois dias. Não haverá bloqueio global de elenco. Para preservar uma partida já iniciada, a escalação confirmada no check-in daquele confronto será mantida até seu encerramento, mesmo que algum vínculo de clube mude durante o jogo.

Para cada confronto, o fundador registrará:

- 5 titulares no modo 5v5 ou 6 titulares no modo 6v6;
- até 3 reservas.

O fundador ou qualquer membro que possua simultaneamente `DIRETORIA` e o cargo do clube poderá criar ou alterar a escalação até o instante em que o check-in for aberto no horário marcado. A última versão salva antes da abertura será bloqueada como escalação oficial inicial, e todas as alterações ficarão na auditoria. Durante os 5 minutos de check-in, somente será permitida a troca de um titular ausente por um reserva previamente registrado.

Somente a ausência de confirmação dos titulares afetará a conclusão obrigatória do check-in. Os reservas terão uma confirmação opcional de presença no mesmo período de 5 minutos; deixar de confirmar não causará W.O., mas o reserva não poderá entrar no segundo tempo nem receberá ganho ou perda de MMR naquela partida.

Durante o intervalo de 5 minutos, o fundador ou um diretor poderá reorganizar livremente a escalação do segundo tempo entre os titulares e os reservas que confirmaram presença, sem limite numérico de substituições ou reentradas. A equipe deverá continuar com exatamente 5 ou 6 jogadores, conforme a modalidade, e nenhuma substituição será aceita fora do intervalo.

O proprietário do servidor ou um membro com `ORGANIZADOR` poderá corrigir posteriormente placar ou vencedor. A correção exigirá justificativa e deverá, em uma única operação auditada, reverter os Pontos de Clube, bônus de título e lançamentos de MMR anteriores antes de aplicar os novos efeitos.

Se a correção ocorrer antes do check-in do confronto dependente, a chave será atualizada e o vencedor correto ocupará o horário já confirmado. Depois que o check-in de qualquer confronto dependente começar, a progressão ficará congelada: a correção ajustará placar, MMR, Pontos de Clube e estatísticas, mas não substituirá os clubes que já avançaram.

Se um jogador for transferido depois de já ter atuado por um clube no campeonato, o `ORGANIZADOR` decidirá se ele poderá defender o novo clube na mesma competição. A decisão deverá ocorrer antes do check-in da próxima partida e ficará registrada na auditoria. Enquanto não houver decisão, o jogador ficará inelegível para atuar pelo novo clube naquele campeonato. Se ainda não tiver disputado nenhuma partida, poderá representar normalmente o clube ao qual estiver vinculado no momento do check-in.

#### RF-CAM-011 — Registro inicial do resultado

Depois de uma partida disputada, um fundador ou diretor de cada clube registrará no painel:

- o placar agregado;
- o clube vencedor;
- se a decisão ocorreu no tempo regulamentar, no gol de ouro ou nos pênaltis.

Será aceita uma submissão oficial por clube. Quando os dois registros coincidirem, o resultado será concluído automaticamente, a chave será atualizada e os Pontos de Clube e MMR serão aplicados.

Se houver divergência, a partida ficará em `RESULTADO DIVERGENTE`, sem aplicar pontuação, MMR ou avanço na chave. Um `ORGANIZADOR` analisará as duas submissões e registrará o resultado correto; sua decisão ficará na auditoria e utilizará o mesmo fluxo de aplicação ou correção definido para o campeonato.

#### RF-CAM-012 — Reinício do bot durante campeonato

Ao reiniciar, o bot preservará todos os dados do campeonato, mas qualquer competição ainda não concluída entrará no estado `PAUSADO POR REINÍCIO`. Check-ins, prazos e efeitos automáticos do campeonato não continuarão até uma decisão. O proprietário e `ORGANIZADOR` receberão duas opções:

- `CONTINUAR`;
- `CANCELAR CAMPEONATO`.

Ao continuar, o campeonato retomará a partir do estado persistido. O bot calculará o período em que ficou indisponível e acrescentará exatamente essa duração a todos os horários, check-ins e prazos ainda não concluídos do campeonato, inclusive aos temporizadores de uma partida que estava em andamento.

O deslocamento será automático, preservará os intervalos relativos da programação e não exigirá nova confirmação dos fundadores. Os novos timestamps serão publicados, os clubes afetados serão notificados e o ajuste ficará na auditoria como exceção técnica à imutabilidade do calendário.

Ao cancelar:

- resultados já concluídos permanecerão válidos;
- Pontos de Clube e MMR obtidos nessas partidas serão preservados ou aplicados, se a conclusão já estava registrada de forma consistente;
- partidas ativas, pendentes ou ainda não iniciadas serão canceladas sem Pontos de Clube e sem MMR;
- não haverá campeão nem bônus de título de `+3`;
- o cancelamento será auditado e comunicado em uma única mensagem bilíngue ao público `CAMP`.

### 4.8 Idiomas e localização

#### RF-IDI-001 — Idioma das interações

O SOPO terá suporte obrigatório a português e espanhol. As respostas individuais a comandos, botões, seletores e formulários deverão usar o idioma indicado pelo cargo de idioma do membro que iniciou a interação:

- cargo `PORTUGUÊS`: resposta em português;
- cargo `ESPANHOL`: resposta em espanhol.

Mensagens diretas e avisos destinados a um único jogador seguirão a mesma preferência. Se o membro não possuir cargo de idioma ou possuir simultaneamente `PORTUGUÊS` e `ESPANHOL`, o bot responderá em português.

#### RF-IDI-002 — Catálogo de traduções

Textos de mensagens, embeds, validações, botões, seletores, formulários e notificações não poderão ficar espalhados diretamente pelo código. A implementação usará um catálogo centralizado de traduções, permitindo manter as versões em português e espanhol equivalentes.

#### RF-IDI-003 — Comunicação de campeonatos

Toda mensagem destinada ao público `CAMP` será publicada como uma única mensagem bilíngue. O mesmo embed conterá a versão em português e a versão em espanhol e mencionará o cargo `CAMP` somente uma vez.

## 5. Adaptações obrigatórias à plataforma Discord

### 5.1 Palavra-chave no título não é Slash Command

Um comando digitado no título de um post não é executado como Slash Command. O SOPO poderá exigir títulos como `/criar-clube`, mas isso será validado como texto no evento de criação da thread. Slash Commands verdadeiros são interações registradas pelo aplicativo e podem ter permissão por canal. Consulte a [documentação de Application Commands](https://docs.discord.com/developers/interactions/application-commands).

### 5.2 Privacidade de posts de fórum

Posts de fórum são threads públicas. Threads privadas existem em canais de texto, não em canais de fórum. Portanto:

- o bot pode excluir mensagens de pessoas não autorizadas no post;
- o bot não consegue tornar um post de fórum visível apenas ao autor e à Diretoria;
- dados realmente privados precisam ficar em canal privado do clube ou em thread privada criada em canal de texto.

Referência: [Channels Resource — tipos de thread](https://docs.discord.com/developers/resources/channel).

### 5.3 Painel de contratação em canal compartilhado

O Discord não possui visibilidade por mensagem para um conjunto de cargos. Uma mensagem normal em `CONTRATAÇÃO` será visível para todos que enxergam o canal. Uma resposta efêmera é visível somente ao usuário que acionou a interação, não a todos os diretores de um clube.

Decisão adotada: `CONTRATAÇÃO` será um canal de texto e cada candidatura terá uma thread privada. Somente os diretores do clube escolhido serão convidados para visualizar e operar o painel. O canal compartilhado não exibirá uma cópia pública dos dados da candidatura.

Referências: [permissões de canal](https://docs.discord.com/developers/topics/permissions) e [respostas efêmeras](https://docs.discord.com/developers/interactions/receiving-and-responding).

### 5.4 Idioma em mensagens compartilhadas

O conteúdo de uma mensagem pública do Discord é igual para todos que a visualizam. Por isso, respostas individuais e efêmeras seguirão o cargo de quem interagiu, enquanto uma resposta pública iniciada por comando permanecerá no idioma de quem executou o comando. Respostas privadas posteriores aos demais usuários continuarão localizadas individualmente. As mensagens `CAMP` são a exceção: serão sempre bilíngues no mesmo embed.

Referência: [Interactions — respostas e mensagens](https://docs.discord.com/developers/interactions/receiving-and-responding).

### 5.5 Formulários e seletores

O Discord atualmente permite User Select, Role Select, String Select e campos de texto em modais. Portanto, os quatro jogadores e os dois diretores podem ser escolhidos sem digitar IDs manualmente. Referência: [Component Reference](https://docs.discord.com/developers/components/reference).

### 5.6 Exclusão da categoria

Excluir uma categoria não exclui seus canais filhos; eles ficam sem categoria. Para dissolver corretamente um clube, o SOPO precisa excluir primeiro o canal de texto e o canal de voz, depois a categoria. A exclusão de canais é irreversível. Referência: [Delete/Close Channel](https://docs.discord.com/developers/resources/channel#deleteclose-channel).

### 5.7 Resposta às interações

Botões, seletores, comandos e modais exigem resposta inicial em até 3 segundos. Operações demoradas, como criar cargo, categoria e canais, deverão usar confirmação adiada e processamento seguro. Referência: [Receiving and Responding to Interactions](https://docs.discord.com/developers/interactions/receiving-and-responding).

### 5.8 Painel web externo

O painel externo foi confirmado para a versão 1.0, em conjunto com o painel no Discord. Isso exige interface web, backend compartilhado, autenticação Discord OAuth2, sessões, autorização do proprietário e hospedagem. Referência: [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2).

### 5.9 Limites da API

Os limites de requisição do Discord são dinâmicos e não deverão ser fixados manualmente no código. A aplicação deverá respeitar os cabeçalhos e tempos de nova tentativa retornados pela API, serializar operações sensíveis quando necessário e manter idempotência durante repetições. Referência: [Discord Rate Limits](https://docs.discord.com/developers/topics/rate-limits).

## 6. Requisitos transversais consolidados

Estes itens não estavam detalhados no arquivo, mas são necessários para o sistema não perder ou duplicar dados:

- persistir filas, solicitações, clubes, resultados, campeonatos e temporizadores;
- impedir duas decisões sobre a mesma solicitação;
- impedir clique duplicado e pontuação duplicada;
- manter registro de auditoria para aprovações, dissoluções e resultados;
- tratar estados não concluídos após reinicialização conforme cada módulo: cancelar filas comuns sem penalidade e pausar campeonatos para decisão de `ORGANIZADOR`;
- usar Horário de Brasília, representado pelo fuso `America/Sao_Paulo`, para datas, partidas e encerramentos mensais;
- quando uma DM falhar, manter a operação e usar o post ou thread de origem como canal alternativo autorizado;
- validar a hierarquia do cargo do bot antes de criar, conceder ou excluir cargos;
- validar nomes duplicados de clube;
- limitar cada jogador a um clube e uma fila ativa;
- manter o contador `QUEUE#XXX` persistente e sem reutilizar números;
- registrar quem executou cada ação administrativa;
- não depender de licença, assinatura ou serviço pago para desenvolver, testar ou colocar a v1.0 em funcionamento;
- priorizar ferramentas gratuitas com boa documentação, uso simples e baixo consumo de recursos;
- manter componentes externos substituíveis, pois limites de planos gratuitos podem mudar.

## 7. Registro de decisões

### 7.1 Decisões de arquitetura

| ID | Decisão | Status |
|---|---|---|
| DA-01 | Interface dos campeonatos | **Decidido:** painel no Discord e painel web externo desde a v1.0. |
| DA-02 | Tecnologia e banco de dados | **Decidido:** Node.js, JavaScript, discord.js e PostgreSQL. |
| DA-03 | Escopo de servidores | **Decidido:** a v1.0 funcionará exclusivamente no servidor Strikers Club. |
| DA-04 | Política de dissolução | **Decidido:** excluir recursos ativos e preservar estatísticas com identificação anônima `CLUBE DISSOLVIDO`. |
| DA-05 | Onde ficará o painel privado de contratação? | **Decidido:** thread privada no canal de texto `CONTRATAÇÃO`, visível aos diretores do clube escolhido. |
| DA-06 | O bot só gera nome/senha ou integra com uma API do jogo? | **Decidido:** na v1.0, apenas gera e divulga; integração com jogo fica como extensão futura. |
| DA-07 | Idiomas do sistema | **Decidido:** português e espanhol, escolhidos por cargo nas interações individuais; mensagens `CAMP` terão as duas versões. |
| DA-08 | Política de custos | **Decidido:** nenhuma ferramenta paga será obrigatória; a v1.0 deverá funcionar somente com software livre/gratuito e planos gratuitos. |
| DA-09 | Experiência de desenvolvimento | **Decidido:** a estrutura, os comandos e a documentação serão pensados para uma pessoa com conhecimentos básicos de programação e lógica. |

### 7.2 Decisões de regras de negócio

| ID | Decisão registrada |
|---|---|
| RN-01 | **Decidido:** MMR inicial de `500`. |
| RN-02 | **Decidido:** Amador `0–799`, Base `800–1199`, Profissional `1200–1599` e Alto Rendimento `1600+`. |
| RN-03 | **Decidido:** “Score Mundial” contém somente jogadores do servidor Strikers Club. |
| RN-04 | **Decidido:** um único valor entre 20 e 25 é sorteado por partida e aplicado igualmente aos dois times. |
| RN-05 | **Decidido:** sem maioria, todos recebem penalidade de MMR; um `ADMIN` pode corrigir posteriormente com justificativa e auditoria. |
| RN-06 | **Decidido:** Liga D é a liga mais baixa. |
| RN-07 | **Decidido:** todo clube novo começa na Liga D. |
| RN-08 | **Decidido:** títulos, vitórias, saldo de gols, gols marcados e sorteio auditável, nesta ordem. |
| RN-09 | **Decidido:** o campeão recebe bônus adicional de `+3`, além dos pontos de suas vitórias. |
| RN-10 | **Decidido:** fundador e os dois selecionados recebem `DIRETORIA`. |
| RN-11 | **Decidido:** maioria da Diretoria; 2 aprovações ou 2 rejeições encerram a votação. |
| RN-12 | **Decidido:** 24 horas após a aprovação; depois disso, cancelamento automático. |
| RN-13 | **Decidido:** o jogador pode se candidatar; ao assinar, troca o clube anterior pelo novo sem vínculo simultâneo. |
| RN-14 | **Decidido:** uma posição por candidatura: Goleiro, Defensor, Meio-campista ou Atacante. |
| RN-15 | **Decidido:** 15 minutos; maioria de 6 votos no 5v5 e 7 votos no 6v6. |
| RN-16 | **Decidido:** mata-mata de sete partidas em dois dias, com quatro clubes em cada lado da chave. |
| RN-17 | **Decidido:** proprietário e cargo específico `ORGANIZADOR` operam os campeonatos; `ADMIN` sozinho não concede acesso. |
| RN-18 | **Decidido:** falha de DM não cancela a operação; o aviso usa o post ou thread de origem no idioma do destinatário. |
| RN-19 | **Decidido:** `/criar-clube` ou `/crear-club`; `/entrar-clube` ou `/unirse-club`; `/partida`. |
| RN-20 | **Decidido:** senhas de sala terão exatamente duas letras minúsculas de `a` a `z`. |
| RN-21 | **Decidido:** o fundador indica e obtém aceite de um sucessor e de um substituto na Diretoria; ao sair, perde seus três cargos. |
| RN-22 | **Decidido:** um diretor só conclui a transferência depois que o fundador indicar um substituto e este aceitar. |
| RN-23 | **Decidido:** o clube de origem apenas recebe notificação após a transferência e não possui poder de veto. |
| RN-24 | **Decidido:** o novo fundador também será diretor; se já ocupava a Diretoria, outro membro preencherá a vaga para manter três diretores. |
| RN-25 | **Decidido:** clube com menos de cinco membros é dissolvido automaticamente se não regularizar o total em cinco dias. |
| RN-26 | **Decidido:** cada jogador pode manter somente uma candidatura ou transferência ativa. |
| RN-27 | **Decidido:** durante a regularização, o clube pode contratar e os jogadores podem usar filas comuns, mas o clube não disputa campeonatos. |
| RN-28 | **Decidido:** resultados anteriores permanecem; partidas restantes são W.O., com avanço e `+1` ponto ao adversário, sem MMR. |
| RN-29 | **Decidido:** penalidade fixa de `-30 MMR` para cada participante quando a votação terminar sem maioria. |
| RN-30 | **Decidido:** resultados concluídos podem ser corrigidos por `ADMIN`, com motivo, auditoria e reversão do MMR anterior. |
| RN-31 | **Decidido:** português será o padrão quando o membro não possuir cargo de idioma ou possuir ambos. |
| RN-32 | **Decidido:** cada mensagem `CAMP` será um único embed bilíngue, com uma só menção ao cargo; demais respostas usam o idioma de quem iniciou a interação. |
| RN-33 | **Decidido:** três partidas no primeiro dia e quatro no segundo, sendo a última a grande final. |
| RN-34 | **Decidido:** cada clube terá pelo menos 10 minutos entre o encerramento de uma partida e seu próximo check-in. |
| RN-35 | **Decidido:** os titulares têm 5 minutos após o horário marcado para concluir o check-in; depois disso, W.O. |
| RN-36 | **Decidido:** não haverá bloqueio de elenco; transferências e contratações permanecem permitidas entre os jogos e os dois dias. |
| RN-37 | **Decidido:** cada partida terá dois tempos de 10 minutos e intervalo de 5 minutos. |
| RN-38 | **Decidido:** prorrogação com gol de ouro; o primeiro gol encerra o confronto. |
| RN-39 | **Decidido:** somente o fundador inscreve o próprio clube; `ORGANIZADOR` aprova ou reprova; ao atingir oito aprovados, as inscrições são congeladas. |
| RN-40 | **Decidido:** cada lado tem duas partidas iniciais e uma decisão entre os vencedores; os vencedores dos lados disputam a final. |
| RN-41 | **Decidido:** justificativa de reprovação é opcional; quando informada, será enviada ao fundador e auditada. |
| RN-42 | **Decidido:** após oito aprovações, as vagas nunca reabrem; desistência gera W.O. e não permite substituto. |
| RN-43 | **Decidido:** o `ORGANIZADOR` define confrontos, dias e horários após conversar com os fundadores no canal `FUNDADORES`. |
| RN-44 | **Decidido:** os fundadores dos dois clubes envolvidos confirmarão formalmente o horário pelo bot. |
| RN-45 | **Decidido:** a programação será publicada com pelo menos 48 horas de antecedência. |
| RN-46 | **Decidido:** após publicação, não há alteração humana; somente atraso de confronto anterior provoca ajuste automático. |
| RN-47 | **Decidido:** todos os horários oficiais usam Horário de Brasília (`America/Sao_Paulo`). |
| RN-48 | **Decidido:** o `ORGANIZADOR` escolhe 5v5 ou 6v6 ao criar o campeonato; a modalidade vale para todas as partidas. |
| RN-49 | **Decidido:** gol de ouro por no máximo 5 minutos; persistindo o empate, disputa de pênaltis. |
| RN-50 | **Decidido:** se já atuou e foi transferido, o `ORGANIZADOR` decide sua elegibilidade no novo clube antes do check-in. |
| RN-51 | **Decidido:** cada fundador confirma previamente todos os horários possíveis de seu clube até a final. |
| RN-52 | **Decidido:** cada confronto possui horário individual; somente os jogadores escalados precisam estar online, sem simultaneidade entre todos os clubes. |
| RN-53 | **Decidido:** até 3 reservas; no intervalo, reorganização livre da equipe, sem limite de substituições entre os inscritos. |
| RN-54 | **Decidido:** a escalação pode ser criada ou alterada até a abertura do check-in no horário marcado. |
| RN-55 | **Decidido:** fundador e diretores do clube podem registrar escalações e substituições. |
| RN-56 | **Decidido:** durante o check-in, titular ausente pode ser trocado por reserva registrado, que deverá confirmar dentro dos 5 minutos. |
| RN-57 | **Decidido:** atraso de jogo anterior desloca automaticamente o confronto dependente para 10 minutos após o fim real. |
| RN-58 | **Decidido:** se ambos falharem no check-in, ambos são eliminados; na final, não haverá campeão. |
| RN-59 | **Decidido:** fundador ou diretor pode solicitar a desistência do clube no campeonato, sem dissolver o clube. |
| RN-60 | **Decidido:** a desistência somente produz efeito depois da aprovação de um `ORGANIZADOR`. |
| RN-61 | **Decidido:** vaga desistente anterior à montagem será posicionada por sorteio auditável. |
| RN-62 | **Decidido:** em vitória disputada, titulares e reservas que confirmaram presença recebem `+40 MMR`; W.O. não concede MMR. |
| RN-63 | **Decidido:** participantes elegíveis do derrotado perdem `20 MMR`, respeitando o mínimo de zero. |
| RN-64 | **Decidido:** reserva precisa confirmar presença para poder jogar e entrar no cálculo de MMR. |
| RN-65 | **Decidido:** proprietário ou `ORGANIZADOR` pode corrigir resultado, revertendo MMR e Pontos de Clube com justificativa e auditoria. |
| RN-66 | **Decidido:** após o início do confronto dependente, corrige estatísticas, MMR e pontos, mas mantém a chave. |
| RN-67 | **Decidido:** em cada fronteira normal de ligas, somente o primeiro da liga inferior sobe e somente o último da superior desce. |
| RN-68 | **Decidido:** fechamento mensal automático às 00:00 do primeiro dia, com arquivo, movimentação das ligas e pontos zerados. |
| RN-69 | **Decidido:** cada fronteira exige pelo menos cinco clubes nas duas ligas e troca somente o primeiro de baixo com o último de cima. |
| RN-70 | **Decidido:** correções posteriores atualizam histórico e MMR, mas não alteram classificação ou movimentações já fechadas. |
| RN-71 | **Decidido:** clube precisa completar sete dias de existência para poder ser promovido no fechamento. |
| RN-72 | **Decidido:** a promoção passa ao próximo elegível; sem candidato elegível, a troca da fronteira é cancelada. |
| RN-73 | **Decidido:** cada liga comporta no máximo oito clubes. |
| RN-74 | **Decidido:** clube com menos de cinco membros participa normalmente do fechamento enquanto estiver ativo. |
| RN-75 | **Revisado:** Liga D cheia gera `AGUARDANDO LIGA D`; a data de aprovação é administrativa, mas a entrada é decidida pela classificação mensal da espera. |
| RN-76 | **Decidido:** liga superior abaixo de cinco recebe o primeiro colocado elegível da liga inferior, sem rebaixamento, em cada fechamento. |
| RN-77 | **Decidido:** na implantação, todos começam na Liga D; os oito primeiros entram e os excedentes aguardam vaga. |
| RN-78 | **Decidido:** clubes na espera disputam campeonatos e acumulam Pontos de Clube em classificação própria. |
| RN-79 | **Decidido:** promoção de preenchimento exige seis clubes na liga inferior, preservando cinco após a saída. |
| RN-80 | **Decidido:** no fechamento, o líder elegível da espera entra na Liga D; se ela estiver cheia, o último desce para a espera. |
| RN-81 | **Decidido:** se a Liga D tiver vagas, entram no mesmo fechamento clubes elegíveis da espera até completar oito. |
| RN-82 | **Decidido:** com a espera vazia, o último da Liga D permanece na liga. |
| RN-83 | **Decidido:** sete dias são obrigatórios; candidatos inelegíveis são pulados em favor dos próximos elegíveis. |
| RN-84 | **Decidido:** detecção automática sinaliza padrões suspeitos; participantes não contestam; partida sinalizada retém MMR em `EM ANÁLISE` até revisão de `ADMIN`. |
| RN-85 | **Decidido:** os quatro convidados devem aceitar em até 15 minutos; recusa ou ausência cancela a criação antes do `ADMIN`. |
| RN-86 | **Decidido:** jogador comum pode sair; fundador e diretor precisam concluir sucessão ou substituição antes. |
| RN-87 | **Decidido:** assinatura substitui os cargos de posição e mantém somente a posição escolhida no novo contrato. |
| RN-88 | **Decidido:** qualquer participante pode escolher uma vaga de goleiro nas filas comuns; o cargo de posição não é requisito. |
| RN-89 | **Decidido:** escalações de campeonato não possuem exigência de posição nem de goleiro. |
| RN-90 | **Decidido:** remover jogador comum do clube exige dois votos da Diretoria e motivo obrigatório. |
| RN-91 | **Decidido:** a votação de remoção dura 12 horas; sem dois votos iguais, é cancelada automaticamente. |
| RN-92 | **Decidido:** jogador removido pode candidatar-se novamente ao mesmo clube imediatamente. |
| RN-93 | **Decidido:** somente o fundador substitui um diretor; o indicado precisa aceitar antes da troca, e o antigo diretor permanece como jogador comum. |
| RN-94 | **Decidido:** cada clube possui no máximo 15 membros ativos, incluindo fundador e diretores. |
| RN-95 | **Decidido:** o jogador escolhe a posição ao se cadastrar e pode alterá-la pelo painel quando não estiver em partida ativa. |
| RN-96 | **Decidido:** o criador da fila participa da partida e será sempre o host da sala. |
| RN-97 | **Decidido:** se o criador/host não confirmar o check-in, a fila inteira é cancelada. |
| RN-98 | **Decidido:** contratos aprovados não reservam vaga; quando houver disputa pela última vaga, entra quem assinar primeiro. |
| RN-99 | **Decidido:** a posição permanece obrigatória no contrato e é aplicada na assinatura, mas pode ser alterada posteriormente. |
| RN-100 | **Decidido:** cada partida possui dois canais de **voz** temporários e isolados, um por equipe, excluídos no encerramento ou cancelamento (ajuste da 1.13.0; era de texto). |
| RN-101 | **Decidido:** os canais das equipes são criados somente após o check-in e a formação definitiva dos times. |
| RN-102 | **Decidido:** `ADMIN` e `ORGANIZADOR` podem visualizar e moderar os dois canais das equipes. |
| RN-103 | **Decidido:** os canais são excluídos imediatamente após a conclusão do resultado ou o cancelamento. |
| RN-104 | **Decidido:** os canais temporários são criados na categoria fixa `PARTIDAS EM ANDAMENTO`. |
| RN-105 | **Decidido:** nome, senha e host da sala são divulgados somente no post original da fila. |
| RN-106 | **Decidido:** a partida comum dura 10 minutos e a votação do resultado abre automaticamente no quinto minuto. |
| RN-107 | **Decidido:** depois de aberta, a votação pode concluir o resultado por maioria antes do término dos 10 minutos. |
| RN-108 | **Decidido:** a partida começa quando todos os participantes confirmam `PRONTO`; o host não inicia sozinho. |
| RN-109 | **Decidido:** a confirmação `PRONTO` de todos possui prazo de 2 minutos; sem unanimidade, a partida é cancelada. |
| RN-110 | **Decidido:** participante comum pode sair antes do preenchimento; a vaga reabre e o prazo original da fila continua. |
| RN-111 | **Decidido:** se o criador/host sair antes do preenchimento, toda a fila é cancelada. |
| RN-112 | **Decidido:** no modo `NORMAL`, jogadores podem trocar de equipe até os dois lados ficarem completos e a formação ser bloqueada. |
| RN-113 | **Decidido:** cada participante pode alterar seu voto até uma das equipes alcançar a maioria. |
| RN-114 | **Decidido:** o painel revela em tempo real os nomes dos votantes e suas escolhas. |
| RN-115 | **Decidido:** quem não confirmar check-in ou `PRONTO` perde `10 MMR` e recebe bloqueio de filas por 10 minutos. |
| RN-116 | **Decidido:** o bot não limita a quantidade simultânea de partidas além da capacidade disponível no Discord. |
| RN-117 | **Decidido:** se os canais privados falharem, a partida continua somente pelo post original. |
| RN-118 | **Decidido:** mensagens dos canais temporários são arquivadas para a moderação por 7 dias e depois eliminadas. |
| RN-119 | **Decidido:** a transcrição preserva texto e metadados dos anexos, mas não copia os arquivos. |
| RN-120 | **Decidido:** penalidades e bloqueios por ausência não podem ser corrigidos manualmente. |
| RN-121 | **Decidido:** ao reiniciar, o bot cancela filas e partidas comuns não concluídas, sem penalidade. |
| RN-122 | **Decidido:** nomes precisam ser exclusivos apenas entre clubes ativos e são liberados imediatamente após a dissolução. |
| RN-123 | **Decidido:** nome de clube possui de 3 a 24 caracteres e aceita letras acentuadas, números, espaços e hífens. |
| RN-124 | **Decidido:** o nome de um clube ativo não pode ser alterado. |
| RN-125 | **Decidido:** comparação de nomes ignora caixa e espaços repetidos, mas preserva acentos e hífens. |
| RN-126 | **Decidido:** cores de clube podem se repetir entre clubes ativos. |
| RN-127 | **Decidido:** o antigo fundador pode solicitar a criação de outro clube imediatamente após a dissolução. |
| RN-128 | **Decidido:** o `Score Mundial` exibe 10 jogadores por página, com paginação para toda a classificação. |
| RN-129 | **Decidido:** uma mensagem fixa do placar é atualizada automaticamente após cada alteração de MMR. |
| RN-130 | **Decidido:** empate de MMR é resolvido por vitórias, percentual de vitórias, menos derrotas e antiguidade do perfil. |
| RN-131 | **Decidido:** a mensagem fixa do placar fica no canal `RANKING`. |
| RN-132 | **Decidido:** a paginação responde de forma efêmera ao usuário e não altera a mensagem compartilhada. |
| RN-133 | **Decidido:** se a mensagem fixa for excluída, o bot a recria automaticamente sem duplicação. |
| RN-134 | **Decidido:** ao sair do servidor, o jogador é removido do placar e seu perfil anterior é anonimizado. |
| RN-135 | **Decidido:** ao retornar, a pessoa cria novo perfil com `500 MMR` e estatísticas zeradas. |
| RN-136 | **Decidido:** após 30 dias sem partida concluída, o jogador fica oculto do placar sem perder MMR. |
| RN-137 | **Decidido:** sair do servidor remove imediatamente o vínculo do jogador com seu clube e pode iniciar o prazo por menos de cinco membros. |
| RN-138 | **Decidido:** após a saída do fundador, os dois diretores têm 5 dias para escolher um sucessor e restaurar a Diretoria; se falharem, o clube é dissolvido. |
| RN-139 | **Decidido:** após a saída de um diretor, o fundador tem 5 dias para indicar substituto e obter aceite; se falhar, o clube é dissolvido. |
| RN-140 | **Revisado:** durante a regularização da liderança, operações do clube ficam bloqueadas, exceto recomposição, contratação e partidas autorizadas por `ORGANIZADOR`; membros ainda podem usar filas comuns. |
| RN-141 | **Decidido:** liderança não é restaurada no retorno ao servidor; a pessoa precisa criar novo perfil, ser contratada e depois indicada. |
| RN-142 | **Decidido:** com dois diretores durante a regularização, contratação exige os dois votos de acordo. |
| RN-143 | **Decidido:** `ORGANIZADOR` decide individualmente se partida agendada do clube irregular será disputada ou resultará em W.O. |
| RN-144 | **Decidido:** contratos aprovados podem ser assinados durante a regularização da liderança. |
| RN-145 | **Decidido:** sem decisão do `ORGANIZADOR` antes do check-in, clube com liderança irregular perde por W.O. |
| RN-146 | **Decidido:** fundador ou diretor de cada clube registra o resultado; os registros devem coincidir, ou o `ORGANIZADOR` resolve. |
| RN-147 | **Decidido:** reinício pausa o campeonato; `ORGANIZADOR` pode continuar ou cancelar, preservando efeitos das partidas já concluídas. |
| RN-148 | **Decidido:** ao continuar após reinício, horários e prazos restantes são deslocados automaticamente pela duração da indisponibilidade. |
| RN-149 | **Decidido:** o fórum das filas comuns se chama `ORGANIZAR PARTIDA`. |
| RN-150 | **Decidido:** o primeiro perfil é criado pelo botão fixo `CRIAR PERFIL` no canal `RANKING`. |
| RN-151 | **Decidido:** o ranque de clubes usa mensagem fixa e automática no canal separado `RANKING CLUBES`, com páginas por liga e lista de espera. |

## 8. Prontidão para a arquitetura

As regras de fechamento mensal, ligas, resultados, dissoluções, partidas e campeonatos foram consolidadas. A aprovação explícita do responsável pelo projeto foi registrada em 22/07/2026.

A arquitetura está autorizada a ser documentada e o projeto pode ser dividido em módulos e etapas de implementação. Qualquer nova regra de negócio posterior será tratada como alteração de escopo e registrada em nova versão da especificação.

## 9. Resultado da revisão de consistência

Revisão concluída em 22/07/2026:

- 60 requisitos funcionais, com identificadores únicos e sequenciais dentro de cada módulo;
- 151 decisões de regras de negócio, numeradas continuamente de `RN-01` a `RN-151`;
- 9 decisões de arquitetura registradas;
- todas as referências internas `RF-*` apontam para requisitos existentes;
- estados de reinicialização conciliados: filas comuns são canceladas sem penalidade e campeonatos são pausados;
- regras cumulativas de elegibilidade explicitadas para quantidade de membros e liderança irregular;
- cálculo de MMR comum corrigido para reconhecer o efeito do piso em zero;
- limitações atuais de componentes, interações, permissões, threads, exclusão de canais, OAuth2 e limites da API documentadas com referências oficiais.

Não restam decisões de negócio em aberto nesta versão. O documento foi aprovado explicitamente, está congelado como versão 1.0 e serve como base oficial para a arquitetura e a implementação.
