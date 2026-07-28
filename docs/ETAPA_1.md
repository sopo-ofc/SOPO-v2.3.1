# Etapa 1 — Perfis e ranque de jogadores

> Status: implementação concluída em 22/07/2026; validação com PostgreSQL e Discord reais pendente

## Objetivo

Transformar a fundação em um primeiro módulo utilizável, sem antecipar regras de partidas ainda não
implementadas.

## Entregas

- [x] perfil único por membro ativo;
- [x] MMR inicial de 500 e piso absoluto de zero;
- [x] quatro posições e histórico de alterações;
- [x] bloqueio de troca de posição durante uma partida ativa;
- [x] faixas Amador, Base, Profissional e Alto Rendimento;
- [x] desempates por MMR, vitórias, aproveitamento, derrotas e antiguidade;
- [x] Score Mundial paginado em grupos de 10;
- [x] placar pessoal e pesquisa por usuário;
- [x] cards gráficos próprios para ranking e perfil, sem imagens ou serviços externos;
- [x] botões com ícones para primeira página, anterior, atualizar, próxima e última página;
- [x] canal fixo recuperável no Discord;
- [x] painel republicado automaticamente para permanecer como a mensagem mais recente do canal;
- [x] respostas privadas em um único idioma (inglês, português ou espanhol) por cargo de idioma;
- [x] painel público trilíngue (inglês, português e espanhol) em uma única mensagem;
- [x] ocultação após 30 dias sem partida concluída;
- [x] anonimização irreversível ao sair do servidor;
- [x] retorno como perfil independente com 500 MMR;
- [x] livro de lançamentos de MMR, auditoria e idempotência;
- [x] API de leitura e painel web funcional;
- [x] migração PostgreSQL versionada.

## Limite intencional

O módulo de partidas ainda não existe. Por isso, nenhuma vitória, derrota ou variação de MMR é
simulada. A operação transacional de MMR está pronta para ser chamada pela etapa de partidas, que
também atualizará a data da última partida concluída.

## Validação automatizada

- esquema Prisma gerado com sucesso;
- verificação estática de JavaScript e JSDoc;
- 18 arquivos de teste e 70 testes do projeto, incluindo repetição e isolamento das interações, aprovados;
- build de produção do servidor e do painel;
- servidor compilado verificado sem depender de Docker.
- auditoria de dependências sem vulnerabilidades conhecidas.

## Validação integrada pendente

O ambiente de construção não possui um daemon Docker nem credenciais de um servidor Discord. No
computador de desenvolvimento, execute `pnpm.cmd setup`, configure um servidor Discord de teste e
siga [CONFIGURAR_DISCORD.md](CONFIGURAR_DISCORD.md). Essa confirmação é necessária antes de ativar
o módulo no servidor oficial.

## Correções de compatibilidade

- `23/07/2026` — versão 1.4.0: cada resposta pessoal (perfil, botões) passou a ser exibida em um
  único idioma — inglês, português ou espanhol — escolhido pelos cargos de idioma da pessoa, em
  vez do texto bilíngue anterior. Com os três cargos, o inglês é o principal; com dois cargos, o
  português tem prioridade; sem nenhum cargo, o padrão passou a ser inglês (antes era português).
  O painel público do Score Mundial e o card gráfico agora reúnem os três idiomas na mesma
  mensagem, na ordem inglês, português e espanhol.
- `23/07/2026` — versão 1.3.4: corrigido um caso em que a exclusão automática (1 minuto) de uma
  resposta privada do Score Mundial era cancelada por engano por outra pessoa clicando nos
  mesmos botões de paginação do painel público fixo — cada resposta privada nova agora tem seu
  próprio prazo independente, e clicar de novo na sua própria resposta continua reiniciando o
  mesmo prazo normalmente.
- `22/07/2026` — versão 1.3.2: interações repetidas do mesmo jogador são confirmadas, mas somente
  uma operação pesada é executada por vez. Falhas ao confirmar ou editar uma interação expirada
  ficam isoladas e não afetam os comandos seguintes. Botões de versões anteriores recebem uma
  orientação em vez de permanecerem sem resposta.
- `22/07/2026` — versão 1.3.1: comandos, botões e seletores passaram a usar os cargos já enviados
  na interação para identificar o idioma, confirmando o clique antes de qualquer consulta. As
  respostas privadas abertas no canal do Score Mundial são apagadas automaticamente após 1 minuto.
- `22/07/2026` — versão 1.2.4: o painel público é republicado após novas mensagens no canal do
  Score Mundial e o painel anterior é removido. Mensagens enviadas em sequência são agrupadas para
  evitar republicações desnecessárias, e o mesmo comportamento ocorre ao reiniciar o SOPO.
- `22/07/2026` — versão 1.2.3: cada controle do Score Mundial recebeu um identificador único,
  inclusive quando o ranking possui somente uma página. A leitura continua compatível com os
  identificadores numéricos das mensagens anteriores.
- `22/07/2026` — versão 1.2.2: a validação do canal passou a buscar explicitamente o membro do bot
  antes de calcular as permissões. Erros da API do Discord agora são resumidos com mensagem,
  código e status, sem registrar os bytes dos cards PNG.
- `22/07/2026` — versão 1.2.1: todas as interações que consultam dados ou geram cards passaram a
  confirmar o clique imediatamente, evitando a mensagem “O aplicativo não respondeu”. O início do
  módulo também informa permissões ausentes e encerra a conexão do Discord quando a preparação
  falha, em vez de deixar o bot falsamente online.
- `22/07/2026` — versão 1.2.0: o Score Mundial e o perfil ganharam cards PNG gerados com dados
  reais, identidade visual do SOPO, localização por cargo e controles completos de paginação. O
  renderizador funciona localmente e não envia dados dos membros a serviços externos.
- `22/07/2026` — versão 1.1.1: `setup` e `dev` passaram a detectar marcadores Markdown ou texto
  copiado por engano para o `.env`, informando a linha e a correção antes de chamar o Docker, sem
  revelar valores ou tokens no terminal.

## Próxima etapa

Etapa 2 — Clubes: criação, diretoria, mínimo de membros, dissolução, ligas e lista de espera.
