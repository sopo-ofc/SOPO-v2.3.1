# SOPO — Arquitetura Técnica e Ferramentas Gratuitas

> Versão: 1.0  
> Data: 22/07/2026  
> Status: **APROVADO E CONGELADO**  
> Aprovação explícita: 22/07/2026  
> Nome completo: **Sistema De Organização De Partidas Online**  
> Base funcional: SOPO — Especificação Funcional Consolidada v1.0  
> Restrição obrigatória: nenhuma ferramenta paga será necessária para desenvolver, testar ou operar a v1.0

## 1. Resultado da seleção

A arquitetura recomendada é um **monólito modular em JavaScript**, composto por:

- um servidor Node.js que mantém o bot conectado ao Discord, oferece a API do painel e executa tarefas agendadas;
- um painel web React para os campeonatos;
- um banco PostgreSQL como fonte oficial de todos os dados;
- uma única estrutura de código compartilhada para impedir que Discord e painel web apliquem regras diferentes;
- implantação por Docker Compose em uma máquina virtual gratuita e permanentemente ligada.

Essa escolha reduz a quantidade de serviços, contas, comandos e pontos de falha. Ela também permite separar o sistema em processos independentes no futuro sem reescrever as regras de negócio.

## 2. Princípios obrigatórios

1. **Custo obrigatório igual a zero:** nenhum recurso essencial dependerá de assinatura ou período de teste.
2. **Adequado para iniciante:** o trabalho cotidiano será concentrado em poucos comandos documentados em português.
3. **Uma única fonte de regras:** Discord e painel web chamarão os mesmos casos de uso.
4. **Dados antes da interface:** PostgreSQL será a fonte oficial; cargos, canais e mensagens do Discord serão representações desses dados.
5. **Operações seguras:** pontuação, MMR, vagas, contratos e resultados usarão transações, restrições e chaves de idempotência.
6. **Recuperação após falhas:** tarefas com prazo e efeitos no Discord serão persistidas e poderão ser retomadas.
7. **Baixo acoplamento a fornecedores:** a aplicação será empacotada em contêineres e usará PostgreSQL padrão.
8. **Português e espanhol desde o início:** textos não ficarão espalhados pelo código.
9. **Complexidade somente quando necessária:** a v1.0 não usará microsserviços, Kubernetes ou Redis.

## 3. Ferramentas selecionadas

As versões principais abaixo serão congeladas no início da implementação. As versões exatas ficarão registradas no `pnpm-lock.yaml`.

| Área | Escolha | Versão inicial | Motivo principal | Custo |
|---|---|---:|---|---:|
| Editor | Visual Studio Code | estável atual | Interface amigável, terminal, depuração, Git e extensões no mesmo lugar | R$ 0 |
| Git visual | GitHub Desktop | estável atual | Facilita commits, histórico e publicação para quem ainda não domina Git pelo terminal | R$ 0 |
| Repositório | GitHub Free | plano gratuito | Repositórios privados, Issues, histórico, Dependabot e automações | R$ 0 dentro da franquia |
| Runtime | Node.js LTS | 24 | É a versão LTS atual e atende ao requisito do discord.js | R$ 0 |
| Linguagem | JavaScript ESM + JSDoc | ES2024 | Mantém a linguagem aprovada e acrescenta avisos de tipo no editor sem uma etapa de compilação | R$ 0 |
| Verificação e build interno | TypeScript + tsx + esbuild | 7 / 4 / 0.28 | Verificam o JavaScript e empacotam os arquivos técnicos gerados pelo Prisma; não exigem escrever a aplicação em TypeScript | R$ 0 |
| Pacotes | pnpm Workspaces | 11 | Instalações rápidas, economia de disco e bom suporte a monorepositórios | R$ 0 |
| Discord | discord.js | 14 | Biblioteca madura, documentação ampla e cobertura da API do Discord | R$ 0 |
| API HTTP | Fastify | 5 | Baixo consumo, boa validação e organização por plugins | R$ 0 |
| Painel web | React | 19 | Componentes reutilizáveis e grande ecossistema | R$ 0 |
| Build web | Vite | 8 | Inicialização e atualização rápidas durante o desenvolvimento | R$ 0 |
| Componentes visuais | Mantine | 9 | Componentes acessíveis e prontos, reduzindo o CSS e o tempo de criação do painel | R$ 0, licença MIT |
| Banco de dados | PostgreSQL | 18 | Transações, integridade relacional, índices e suporte de longo prazo | R$ 0 |
| Acesso ao banco | Prisma ORM + Studio + `@prisma/adapter-pg` | 7 | Modelagem legível, migrações, conexão PostgreSQL oficial e editor visual do banco | R$ 0, código aberto |
| Validação | Zod | 4 | Uma forma simples de validar formulários, interações e dados da API | R$ 0 |
| Tarefas persistentes | pg-boss | 12 | Agenda e fila dentro do PostgreSQL, sem exigir Redis ou outro serviço | R$ 0 |
| Logs | Pino | 10 | Logs estruturados com baixo consumo | R$ 0 |
| Testes | Vitest | 4 | Rápido, simples e utilizável no backend e no painel | R$ 0 |
| Formatação e análise | Biome | 2 | Um único programa para formatar e analisar o código | R$ 0 |
| Teste manual de API | Bruno | estável atual | Interface local, sem conta, com requisições salvas junto ao Git | R$ 0, código aberto |
| Ambiente reproduzível | Docker Compose | estável atual | Inicia aplicação e banco com uma configuração e poucos comandos | R$ 0 no uso pessoal/pequeno projeto |
| HTTPS | Caddy | estável atual | Emissão e renovação automática do certificado HTTPS | R$ 0, código aberto |
| Endereço web | DuckDNS | plano gratuito | Subdomínio estável sem comprar domínio | R$ 0 |
| Hospedagem | Oracle Cloud Always Free, Ampere A1 | limite gratuito vigente | Processo 24 horas, memória suficiente e suporte a contêineres ARM64 | R$ 0 dentro dos recursos Always Free |
| Sistema do servidor | Ubuntu Server | 24.04 LTS | Versão madura, estável e documentada até 2029 no suporte padrão | R$ 0 |
| Backup externo | OCI Object Storage Always Free | limite gratuito vigente | Mantém cópias fora do disco da máquina virtual | R$ 0 dentro da franquia |

### 3.1 Versões verificadas em 22/07/2026

| Pacote | Versão estável verificada |
|---|---:|
| `discord.js` | `14.27.0` |
| `fastify` | `5.10.0` |
| `prisma` | `7.9.0` |
| `react` | `19.2.8` |
| `vite` | `8.1.5` |
| `@mantine/core` | `9.4.2` |
| `zod` | `4.4.3` |
| `pg-boss` | `12.26.2` |
| `pino` | `10.3.1` |
| `vitest` | `4.1.10` |
| `@biomejs/biome` | `2.5.5` |
| `pnpm` | `11.15.1` |
| `typescript` | `7.0.2` |
| `tsx` | `4.23.1` |
| `esbuild` | `0.28.1` |
| `@prisma/adapter-pg` | `7.9.0` |

Não será usado o marcador `latest` em produção. O arquivo de trava manterá exatamente o conjunto testado.

## 4. Por que JavaScript com verificação de tipos

O projeto continuará em JavaScript, conforme aprovado. Para diminuir erros sem tornar o aprendizado mais pesado:

- os arquivos usarão módulos ESM (`import` e `export`);
- `// @ts-check` e JSDoc permitirão que o VS Code encontre parâmetros errados e propriedades inexistentes;
- o modo estrito do JavaScript será adotado;
- o Biome corrigirá formatação e problemas comuns ao salvar;
- o Zod validará dados em tempo de execução;
- regras financeiras, MMR e mudanças de estado terão testes automatizados.

O Prisma 7 terá um pequeno arquivo técnico de configuração e gerará automaticamente alguns arquivos TypeScript. Esses arquivos não serão editados manualmente: `tsx` cuidará deles no desenvolvimento e o esbuild os converterá no build de produção. Todo código de aplicação escrito pela equipe continuará em JavaScript. TypeScript como linguagem de autoria poderá ser avaliado apenas em uma versão futura e não será pré-requisito para trabalhar na v1.0.

## 5. Visão geral do sistema

```mermaid
flowchart TB
    U["Jogadores e administradores"] --> D["Discord"]
    U --> B["Navegador web"]
    D <--> S["Servidor modular SOPO"]
    B --> C["Caddy: HTTPS"]
    C --> S
    S <--> P[("PostgreSQL 18")]
    S --> O["Backup no Object Storage"]
```

O servidor SOPO será uma aplicação, mas internamente terá limites claros entre Discord, API, tarefas e regras de negócio. Essa organização é chamada de **monólito modular**.

## 6. Estrutura planejada do repositório

```text
sopo/
├── apps/
│   ├── server/                 # Discord, API HTTP e trabalhadores de tarefas
│   └── web/                    # Painel React dos campeonatos
├── packages/
│   ├── core/                   # Regras e casos de uso, sem dependência do Discord
│   ├── database/               # Prisma, migrações e repositórios
│   ├── contracts/              # Esquemas Zod compartilhados
│   ├── i18n/                   # Catálogos pt-BR e es-ES
│   ├── config/                 # Leitura e validação das configurações
│   └── test-utils/             # Fábricas e auxiliares de teste
├── infra/
│   ├── caddy/                  # HTTPS e proxy reverso
│   ├── docker/                 # Imagens e Compose
│   └── scripts/                # Setup, backup, restauração e implantação
├── docs/                       # Requisitos, arquitetura, glossário e manuais
├── .env.example                # Nomes das variáveis, sem segredos
├── compose.yaml
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

O usuário não precisará entrar nessas pastas para as tarefas normais. Os comandos principais serão executados na raiz.

## 7. Módulos de negócio

| Módulo | Responsabilidade |
|---|---|
| `identity` | Perfil, posição, idioma, saída, retorno e inatividade |
| `player-ranking` | MMR, ranques, placar, desempate e paginação |
| `clubs` | Criação, provisionamento, membros, liderança e dissolução |
| `club-ranking` | Ligas, pontos, lista de espera e fechamento mensal |
| `recruitment` | Candidaturas, votos, contratos, transferências e expiração |
| `matches` | Filas 5v5/6v6, check-in, times, sala, votação e canais temporários |
| `tournaments` | Inscrição, chave, horários, escalações, W.O., resultados e reinício |
| `localization` | Respostas por cargo e mensagens conjuntas em português/espanhol |
| `audit` | Registro de decisões administrativas e alterações sensíveis |
| `notifications` | DMs, mensagens, painéis e alternativas quando a DM falhar |
| `automation` | Prazos, encerramentos, dissoluções, inatividade e fechamento mensal |

Cada botão, comando ou rota deverá chamar um caso de uso de um desses módulos. Nenhuma regra de MMR ou clube ficará escrita diretamente em um evento do Discord ou componente React.

## 8. Modelo de dados e integridade

### 8.1 Fonte oficial

O PostgreSQL será a fonte oficial. O Discord armazenará a apresentação — cargos, canais, threads e mensagens — mas não será usado como banco de dados.

Os identificadores dos recursos do Discord serão guardados no banco. Se uma mensagem fixa for excluída, por exemplo, o servidor consultará os dados e a recriará.

### 8.2 Entidades centrais

O esquema detalhado será produzido na primeira etapa de implementação. Ele deverá conter, no mínimo:

- perfil de jogador e histórico de atividade;
- clube, vínculo de membro, liderança e estado competitivo;
- solicitação de criação e consentimentos;
- candidatura, votação, contrato e transferência;
- fila, participante, equipe, partida, prontidão e voto de resultado;
- campeonato, inscrição, confronto, horário, escalação, presença e resultado;
- lançamentos de MMR e de Pontos de Clube;
- auditoria administrativa;
- caixa de saída para efeitos no Discord;
- tarefas agendadas e tentativas de execução.

### 8.3 Livro de lançamentos

MMR e Pontos de Clube não serão corrigidos apagando o passado. Cada alteração produzirá um lançamento com:

- valor positivo ou negativo;
- motivo;
- origem, como partida ou campeonato;
- autor quando houver decisão manual;
- data;
- referência ao lançamento revertido, quando aplicável.

Uma correção cria a reversão e o novo lançamento dentro da mesma transação. Isso permite auditoria e evita cálculos impossíveis de explicar.

### 8.4 Concorrência

Casos sensíveis usarão uma transação PostgreSQL e restrições únicas. Exemplos:

- somente uma assinatura ocupa a 15ª vaga do clube;
- uma inscrição não ocupa a 9ª vaga do campeonato;
- uma partida não distribui MMR duas vezes;
- um pedido administrativo não recebe duas decisões finais;
- um jogador não entra em duas filas ativas.

Cada interação receberá uma chave de idempotência. Repetir um clique ou uma requisição não repetirá o efeito.

### 8.5 Datas e fuso horário

Datas serão armazenadas em UTC. Exibição, criação de horários e fechamento mensal usarão `America/Sao_Paulo`. Assim, a regra do Horário de Brasília permanece correta sem perder precisão no banco.

## 9. Estados e tarefas persistentes

Filas, contratos, clubes e campeonatos serão representados por estados explícitos. Uma transição inválida será rejeitada mesmo que alguém tente chamar a API diretamente.

O pg-boss armazenará no PostgreSQL as tarefas de:

- expiração dos convites de criação;
- expiração de candidaturas e contratos;
- check-in e prontidão;
- abertura e encerramento de votação;
- dissolução automática após cinco dias;
- regularização de liderança;
- inatividade de jogador;
- fechamento mensal;
- exclusão de canais e transcrições;
- retomada ou pausa após reinício.

Isso evita temporizadores somente em memória, que desapareceriam quando o bot reiniciasse.

## 10. Consistência entre banco e Discord

Uma transação de banco não consegue incluir a API do Discord. Por isso, efeitos externos usarão uma **caixa de saída transacional**:

```mermaid
flowchart TD
    I["Interação recebida"] --> A["Resposta inicial imediata"]
    A --> V["Validar usuário e regra"]
    V --> T["Transação: dados + efeito pendente"]
    T --> W["Trabalhador executa no Discord"]
    W --> R["Sucesso ou nova tentativa auditada"]
```

Exemplo: ao aprovar um clube, o banco primeiro registra `PROVISIONANDO` e os efeitos necessários. O trabalhador cria cargo, categoria e canais um a um, guardando cada identificador. Se uma etapa falhar, ele tenta novamente sem duplicar o que já existe. O clube só muda para `ATIVO` quando o provisionamento termina.

Interações do Discord receberão uma confirmação inicial dentro do prazo da plataforma; o trabalho mais longo continuará depois dessa confirmação.

## 11. Idiomas

Os textos ficarão em catálogos, por exemplo:

```text
packages/i18n/locales/pt-BR.json
packages/i18n/locales/es-ES.json
```

Regras:

- interação individual: idioma escolhido pelo cargo `PORTUGUÊS` ou `ESPANHOL`;
- ausência ou conflito de cargos: português como padrão e aviso para regularizar o cargo;
- comunicação compartilhada de campeonato: uma única mensagem com bloco em português e bloco em espanhol;
- nomes de chaves iguais nos dois catálogos;
- teste automatizado falhará se uma tradução estiver ausente;
- datas compartilhadas indicarão Horário de Brasília.

## 12. Painel web e segurança

O painel será uma SPA React criada com Vite e Mantine. O Fastify servirá a API e os arquivos produzidos pelo build do painel.

### 12.1 Autenticação

- login por Discord OAuth2;
- sessão em cookie `HttpOnly`, `Secure` e `SameSite`;
- associação obrigatória ao servidor Strikers Club;
- autorização verificada no backend para proprietário e `ORGANIZADOR`;
- o frontend nunca decidirá sozinho se uma ação é permitida;
- revalidação periódica dos cargos do Discord.

### 12.2 Proteções

- validação Zod em toda entrada;
- proteção contra CSRF nas ações que alteram dados;
- limite de requisições em rotas sensíveis;
- cabeçalhos HTTP seguros;
- senhas, tokens e URLs de banco somente em variáveis de ambiente;
- `.env` ignorado pelo Git;
- motivos administrativos e ator registrados na auditoria;
- nenhum token enviado ao navegador ou gravado em logs.

## 13. Desenvolvimento local

### 13.1 Instalações necessárias

Para começar, a pessoa instalará somente:

1. VS Code;
2. GitHub Desktop;
3. Node.js 24 LTS;
4. Docker Desktop;
5. pnpm por Corepack.

Bruno será opcional. PostgreSQL, Caddy e os demais serviços serão iniciados pelo projeto.

### 13.2 Comandos de uso diário

Os scripts abaixo serão criados na fundação do repositório:

| Comando | O que fará |
|---|---|
| `pnpm setup` | Verifica programas, instala pacotes, cria `.env` local e prepara o banco |
| `pnpm dev` | Inicia banco, servidor e painel em modo de desenvolvimento |
| `pnpm check` | Executa formatação, análise, verificação de tipos, testes e build |
| `pnpm db:studio` | Abre o editor visual do banco |
| `pnpm backup` | Gera uma cópia local do PostgreSQL |
| `pnpm restore` | Restaura uma cópia escolhida com confirmação explícita |
| `pnpm deploy` | Publica a versão testada no servidor gratuito |
| `pnpm logs` | Mostra os registros da aplicação de forma legível |

O `README.md` explicará cada comando em português, com capturas ou exemplos quando necessário. Haverá também um glossário que traduz termos técnicos usados no código.

## 14. Testes e qualidade

### 14.1 Pirâmide de testes

- **unitários:** MMR, desempates, promoções, W.O., elegibilidade e transições de estado;
- **integração:** casos de uso com PostgreSQL real isolado em Docker;
- **contrato:** validação das respostas da API e componentes do Discord;
- **interface:** fluxos principais do painel web;
- **manual:** checklist em um servidor Discord de testes antes de publicar.

### 14.2 Portões obrigatórios

Uma alteração só poderá ser publicada quando:

1. o Biome não encontrar erros;
2. a verificação JSDoc/JavaScript estiver limpa;
3. os testes passarem;
4. as migrações forem validadas;
5. o painel compilar;
6. nenhuma tradução estiver ausente;
7. nenhum segredo aparecer nos arquivos versionados.

O GitHub Actions executará esses portões a cada atualização. A publicação automática ficará desativada no começo; o deploy será um comando explícito para evitar colocar uma alteração incompleta no servidor.

## 15. Hospedagem gratuita recomendada

### 15.1 Composição de produção

Uma VM Ampere A1 **Always Free Eligible** executará, por Docker Compose:

- contêiner `sopo`: servidor Node.js, bot, API e tarefas;
- contêiner `postgres`: PostgreSQL 18 com volume persistente;
- contêiner `caddy`: HTTPS e acesso ao painel;
- tarefa de backup: `pg_dump` compactado, verificado e enviado ao Object Storage.

O endereço poderá ser semelhante a `sopo-strikers.duckdns.org`, sem compra de domínio.

### 15.2 Por que não usar hospedagem que suspende o serviço

O bot mantém uma conexão contínua com o Gateway do Discord e precisa reagir a eventos e prazos. Uma hospedagem gratuita que desliga por inatividade pode perder eventos, atrasar check-ins e abrir votações fora do momento correto. Por isso, a recomendação é uma VM permanentemente ligada.

### 15.3 Proteção contra cobrança

Na implantação:

- serão escolhidos somente recursos marcados como `Always Free Eligible`;
- a conta não será convertida para um plano pago;
- recursos temporários do crédito inicial não serão usados;
- os limites consumidos serão documentados;
- alertas de orçamento serão configurados quando disponíveis;
- o projeto continuará portátil para outra máquina caso a oferta gratuita mude.

A Oracle pode exigir verificação de identidade ou forma de pagamento no cadastro, e disponibilidade de capacidade pode variar por região. Isso não será confundido com autorização para contratar recursos pagos.

### 15.4 Backup

- cópia diária do banco;
- retenção rotativa de sete cópias diárias e quatro semanais, desde que dentro da franquia;
- envio para Object Storage, separado do disco da VM;
- teste mensal de restauração em banco isolado;
- backup manual antes de migrações e fechamentos estruturais;
- segredos fora do arquivo de backup e fora do repositório.

## 16. Plano de contingência para mudanças nos planos gratuitos

Planos gratuitos podem mudar. Para evitar aprisionamento:

| Se ocorrer | Resposta planejada |
|---|---|
| OCI não disponibilizar uma VM A1 | Usar a VM gratuita elegível de outro provedor ou um computador próprio sempre ligado |
| DuckDNS ficar indisponível | Trocar apenas o registro de endereço; Caddy e a aplicação permanecem iguais |
| GitHub alterar a franquia de automação | Executar `pnpm check` e `pnpm deploy` localmente |
| Docker Desktop deixar de se enquadrar no uso gratuito | Usar Docker Engine no Linux ou Podman mantendo o padrão OCI dos contêineres |
| O banco precisar mudar de servidor | Restaurar o `pg_dump` em outro PostgreSQL e alterar uma variável de ambiente |
| O volume de usuários superar a VM gratuita | Medir o gargalo antes de decidir por divisão de processos ou recurso pago opcional |

Nenhuma dessas trocas exige mudar as regras de negócio.

## 17. Alternativas não escolhidas para a v1.0

| Alternativa | Motivo para não usar agora |
|---|---|
| Construtores de bot sem código | Não oferecem transações, auditoria e estados suficientes para as regras aprovadas |
| Firebase ou banco somente documental | As relações, vagas, contratos, ligas e correções favorecem integridade relacional |
| Banco gerenciado gratuito como dependência de produção | Limites e política de disponibilidade podem mudar; o PostgreSQL próprio permanece portátil |
| PaaS gratuito que suspende instâncias | É incompatível com a conexão contínua e os prazos do bot |
| Microsserviços | Aumentariam implantação, comunicação e depuração sem benefício na escala inicial |
| Redis e outra fila separada | O pg-boss já atende aos prazos usando o PostgreSQL existente |
| Kubernetes | Complexidade e consumo desnecessários para uma aplicação e um servidor Discord |
| TypeScript como linguagem obrigatória de autoria | Aumentaria o esforço inicial; JavaScript com JSDoc atende ao nível atual e à decisão aprovada |
| Next.js | O painel é administrativo e não precisa de renderização para mecanismos de busca; React + Vite é menor e mais simples |

## 18. Etapas de implementação

As etapas são concluídas por critério de aceite, não por data arbitrária.

### Etapa 0 — Fundação

- repositório, pastas, comandos e documentação;
- Docker Compose e PostgreSQL;
- configuração segura e validação de ambiente;
- logs, Biome, Vitest e GitHub Actions;
- conexão mínima do bot em servidor de testes;
- catálogos português/espanhol;
- auditoria, tarefas e caixa de saída básicas.

### Etapa 1 — Perfil e ranque de jogadores

- criação de perfil e posição;
- MMR, faixas, inatividade, saída e retorno;
- placar fixo e paginação;
- lançamentos e testes dos cálculos.

### Etapa 2 — Clubes e ranque de clubes

- criação, consentimento, aprovação e provisionamento;
- membros, liderança, saída, remoção e dissolução;
- ligas, lista de espera, Pontos de Clube e fechamento mensal.

### Etapa 3 — Contratações

- candidatura, votação e painel privado;
- contratos, prazo, assinatura e transferência;
- concorrência da última vaga e regularização de liderança.

### Etapa 4 — Partidas comuns

- filas 5v5 e 6v6;
- check-in, prontidão, times e sala;
- canais temporários e transcrição;
- votação, MMR, penalidades, análise e correção.

### Etapa 5 — Campeonatos no Discord

- criação, inscrições e congelamento em oito clubes;
- chave de dois dias, horários e check-in;
- escalações, reservas, W.O. e resultados;
- premiação, Pontos de Clube, MMR e recuperação após reinício.

### Etapa 6 — Painel web

- OAuth2 e autorização;
- visão da chave e agenda;
- controles do proprietário e do organizador;
- atualização segura dos mesmos dados usados pelo Discord.

### Etapa 7 — Produção gratuita

- VM, HTTPS, endereço e Docker Compose;
- backup e restauração;
- monitoramento por logs e alertas no Discord;
- simulação de reinício e falhas parciais;
- manual operacional para uma pessoa não especialista.

## 19. Forma de colaboração durante a construção

Para tornar o processo compreensível:

- cada etapa começará com o resultado esperado em linguagem comum;
- mudanças serão pequenas e testáveis;
- o código complexo virá acompanhado de explicação e teste;
- cada entrega indicará exatamente o que testar no Discord;
- erros serão apresentados com causa provável e ação recomendada;
- nenhuma ferramenta nova será adicionada sem explicar sua finalidade;
- decisões novas serão registradas antes de alterar a regra implementada.

O objetivo não é exigir que o responsável aprenda toda a infraestrutura. Ele deverá conseguir iniciar, testar, consultar o banco, ver logs, fazer backup e publicar usando os comandos documentados.

## 20. Registro de aprovação da arquitetura

O responsável aprovou explicitamente esta arquitetura em 22/07/2026, confirmando:

1. JavaScript com JSDoc como linguagem de autoria, sem exigir que o responsável programe em TypeScript;
2. monólito modular com servidor, painel e PostgreSQL;
3. painel React + Vite + Mantine;
4. desenvolvimento e implantação por Docker Compose;
5. Oracle Cloud Always Free como primeira opção de hospedagem;
6. PostgreSQL hospedado na mesma VM na v1.0, com backup externo;
7. GitHub Free, VS Code e GitHub Desktop como ambiente principal;
8. implantação inicial manual por um comando, depois dos testes;
9. nenhuma dependência obrigatória de ferramenta paga.

A arquitetura está congelada como versão 1.0. A **Etapa 0 — Fundação** está autorizada, sem antecipar a implementação completa das regras de negócio.

## 21. Referências oficiais consultadas

- [Node.js — versões e política LTS](https://nodejs.org/en/about/previous-releases)
- [discord.js — documentação e requisito de Node.js](https://discord.js.org/docs/packages/discord.js/main)
- [pnpm — velocidade, economia de disco e workspaces](https://pnpm.io/)
- [Fastify — framework web](https://fastify.io/)
- [PostgreSQL — versões suportadas](https://www.postgresql.org/support/versioning/)
- [Prisma ORM — visão geral](https://www.prisma.io/docs/orm)
- [React — documentação](https://react.dev/)
- [Vite — guia oficial](https://vite.dev/guide/)
- [Mantine — componentes e integração com Vite](https://mantine.dev/getting-started/)
- [Zod — validação de esquemas](https://zod.dev/)
- [pg-boss — tarefas persistentes no PostgreSQL](https://github.com/timgit/pg-boss)
- [Pino — logs para Node.js](https://getpino.io/)
- [Vitest — testes](https://vitest.dev/)
- [Biome — formatação e análise](https://biomejs.dev/)
- [Bruno — cliente de API local e integrado ao Git](https://www.usebruno.com/)
- [VS Code — licença de uso gratuito](https://code.visualstudio.com/docs/supporting/faq)
- [GitHub Free — recursos e preços](https://github.com/pricing)
- [GitHub Desktop — fluxo visual](https://github.com/apps/desktop)
- [Docker Compose — aplicações com múltiplos contêineres](https://docs.docker.com/compose/)
- [Docker Desktop — condições de uso gratuito](https://docs.docker.com/subscription/desktop-license/)
- [Oracle Cloud — Free Tier](https://www.oracle.com/cloud/free/)
- [OCI — recursos Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- [Caddy — HTTPS automático](https://caddyserver.com/docs/automatic-https)
- [DuckDNS — DNS dinâmico gratuito](https://www.duckdns.org/)
- [Ubuntu — ciclo de suporte](https://ubuntu.com/about/release-cycle)

---

**Decisão registrada:** arquitetura aprovada como base da v1.0; Etapa 0 autorizada com versões travadas, documentação em português e custo obrigatório de R$ 0.
