import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ChannelType, PermissionFlagsBits } from "discord.js";

/**
 * Provisionamento automático inicial do servidor Discord: cria, na primeira vez que o SOPO
 * conecta com um banco de dados disponível, todos os cargos, categorias e canais necessários
 * para o projeto (incluindo os reservados para funções ainda não construídas, como campeonato e
 * partidas). Depois de concluído com sucesso, o resultado fica marcado em `SystemSetting` e esta
 * rotina nunca mais executa — mesmo que o bot seja reiniciado muitas vezes — para não recriar nem
 * duplicar recursos.
 *
 * Segue o mesmo princípio de `provisionClub` em clubs.js ao procurar um recurso já existente
 * antes de criar um novo, mas com uma etapa extra: para cada recurso, a ordem de busca é (1) o
 * identificador já registrado nesta própria rotina (retomada depois de uma queda), (2) o
 * identificador já configurado no `.env` atual (reaproveita uma configuração manual anterior,
 * mesmo que o nome do recurso no Discord seja diferente do nome que esta rotina usaria), (3) um
 * recurso com o nome esperado já existente no servidor, e só então (4) criar um novo. Cada
 * recurso criado ou reaproveitado é gravado imediatamente em `SystemSetting`, então uma queda no
 * meio do processo é retomada do ponto exato onde parou, sem duplicar o que já foi criado.
 */

export const BOOTSTRAP_SETTING_KEY = "discord.bootstrap";

// Estado separado (fora do BOOTSTRAP_SETTING_KEY, que é travado após a 1ª execução) para os canais
// de comando `/criar-clube` e `/entrar-clube`: precisam existir e ter a ajuda fixada em TODO boot,
// inclusive em servidores já provisionados antes da 1.15.19. Guarda o id do canal club-creation e
// os ids das mensagens de ajuda fixadas, para reaproveitá-los sem duplicar.
export const COMMAND_CHANNELS_SETTING_KEY = "discord.commandChannels";

const CLUB_CREATION_CHANNEL_NAME = "criar-clube";
const CLUB_CREATION_CHANNEL_LEGACY_NAME = "club-creation";
const MATCH_COMMAND_CHANNEL_NAME = "partidas";
const MATCH_COMMAND_CHANNEL_LEGACY_NAME = "matches";

const OUTPUT_PATH = fileURLToPath(new URL("../../../../.env.discord-generated", import.meta.url));

const REASON = "SOPO: provisionamento automático inicial";

const HELP_POST_COLOR = 0x2986cc;

/** Ajuda fixada nos canais de comando (1.15.19). Trilíngue num só lugar (o canal é compartilhado,
 * não é por idioma como os fóruns de ajuda). */
const COMMAND_HELP = {
  clubCreation: {
    en: {
      title: "🏟️ Create your club here",
      body:
        "Run **/criar-clube** in this channel. The bot opens a **private thread** just for you and " +
        "guides the whole thing: pick a name (3–24 characters) and a colour, invite **4 players** and " +
        "choose **2 directors**. Everyone accepts within 15 minutes, then the `ADMIN`s are pulled into " +
        "your thread to approve or reject **right there**. On approval your club's role and its private " +
        "text & voice channels are created automatically.\n\n" +
        "You can't create a club if you already belong to one. See the **help forum** for the full rules.",
    },
    pt: {
      title: "🏟️ Crie seu clube aqui",
      body:
        "Use **/criar-clube** neste canal. O bot abre um **tópico privado** só para você e conduz tudo: " +
        "escolha um nome (3–24 caracteres) e uma cor, convide **4 jogadores** e escolha **2 diretores**. " +
        "Todos aceitam em até 15 minutos e então os `ADMIN` são inseridos no seu tópico para aprovar ou " +
        "reprovar **ali mesmo**. Aprovado, o cargo do clube e os canais privados de texto e voz são " +
        "criados automaticamente.\n\n" +
        "Você não pode criar um clube se já pertence a um. Veja o **fórum de ajuda** para as regras completas.",
    },
    es: {
      title: "🏟️ Crea tu club aquí",
      body:
        "Usa **/criar-clube** en este canal. El bot abre un **hilo privado** solo para ti y guía todo: " +
        "elige un nombre (3–24 caracteres) y un color, invita a **4 jugadores** y elige **2 directores**. " +
        "Todos aceptan en 15 minutos y luego los `ADMIN` son insertados en tu hilo para aprobar o " +
        "rechazar **allí mismo**. Al aprobar, el rol del club y sus canales privados de texto y voz se " +
        "crean automáticamente.\n\n" +
        "No puedes crear un club si ya perteneces a uno. Mira el **foro de ayuda** para las reglas completas.",
    },
  },
  hiring: {
    en: {
      title: "🤝 Join a club here",
      body:
        "Run **/entrar-clube** in this channel. The bot opens a **private thread** and walks you through " +
        "picking a club and your position. The club's directors then vote in a private thread; once " +
        "approved you have **24 hours** to sign.\n\n" +
        "You can only have one application open at a time. See the **help forum** for the full rules.",
    },
    pt: {
      title: "🤝 Entre em um clube aqui",
      body:
        "Use **/entrar-clube** neste canal. O bot abre um **tópico privado** e te guia na escolha do " +
        "clube e da posição. Os diretores do clube votam num tópico privado; aprovado, você tem " +
        "**24 horas** para assinar.\n\n" +
        "Você só pode ter uma candidatura aberta por vez. Veja o **fórum de ajuda** para as regras completas.",
    },
    es: {
      title: "🤝 Únete a un club aquí",
      body:
        "Usa **/entrar-clube** en este canal. El bot abre un **hilo privado** y te guía para elegir club " +
        "y posición. Los directores del club votan en un hilo privado; al aprobar, tienes **24 horas** " +
        "para firmar.\n\n" +
        "Solo puedes tener una candidatura abierta a la vez. Mira el **foro de ayuda** para las reglas completas.",
    },
  },
  match: {
    en: {
      title: "🎮 Start a match here",
      body:
        "Run **/partida** in this channel and pick the size (5v5 / 6v6) and mode (MIX / NORMAL). The bot " +
        "opens a **public thread** for the queue and everyone joins there. When it fills, check-in and " +
        "team formation happen in the thread; at the end, the highest-MMR player reports the result and " +
        "the other team can contest.\n\n" +
        "See the **help forum** (Mix match / Normal match) for the full rules.",
    },
    pt: {
      title: "🎮 Abra uma partida aqui",
      body:
        "Use **/partida** neste canal e escolha o tamanho (5v5 / 6v6) e o modo (MIX / NORMAL). O bot abre " +
        "um **tópico público** para a fila e todo mundo entra por lá. Quando enche, o check-in e a " +
        "formação dos times acontecem no tópico; no fim, o jogador de maior MMR informa o resultado e o " +
        "outro time pode contestar.\n\n" +
        "Veja o **fórum de ajuda** (Partida Mix / Partida Normal) para as regras completas.",
    },
    es: {
      title: "🎮 Abre un partido aquí",
      body:
        "Usa **/partida** en este canal y elige el tamaño (5v5 / 6v6) y el modo (MIX / NORMAL). El bot abre " +
        "un **hilo público** para la cola y todos entran allí. Cuando se llena, el check-in y la formación " +
        "de equipos ocurren en el hilo; al final, el jugador de mayor MMR informa el resultado y el otro " +
        "equipo puede impugnar.\n\n" +
        "Mira el **foro de ayuda** (Partida Mix / Partida Normal) para las reglas completas.",
    },
  },
};

/** @param {{ en: { title: string, body: string }, pt: { title: string, body: string }, es: { title: string, body: string } }} topic */
function buildCommandHelpEmbeds(topic) {
  return [
    { color: HELP_POST_COLOR, title: `🇺🇸 ${topic.en.title}`, description: topic.en.body },
    { color: HELP_POST_COLOR, title: `🇧🇷 ${topic.pt.title}`, description: topic.pt.body },
    { color: HELP_POST_COLOR, title: `🇪🇸 ${topic.es.title}`, description: topic.es.body },
  ];
}

/** Cargos globais. Os nomes seguem exatamente o que já era pedido manualmente em
 * docs/CONFIGURAR_DISCORD.md, para que um servidor já configurado à mão seja reconhecido pelo
 * nome em vez de duplicado. `configId` lê o identificador já salvo no `.env` atual, quando
 * existir — tem prioridade sobre a busca por nome. */
const ROLE_PLAN = [
  { key: "adminRoleId", name: "ADMIN", hoist: true, configId: (c) => c?.clubs?.adminRoleId },
  { key: "founderRoleId", name: "FUNDADOR", hoist: true, configId: (c) => c?.clubs?.founderRoleId },
  { key: "boardRoleId", name: "DIRETORIA", hoist: true, configId: (c) => c?.clubs?.boardRoleId },
  {
    key: "goalkeeperRoleId",
    name: "Goleiro",
    hoist: false,
    configId: (c) => c?.playerRanking?.positionRoleIds?.GOALKEEPER,
  },
  {
    key: "defenderRoleId",
    name: "Defensor",
    hoist: false,
    configId: (c) => c?.playerRanking?.positionRoleIds?.DEFENDER,
  },
  {
    key: "midfielderRoleId",
    name: "Meio-campista",
    hoist: false,
    configId: (c) => c?.playerRanking?.positionRoleIds?.MIDFIELDER,
  },
  {
    key: "forwardRoleId",
    name: "Atacante",
    hoist: false,
    configId: (c) => c?.playerRanking?.positionRoleIds?.FORWARD,
  },
  {
    key: "englishRoleId",
    name: "INGLÊS",
    hoist: false,
    configId: (c) => c?.clubs?.englishRoleId ?? c?.playerRanking?.englishRoleId,
  },
  {
    key: "portugueseRoleId",
    name: "PORTUGUÊS",
    hoist: false,
    configId: (c) => c?.clubs?.portugueseRoleId ?? c?.playerRanking?.portugueseRoleId,
  },
  {
    key: "spanishRoleId",
    name: "ESPANHOL",
    hoist: false,
    configId: (c) => c?.clubs?.spanishRoleId ?? c?.playerRanking?.spanishRoleId,
  },
  // Reservados para o campeonato (RF-CAM), ainda não construído: `ORGANIZADOR` administra os
  // campeonatos e `CAMP` marca o público das mensagens de campeonato. Criados agora para o
  // servidor já nascer completo.
  {
    key: "organizerRoleId",
    name: "ORGANIZADOR",
    hoist: true,
    configId: (c) => c?.championship?.organizerRoleId,
  },
  {
    key: "champRoleId",
    name: "CAMP",
    hoist: false,
    configId: (c) => c?.championship?.champRoleId,
  },
];

/**
 * Permissões de um canal só-de-botões: qualquer pessoa pode ver o canal e ler o histórico (para
 * enxergar o painel e clicar nos botões), mas ninguém além do bot e do `ADMIN` pode escrever
 * texto ali — a interação é feita inteiramente pelos botões do painel fixado pelo bot, sem
 * bate-papo livre no canal.
 * @param {any} roles @param {string} botId @param {string} everyoneId
 */
function buttonsOnlyChannelOverwrites(roles, botId, everyoneId) {
  return [
    {
      id: everyoneId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
      deny: [PermissionFlagsBits.SendMessages],
    },
    {
      id: roles.adminRoleId.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels,
      ],
    },
  ];
}

/** Canais de texto avulsos (fora de qualquer categoria). Nomes em inglês, conforme pedido. */
const TEXT_CHANNEL_PLAN = [
  {
    key: "rankingChannelId",
    name: "placar-mundial",
    legacyName: "world-score",
    private: false,
    overwrites: buttonsOnlyChannelOverwrites,
    configId: (c) => c?.playerRanking?.channelId,
    note: "Só-de-botões: ninguém além do bot e do ADMIN escreve texto, tudo é feito pelo painel.",
  },
  {
    key: "adminChannelId",
    name: "aprovar-clubes",
    legacyName: "club-approval",
    private: true,
    configId: (c) => c?.clubs?.adminChannelId,
  },
  {
    key: "clubRankingChannelId",
    name: "ranque-de-clubes",
    legacyName: "club-ranking",
    private: false,
    overwrites: buttonsOnlyChannelOverwrites,
    configId: (c) => c?.clubs?.clubRankingChannelId,
    note: "Painel público do ranque de clubes (RF-CLB-005). Só-de-botões, igual ao world-score.",
  },
  {
    key: "clubSigningsChannelId",
    name: "contratacoes",
    legacyName: "club-signings",
    private: false,
    configId: (c) => c?.clubs?.clubSigningsChannelId,
    note: "Canal CONTRATAÇÃO: aqui o bot cria as threads privadas de contratação (RF-CON-003).",
  },
  // Reservados para o campeonato (RF-CAM), ainda sem efeito: `campeonato` é o canal público das
  // mensagens de campeonato (RF-CAM-004); `fundadores` (FUNDADORES) é onde organizadores e fundadores
  // negociam confrontos e horários (RF-CAM-009), restrito a `FUNDADOR`, `ORGANIZADOR` e `ADMIN`.
  {
    key: "championshipChannelId",
    name: "campeonato",
    legacyName: "championship",
    private: false,
    configId: (c) => c?.championship?.channelId,
    note: "Canal de campeonato (RF-CAM-004): reservado, ainda sem efeito.",
  },
  {
    key: "foundersChannelId",
    name: "fundadores",
    legacyName: "founders",
    private: false,
    overwrites: (roles, botId, everyoneId) => [
      { id: everyoneId, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: roles.founderRoleId.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
      {
        id: roles.organizerRoleId.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
      {
        id: roles.adminRoleId.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
      {
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageChannels,
        ],
      },
    ],
    configId: (c) => c?.championship?.foundersChannelId,
    note: "Canal FUNDADORES (RF-CAM-009): reservado, negociação de confrontos/horários.",
  },
];

/**
 * Categorias por idioma. Conforme pedido, as comunidades de português e espanhol foram mescladas
 * numa única categoria "ES - BR" (os dois cargos de idioma enxergam a categoria), enquanto o
 * inglês fica em "EN". Cada categoria reúne a estrutura básica de convívio (bate-papo de texto e
 * de voz) e cinco recursos por idioma: um canal `help-chat`/`ajuda-chat` de bate-papo livre logo
 * acima do fórum de ajuda (já que ninguém além do bot pode abrir posts no fórum — este canal é
 * onde os membros efetivamente pedem ajuda e se ajudam), o próprio fórum de ajuda (com posts
 * explicativos criados pelo bot), um fórum de contratação (onde as candidaturas RF-CON são
 * abertas), um fórum de partida (onde um post `/partida` abre uma fila, RF-PAR-001 — antes era um
 * único fórum global "ORGANIZAR PARTIDA", agora um por idioma, igual ao de contratação) e um
 * canal "procurar time" para juntar gente para jogar. `roleKeys` lista todos os cargos de idioma
 * que enxergam a categoria.
 */
const LANGUAGE_CATEGORY_PLAN = [
  {
    key: "en",
    name: "EN",
    roleKeys: ["englishRoleId"],
    helpChatName: "help-chat",
    helpForumName: "help",
    hiringForumName: "join-a-club",
    matchForumName: "start-a-match",
    findTeamName: "find-a-team",
  },
  {
    key: "es-br",
    name: "ES - BR",
    roleKeys: ["portugueseRoleId", "spanishRoleId"],
    helpChatName: "ajuda-chat",
    helpForumName: "ajuda-ayuda",
    hiringForumName: "entrar-no-clube",
    matchForumName: "organizar-partida",
    findTeamName: "procurar-time",
  },
];

/** Mensagem única (idempotente) publicada pelo bot no canal `help-chat`/`ajuda-chat` ao criá-lo,
 * explicando o propósito do canal — já que ninguém além do bot publica posts no fórum de ajuda ao
 * lado, este é o lugar para perguntas e ajuda mútua entre membros. */
const HELP_CHAT_INTRO = {
  en: {
    title: "💬 Need help? Ask here",
    body:
      "This channel is for questions and mutual help — anyone can post and reply here anytime.\n\n" +
      "The **help forum** right below has one reference post per topic (Scores, Club ranking, " +
      "Championship, Clubs, Club founder, Mix match, Normal match, Hiring), with the rules of each " +
      "one, published by the bot. You can reply inside those posts too, but only the bot opens new " +
      "ones — for open conversation and questions, use this channel.",
  },
  pt: {
    title: "💬 Precisa de ajuda? Pergunte aqui",
    body:
      "Este canal é para perguntas e ajuda mútua — qualquer pessoa pode postar e responder aqui a " +
      "qualquer momento.\n\n" +
      "O **fórum de ajuda** logo abaixo tem um post de referência por tópico (Scores, Ranking de " +
      "clubes, Campeonato, Clubes, Fundador de clube, Partida Mix, Partida Normal, Contratação), " +
      "com as regras de cada um, publicado pelo bot. Você também pode responder dentro desses " +
      "posts, mas só o bot abre posts novos — para conversa livre e perguntas, use este canal.",
  },
  es: {
    title: "💬 ¿Necesitas ayuda? Pregunta aquí",
    body:
      "Este canal es para preguntas y ayuda mutua — cualquier persona puede publicar y responder " +
      "aquí en cualquier momento.\n\n" +
      "El **foro de ayuda** justo abajo tiene una publicación de referencia por tema (Scores, " +
      "Ranking de clubes, Campeonato, Clubes, Fundador de club, Partida Mix, Partida Normal, " +
      "Contratación), con las reglas de cada uno, publicada por el bot. También puedes responder " +
      "dentro de esas publicaciones, pero solo el bot abre publicaciones nuevas — para " +
      "conversación libre y preguntas, usa este canal.",
  },
};

/**
 * Tópicos que o bot publica em cada fórum de ajuda, um post por tópico. No fórum EN sai só o texto
 * em inglês; no fórum ES - BR saem os textos em português e em espanhol (um embed para cada). Cada
 * post diz ONDE cada ação é feita (canal/fórum) e traz as REGRAS e requisitos daquela função,
 * conforme docs/SOPO_ESPECIFICACAO_REQUISITOS_v1.0.md. Campeonato, Partida Mix e Partida Normal
 * ainda não foram construídos — os posts já trazem as regras previstas, marcadas como "em breve".
 */
const HELP_TOPICS = [
  {
    key: "scores",
    title: {
      en: "Scores — MMR & ranking",
      pt: "Scores — MMR e ranking",
      es: "Scores — MMR y ranking",
    },
    body: {
      en:
        "**Where:** the `placar-mundial` channel (buttons only — the panel does everything).\n\n" +
        "**How it works:** press **Create profile**, pick exactly one position (Goalkeeper, Defender, Midfielder or Forward) and you start at **500 MMR**, Amateur rank. Use **My score** or **Search player** to look anyone up.\n\n" +
        "**Rules:**\n" +
        "• MMR only changes from matches organised by the bot; the minimum is 0.\n" +
        "• Ranks: Amateur 0–699, Academy 700–999, Semi-Pro 1000–1299, Professional 1300–1599, Star 1600–1899, World Class 1900+.\n" +
        "• You can change your position anytime from the panel, except while you're in an active match.\n" +
        "• Ranking ties break by: most wins, then win rate, then fewer losses, then the oldest profile.\n" +
        "• 30 days without a finished match hides you from the World Score (your data is kept); you return automatically after your next match.\n" +
        "• Leaving the server anonymises your profile for good — coming back means a fresh profile at 500 MMR.",
      pt:
        "**Onde:** o canal `placar-mundial` (só de botões — o painel faz tudo).\n\n" +
        "**Como funciona:** aperte **Criar perfil**, escolha exatamente uma posição (Goleiro, Defensor, Meio-campista ou Atacante) e você começa com **500 de MMR**, no ranque Amador. Use **Meu score** ou **Pesquisar jogador** para consultar qualquer um.\n\n" +
        "**Regras:**\n" +
        "• O MMR só muda com partidas organizadas pelo bot; o mínimo é 0.\n" +
        "• Ranques: Amador 0–699, Base 700–999, Semiprofissional 1000–1299, Profissional 1300–1599, Craque 1600–1899, Seleção 1900+.\n" +
        "• Você pode trocar de posição a qualquer momento pelo painel, exceto durante uma partida ativa.\n" +
        "• Empate no ranking decide por: mais vitórias, depois aproveitamento, depois menos derrotas, depois o perfil mais antigo.\n" +
        "• 30 dias sem uma partida concluída escondem você do World Score (seus dados são mantidos); você volta sozinho após a próxima partida.\n" +
        "• Sair do servidor anonimiza seu perfil para sempre — voltar significa um perfil novo com 500 de MMR.",
      es:
        "**Dónde:** el canal `placar-mundial` (solo botones — el panel hace todo).\n\n" +
        "**Cómo funciona:** pulsa **Crear perfil**, elige exactamente una posición (Portero, Defensor, Mediocampista o Delantero) y empiezas con **500 de MMR**, en el rango Aficionado. Usa **Mi score** o **Buscar jugador** para consultar a cualquiera.\n\n" +
        "**Reglas:**\n" +
        "• El MMR solo cambia con partidos organizados por el bot; el mínimo es 0.\n" +
        "• Rangos: Aficionado 0–699, Cantera 700–999, Semiprofesional 1000–1299, Profesional 1300–1599, Crack 1600–1899, Selección 1900+.\n" +
        "• Puedes cambiar de posición cuando quieras desde el panel, excepto durante un partido activo.\n" +
        "• El empate en el ranking se decide por: más victorias, luego rendimiento, luego menos derrotas, luego el perfil más antiguo.\n" +
        "• 30 días sin un partido concluido te ocultan de la Clasificación Mundial (tus datos se guardan); vuelves solo tras tu próximo partido.\n" +
        "• Salir del servidor anonimiza tu perfil para siempre — volver significa un perfil nuevo con 500 de MMR.",
    },
  },
  {
    key: "club-ranking",
    title: {
      en: "Club ranking & leagues",
      pt: "Ranking de clubes e ligas",
      es: "Ranking de clubes y ligas",
    },
    body: {
      en:
        "**Where:** the `ranque-de-clubes` channel (buttons only) shows one always-updated image panel of every league, 8 clubs per page.\n\n" +
        "**Rules:**\n" +
        "• Four leagues: Supreme (1st Division, top), Elite (2nd), Access (3rd) and Base (4th), up to 8 clubs each. Every new club starts in the Base League — or under **No league** if the leagues are full.\n" +
        "• Club points come **only** from championship matches: a win gives +1 and a title adds a +3 bonus on top of its wins. Mix and Normal matches never give club points.\n" +
        "• Leagues reorganise **every week**: the 1st place of each league goes up and the last goes down, one-for-one.\n" +
        "• Club points reset **every 2 months** to avoid an unreachable leader — but clubs stay in their current league.\n" +
        "• A move across a border only happens if both leagues have at least 5 active clubs; a brand-new club must exist for 7 days before it can be promoted.\n" +
        "• Tiebreak order: titles, then match wins, then goal difference, then goals scored, then an auditable draw.",
      pt:
        "**Onde:** o canal `ranque-de-clubes` (só de botões) mostra um painel em imagem, sempre atualizado, de todas as ligas, 8 clubes por página.\n\n" +
        "**Regras:**\n" +
        "• Quatro ligas: Suprema (1ª Divisão, topo), Elite (2ª), Acesso (3ª) e Base (4ª), até 8 clubes cada. Todo clube novo começa na Liga de Base — ou como **Sem liga** se as ligas estiverem cheias.\n" +
        "• Os pontos de clube vêm **só** de partidas de campeonato: a vitória dá +1 e o título soma um bônus de +3 além das vitórias. Partidas Mix e Normal nunca dão pontos de clube.\n" +
        "• As ligas se reorganizam **a cada semana**: o 1º de cada liga sobe e o último desce, um por um.\n" +
        "• Os pontos de clube são zerados **a cada 2 meses** para evitar um líder inalcançável — mas os clubes permanecem na liga atual.\n" +
        "• A troca numa fronteira só ocorre se as duas ligas tiverem pelo menos 5 clubes ativos; um clube recém-criado precisa de 7 dias de existência para ser promovido.\n" +
        "• Desempate: títulos, depois vitórias, depois saldo de gols, depois gols marcados, depois sorteio auditável.",
      es:
        "**Dónde:** el canal `ranque-de-clubes` (solo botones) muestra un panel en imagen, siempre actualizado, de todas las ligas, 8 clubes por página.\n\n" +
        "**Reglas:**\n" +
        "• Cuatro ligas: Suprema (1.ª, la más alta), Élite (2.ª), Ascenso (3.ª) y Base (4.ª), hasta 8 clubes cada una. Todo club nuevo empieza en la Liga de Base — o como **Sin liga** si las ligas están llenas.\n" +
        "• Los puntos de club vienen **solo** de partidos de campeonato: la victoria da +1 y el título suma un bono de +3 además de las victorias. Los partidos Mix y Normal nunca dan puntos de club.\n" +
        "• Las ligas se reorganizan **cada semana**: el 1º de cada liga sube y el último baja, uno por uno.\n" +
        "• Los puntos de club se reinician **cada 2 meses** para evitar un líder inalcanzable — pero los clubes permanecen en su liga actual.\n" +
        "• El cambio en una frontera solo ocurre si ambas ligas tienen al menos 5 clubes activos; un club recién creado necesita 7 días de existencia para ser ascendido.\n" +
        "• Desempate: títulos, luego victorias, luego diferencia de goles, luego goles marcados, luego sorteo auditable.",
    },
  },
  {
    key: "championship",
    title: {
      en: "Championship",
      pt: "Campeonato",
      es: "Campeonato",
    },
    body: {
      en:
        "**Where:** everything runs from the `campeonato` channel. Its pinned panel has the buttons — **Create championship** (organisers), **Enrol my club** (founders), **Set my club's lineup**, **Organiser panel**, and **Get pings (CAMP)**. Live scoreboard is posted here and pings `@CAMP` (not everyone), so tap **Get pings** to follow. Founders agree on times in the per-championship founders channel the bot creates.\n\n" +
        "**How it flows:** organiser creates the championship (language + modality) → founders press **Enrol my club** → organiser approves/rejects each entry (the 8th approval freezes it) → organiser draws the bracket and a founders-only channel opens → organiser sets each match time and **publishes** → at kick-off the organiser opens check-in, players confirm presence, the room name/password go to both clubs → each club reports the result; matching reports apply it, mismatched ones go to the organiser.\n\n" +
        "**Rules:**\n" +
        "• Run by the `ORGANIZADOR` role — not `ADMIN`. Any organiser can manage it, so they can take turns. One championship per language at a time.\n" +
        "• Only a **founder** can enter their club, and only if it's active (not under regularization) with at least 5 members for 5v5 or 6 for 6v6. The **organiser** can also enrol a club directly from their panel and remove a confirmed club there while enrolment is still open (before the bracket is drawn).\n" +
        "• 8 clubs, 7 matches over 2 days in a bracket of two sides of four. Lineup: 5 or 6 starters plus up to 3 reserves; only players who confirm check-in earn or lose MMR.\n" +
        "• Scoring: a win gives +1 club point and the title adds +3; winners get +40 MMR, losers −20 MMR (never below 0). A walkover gives the opponent +1 and no MMR. **Club points come only from championships.**",
      pt:
        "**Onde:** tudo acontece a partir do canal `campeonato`. O painel fixado tem os botões — **Criar campeonato** (organizadores), **Inscrever meu clube** (fundadores), **Escalar meu clube**, **Painel do organizador** e **Receber avisos (CAMP)**. O placar ao vivo é publicado ali e marca `@CAMP` (não o everyone), então toque em **Receber avisos** para acompanhar. Os fundadores combinam os horários no canal de fundadores que o bot cria para cada campeonato.\n\n" +
        "**Como funciona:** o organizador cria o campeonato (idioma + modalidade) → os fundadores tocam em **Inscrever meu clube** → o organizador aprova/reprova cada inscrição (a 8ª aprovação congela) → o organizador sorteia a chave e abre o canal só dos fundadores → o organizador define o horário de cada partida e **publica** → no horário, o organizador abre o check-in, os jogadores confirmam presença, o nome/senha da sala vão para os dois clubes → cada clube registra o resultado; registros iguais aplicam, divergentes vão para o organizador.\n\n" +
        "**Regras:**\n" +
        "• Gerido pelo cargo `ORGANIZADOR` — não pelo `ADMIN`. Qualquer organizador pode gerir, para se revezarem. Um campeonato por idioma de cada vez.\n" +
        "• Só o **fundador** inscreve o próprio clube, e apenas se ele estiver ativo (sem regularização) e com pelo menos 5 membros no 5v5 ou 6 no 6v6. O **organizador** também pode inscrever um clube direto pelo painel e remover um clube confirmado por lá enquanto as inscrições estiverem abertas (antes de sortear a chave).\n" +
        "• 8 clubes, 7 partidas em 2 dias, numa chave de dois lados de quatro. Escalação: 5 ou 6 titulares e até 3 reservas; só quem confirma o check-in ganha ou perde MMR.\n" +
        "• Pontuação: a vitória dá +1 ponto de clube e o título soma +3; vencedores ganham +40 de MMR e perdedores perdem 20 (nunca abaixo de 0). Um W.O. dá +1 ao adversário e nenhum MMR. **Pontos de clube vêm só de campeonatos.**",
      es:
        "**Dónde:** todo ocurre desde el canal `campeonato`. Su panel fijado tiene los botones — **Crear campeonato** (organizadores), **Inscribir mi club** (fundadores), **Alinear mi club**, **Panel del organizador** y **Recibir avisos (CAMP)**. El marcador en vivo se publica ahí y menciona `@CAMP` (no a todos), así que toca **Recibir avisos** para seguirlo. Los fundadores acuerdan los horarios en el canal de fundadores que el bot crea para cada campeonato.\n\n" +
        "**Cómo funciona:** el organizador crea el campeonato (idioma + modalidad) → los fundadores tocan **Inscribir mi club** → el organizador aprueba/rechaza cada inscripción (la 8ª aprobación la congela) → el organizador sortea la llave y abre el canal solo de fundadores → el organizador fija el horario de cada partido y **publica** → a la hora, el organizador abre el check-in, los jugadores confirman presencia, el nombre/contraseña de la sala van a los dos clubes → cada club registra el resultado; registros iguales lo aplican, los que difieren van al organizador.\n\n" +
        "**Reglas:**\n" +
        "• Gestionado por el rol `ORGANIZADOR` — no el `ADMIN`. Cualquier organizador puede gestionarlo, para turnarse. Un campeonato por idioma a la vez.\n" +
        "• Solo el **fundador** inscribe su propio club, y solo si está activo (sin regularización) y con al menos 5 miembros en 5v5 o 6 en 6v6. El **organizador** también puede inscribir un club directamente desde su panel y quitar un club confirmado ahí mientras las inscripciones estén abiertas (antes de sortear la llave).\n" +
        "• 8 clubes, 7 partidos en 2 días, en una llave de dos lados de cuatro. Alineación: 5 o 6 titulares y hasta 3 suplentes; solo quien confirma el check-in gana o pierde MMR.\n" +
        "• Puntuación: la victoria da +1 punto de club y el título suma +3; los ganadores reciben +40 de MMR y los perdedores pierden 20 (nunca por debajo de 0). Un W.O. da +1 al rival y ningún MMR. **Los puntos de club vienen solo de campeonatos.**",
    },
  },
  {
    key: "club",
    title: { en: "Clubs", pt: "Clubes", es: "Clubes" },
    body: {
      en:
        "**Where:** run `/criar-clube` (also `/create-club`, `/crear-club`) in the **club-creation** channel. The bot opens a private thread and walks you through the whole setup right there.\n\n" +
        "**Rules:**\n" +
        "• You can't create a club if you already hold any club's role.\n" +
        "• You choose: a name of 3–24 characters (letters, numbers, spaces and hyphens; unique among active clubs), a colour (a preset or a HEX), four other players and two of them as directors. You become the 5th member and the founder.\n" +
        "• All four invited players must accept within 15 minutes, and none of them can already be in a club.\n" +
        "• Once the forms are complete, the bot pulls the `ADMIN`s into the thread and they approve or reject **right there** — no separate admin channel. On approval the bot creates the club's role and its private text and voice channels and hands out the roles.\n" +
        "• A club keeps **at least 5** members: dropping below starts a 5-day regularization countdown and, if it isn't fixed, the club is dissolved automatically. The cap is **15** members.\n" +
        "• When someone leaves or is removed from a club, the bot automatically takes back that club's colour role — and the Director or Founder role too, if they had it.\n" +
        "• The `/clube` commands only work inside your own club's text channel.\n\n" +
        "See the **Club founder** post for what a founder can and can't do.",
      pt:
        "**Onde:** use `/criar-clube` (também `/create-club`, `/crear-club`) no canal **club-creation**. O bot abre um tópico privado e conduz todo o cadastro ali mesmo.\n\n" +
        "**Regras:**\n" +
        "• Você não pode criar um clube se já tiver o cargo de algum clube.\n" +
        "• Você escolhe: um nome de 3–24 caracteres (letras, números, espaços e hifens; único entre os clubes ativos), uma cor (predefinida ou HEX), quatro outros jogadores e dois deles como diretores. Você é o 5º membro e o fundador.\n" +
        "• Os quatro convidados precisam aceitar em até 15 minutos, e nenhum deles pode já estar em um clube.\n" +
        "• Concluídos os formulários, o bot insere os `ADMIN` no tópico e eles aprovam ou reprovam **ali mesmo** — sem canal de admin à parte. Na aprovação, o bot cria o cargo do clube e seus canais privados de texto e voz e concede os cargos.\n" +
        "• Um clube mantém **pelo menos 5** membros: cair abaixo disso inicia uma contagem de regularização de 5 dias e, se não for corrigido, o clube é dissolvido automaticamente. O limite é de **15** membros.\n" +
        "• Quando alguém sai ou é removido de um clube, o bot retira automaticamente o cargo colorido daquele clube — e também o cargo de Diretor ou Fundador, se a pessoa o tinha.\n" +
        "• Os comandos `/clube` só funcionam dentro do canal de texto do seu próprio clube.\n\n" +
        "Veja o post **Fundador de clube** para o que um fundador pode e não pode fazer.",
      es:
        "**Dónde:** usa `/criar-clube` (también `/create-club`, `/crear-club`) en el canal **club-creation**. El bot abre un hilo privado y guía todo el registro allí mismo.\n\n" +
        "**Reglas:**\n" +
        "• No puedes crear un club si ya tienes el rol de algún club.\n" +
        "• Eliges: un nombre de 3–24 caracteres (letras, números, espacios y guiones; único entre los clubes activos), un color (predefinido o HEX), cuatro jugadores más y dos de ellos como directores. Tú eres el 5º miembro y el fundador.\n" +
        "• Los cuatro invitados deben aceptar en un máximo de 15 minutos, y ninguno puede estar ya en un club.\n" +
        "• Completados los formularios, el bot inserta a los `ADMIN` en el hilo y aprueban o rechazan **allí mismo** — sin canal de admin aparte. Al aprobar, el bot crea el rol del club y sus canales privados de texto y voz y concede los roles.\n" +
        "• Un club mantiene **al menos 5** miembros: bajar de ahí inicia una cuenta regresiva de regularización de 5 días y, si no se corrige, el club se disuelve automáticamente. El tope es de **15** miembros.\n" +
        "• Cuando alguien sale o es expulsado de un club, el bot retira automáticamente el rol de color de ese club — y también el rol de Director o Fundador, si lo tenía.\n" +
        "• Los comandos `/clube` solo funcionan dentro del canal de texto de tu propio club.\n\n" +
        "Mira la publicación **Fundador de club** para lo que un fundador puede y no puede hacer.",
    },
  },
  {
    key: "founder",
    title: {
      en: "Club founder — powers & limits",
      pt: "Fundador de clube — poderes e limites",
      es: "Fundador de club — poderes y límites",
    },
    body: {
      en:
        "This post explains what a **founder** can and cannot do. A club always has exactly **3 directors** (the founder plus two), who approve hirings and can vote to remove a regular member.\n\n" +
        "**A founder can:**\n" +
        "• Dissolve the club with `/clube dissolver` (only in the club's own text channel).\n" +
        "• Replace a director with `/clube substituir-diretor` (the replacement must accept).\n" +
        "• Hand the foundation to an active member with `/clube transferir-fundacao`.\n" +
        "• Enter the club in a championship (the organiser can also enrol it from their panel) and register the lineup for each match.\n\n" +
        "**A founder cannot:**\n" +
        "• Leave the club directly with `/clube sair` — they must first pass the foundation on (succession/transfer) and keep the board at 3.\n" +
        "• Be removed by a director vote.\n" +
        "• Sign for another club (a transfer) before handing over the foundation at the current one.\n\n" +
        "**If the founder leaves the server:** the club enters `LIDERANÇA IRREGULAR` and the two remaining directors have 5 days to jointly choose and confirm a new founder, or the club is dissolved.",
      pt:
        "Este post explica o que um **fundador** pode e não pode fazer. Um clube tem sempre exatamente **3 diretores** (o fundador e mais dois), que aprovam contratações e podem votar para remover um membro comum.\n\n" +
        "**O fundador pode:**\n" +
        "• Dissolver o clube com `/clube dissolver` (só no canal de texto do próprio clube).\n" +
        "• Substituir um diretor com `/clube substituir-diretor` (o substituto precisa aceitar).\n" +
        "• Passar a fundação para um membro ativo com `/clube transferir-fundacao`.\n" +
        "• Inscrever o clube num campeonato (o organizador também pode inscrevê-lo pelo painel) e registrar a escalação de cada partida.\n\n" +
        "**O fundador não pode:**\n" +
        "• Sair do clube diretamente com `/clube sair` — precisa antes passar a fundação (sucessão/transferência) e manter a Diretoria em 3.\n" +
        "• Ser removido por votação da Diretoria.\n" +
        "• Assinar por outro clube (transferência) antes de passar a fundação no clube atual.\n\n" +
        "**Se o fundador sair do servidor:** o clube entra em `LIDERANÇA IRREGULAR` e os dois diretores restantes têm 5 dias para escolher e confirmar juntos um novo fundador, ou o clube é dissolvido.",
      es:
        "Esta publicación explica lo que un **fundador** puede y no puede hacer. Un club tiene siempre exactamente **3 directores** (el fundador y dos más), que aprueban contrataciones y pueden votar para expulsar a un miembro común.\n\n" +
        "**El fundador puede:**\n" +
        "• Disolver el club con `/clube dissolver` (solo en el canal de texto del propio club).\n" +
        "• Sustituir a un director con `/clube substituir-diretor` (el sustituto debe aceptar).\n" +
        "• Ceder la fundación a un miembro activo con `/clube transferir-fundacao`.\n" +
        "• Inscribir el club en un campeonato (el organizador también puede inscribirlo desde su panel) y registrar la alineación de cada partido.\n\n" +
        "**El fundador no puede:**\n" +
        "• Salir del club directamente con `/clube sair` — antes debe ceder la fundación (sucesión/transferencia) y mantener la directiva en 3.\n" +
        "• Ser expulsado por votación de la directiva.\n" +
        "• Firmar por otro club (transferencia) antes de ceder la fundación en el club actual.\n\n" +
        "**Si el fundador sale del servidor:** el club entra en `LIDERANÇA IRREGULAR` y los dos directores restantes tienen 5 días para elegir y confirmar juntos un nuevo fundador, o el club se disuelve.",
    },
  },
  {
    key: "match-mix",
    title: {
      en: "Mix match",
      pt: "Partida Mix",
      es: "Partida Mix",
    },
    body: {
      en:
        "**Where:** open a post titled `/partida` in the match forum of your language (`start-a-match` / `organizar-partida`), then pick **5v5** or **6v6** and the **MIX** mode. When the match ends, the bot deletes the post.\n\n" +
        "**Rules:**\n" +
        "• 5v5 needs 10 players, 6v6 needs 12. The creator joins automatically and must check in like everyone else.\n" +
        "• Exactly two goalkeeper slots — any player can take one — and the two goalkeepers always end up on opposite teams.\n" +
        "• **MIX** builds the two teams at random.\n" +
        "• The queue must fill within 5 minutes or it's cancelled. Once full, everyone checks in (3 min, then a 2-min final grace); missing it costs −10 MMR and a 10-minute lockout.\n" +
        "• A result vote opens 5 minutes after the start; a majority (6 of 10, or 7 of 12) picks the winner. No majority within 15 minutes costs everyone −30 MMR.\n" +
        "• Winners gain +20 to +25 MMR and losers lose 20 to 25 (one roll per match, minimum 0).\n" +
        "• Mix matches **never** give club points — those are for championships only.",
      pt:
        "**Onde:** abra um post com o título `/partida` no fórum de partida do seu idioma (`start-a-match` / `organizar-partida`) e escolha **5v5** ou **6v6** e o modo **MIX**. Quando a partida termina, o bot apaga o post.\n\n" +
        "**Regras:**\n" +
        "• 5v5 precisa de 10 jogadores, 6v6 precisa de 12. Quem cria entra automaticamente e faz check-in como todo mundo.\n" +
        "• Exatamente duas vagas de goleiro — qualquer jogador pode pegar uma — e os dois goleiros sempre ficam em times opostos.\n" +
        "• O **MIX** monta os dois times de forma aleatória.\n" +
        "• A fila precisa fechar em 5 minutos ou é cancelada. Cheia, todos fazem check-in (3 min, depois 2 min finais); faltar custa −10 de MMR e um bloqueio de 10 minutos.\n" +
        "• A votação do resultado abre 5 minutos após o início; a maioria (6 de 10, ou 7 de 12) escolhe o vencedor. Sem maioria em 15 minutos, todos perdem −30 de MMR.\n" +
        "• Vencedores ganham de +20 a +25 de MMR e perdedores perdem de 20 a 25 (um sorteio por partida, mínimo 0).\n" +
        "• Partidas Mix **nunca** dão pontos de clube — esses são só dos campeonatos.",
      es:
        "**Dónde:** abre una publicación titulada `/partida` en el foro de partido de tu idioma (`start-a-match` / `organizar-partida`) y elige **5v5** o **6v6** y el modo **MIX**. Cuando el partido termina, el bot borra la publicación.\n\n" +
        "**Reglas:**\n" +
        "• 5v5 necesita 10 jugadores, 6v6 necesita 12. Quien crea entra automáticamente y hace check-in como todos.\n" +
        "• Exactamente dos plazas de portero — cualquier jugador puede tomar una — y los dos porteros siempre quedan en equipos opuestos.\n" +
        "• El **MIX** arma los dos equipos de forma aleatoria.\n" +
        "• La cola debe llenarse en 5 minutos o se cancela. Llena, todos hacen check-in (3 min, luego 2 min finales); faltar cuesta −10 de MMR y un bloqueo de 10 minutos.\n" +
        "• La votación del resultado abre 5 minutos tras el inicio; la mayoría (6 de 10, o 7 de 12) elige al ganador. Sin mayoría en 15 minutos, todos pierden −30 de MMR.\n" +
        "• Los ganadores reciben de +20 a +25 de MMR y los perdedores pierden de 20 a 25 (un sorteo por partido, mínimo 0).\n" +
        "• Los partidos Mix **nunca** dan puntos de club — esos son solo de los campeonatos.",
    },
  },
  {
    key: "match-normal",
    title: {
      en: "Normal match",
      pt: "Partida Normal",
      es: "Partida Normal",
    },
    body: {
      en:
        "Normal matches work like Mix, with one difference: you pick your own team.\n\n" +
        "**Where:** open a post titled `/partida` in the match forum of your language (`start-a-match` / `organizar-partida`), then pick **5v5** or **6v6** and the **NORMAL** mode. When the match ends, the bot deletes the post.\n\n" +
        "**Rules:**\n" +
        "• Same sizes and goalkeepers as Mix: 10 or 12 players, exactly two goalkeepers on opposite teams.\n" +
        "• **NORMAL** lets players pick their side with buttons; you can switch while there's still room, and the teams lock once both are full and valid.\n" +
        "• Same queue, check-in, result vote and MMR rules as Mix (−10 for a no-show, −30 if the vote reaches no majority, +20~25 / −20~25 on the result).\n" +
        "• Normal matches **never** give club points either — those come only from championships.",
      pt:
        "As partidas Normais funcionam como as Mix, com uma diferença: você escolhe seu time.\n\n" +
        "**Onde:** abra um post com o título `/partida` no fórum de partida do seu idioma (`start-a-match` / `organizar-partida`) e escolha **5v5** ou **6v6** e o modo **NORMAL**. Quando a partida termina, o bot apaga o post.\n\n" +
        "**Regras:**\n" +
        "• Mesmos tamanhos e goleiros do Mix: 10 ou 12 jogadores, exatamente dois goleiros em times opostos.\n" +
        "• No **NORMAL**, os jogadores escolhem o lado por botões; dá para trocar enquanto houver vaga, e os times travam quando os dois ficam cheios e válidos.\n" +
        "• Mesmas regras de fila, check-in, votação e MMR do Mix (−10 por falta, −30 se a votação não tiver maioria, +20~25 / −20~25 no resultado).\n" +
        "• As partidas Normais também **nunca** dão pontos de clube — esses vêm só dos campeonatos.",
      es:
        "Los partidos Normales funcionan como los Mix, con una diferencia: eliges tu equipo.\n\n" +
        "**Dónde:** abre una publicación titulada `/partida` en el foro de partido de tu idioma (`start-a-match` / `organizar-partida`) y elige **5v5** o **6v6** y el modo **NORMAL**. Cuando el partido termina, el bot borra la publicación.\n\n" +
        "**Reglas:**\n" +
        "• Mismos tamaños y porteros que el Mix: 10 o 12 jugadores, exactamente dos porteros en equipos opuestos.\n" +
        "• En el **NORMAL**, los jugadores eligen su lado con botones; puedes cambiar mientras haya lugar, y los equipos se bloquean cuando ambos quedan llenos y válidos.\n" +
        "• Mismas reglas de cola, check-in, votación y MMR que el Mix (−10 por falta, −30 si la votación no alcanza mayoría, +20~25 / −20~25 en el resultado).\n" +
        "• Los partidos Normales tampoco dan **nunca** puntos de club — esos vienen solo de los campeonatos.",
    },
  },
  {
    key: "hiring",
    title: {
      en: "Hiring & transfers",
      pt: "Contratação e transferência",
      es: "Contratación y transferencia",
    },
    body: {
      en:
        "**Where:** run `/entrar-clube` (also `/join-club`, `/unirse-club`) in the **club-signings** channel. The bot opens a private thread and walks you through picking a club and a position.\n\n" +
        "**Rules:**\n" +
        "• You can only have **one** application open at a time.\n" +
        "• The chosen club's directors vote in a private thread inside the `contratacoes` channel; it takes 2 matching votes (or both directors, if the club is down to two under irregular leadership). That voting thread is removed automatically once the hiring is approved or rejected — only the thread, the hiring itself carries on.\n" +
        "• Once approved you have **24 hours** to sign or cancel.\n" +
        "• Signing while you're already in a club is a **transfer**: your old membership ends only at the moment you sign — you're never in two clubs at once.\n" +
        "• The 15-member cap is checked when you apply and again just before signing.\n" +
        "• A founder or director must first hand over leadership at their current club before signing elsewhere.",
      pt:
        "**Onde:** use `/entrar-clube` (também `/join-club`, `/unirse-club`) no canal **club-signings**. O bot abre um tópico privado e te guia na escolha do clube e da posição.\n\n" +
        "**Regras:**\n" +
        "• Você só pode ter **uma** candidatura aberta por vez.\n" +
        "• Os diretores do clube escolhido votam numa thread privada dentro do canal `contratacoes` (CONTRATAÇÃO); são precisos 2 votos iguais (ou os dois diretores, se o clube estiver com dois sob liderança irregular). Essa thread de votação é removida automaticamente quando a contratação é aprovada ou reprovada — só o tópico, a contratação em si segue seu fluxo.\n" +
        "• Aprovado, você tem **24 horas** para assinar ou cancelar.\n" +
        "• Assinar já estando em um clube é uma **transferência**: o vínculo antigo só termina no momento em que você assina — você nunca fica em dois clubes ao mesmo tempo.\n" +
        "• O limite de 15 membros é verificado ao se candidatar e de novo pouco antes da assinatura.\n" +
        "• Um fundador ou diretor precisa antes passar a liderança no clube atual para assinar em outro.",
      es:
        "**Dónde:** usa `/entrar-clube` (también `/join-club`, `/unirse-club`) en el canal **club-signings**. El bot abre un hilo privado y te guía para elegir club y posición.\n\n" +
        "**Reglas:**\n" +
        "• Solo puedes tener **una** candidatura abierta a la vez.\n" +
        "• Los directores del club elegido votan en un hilo privado dentro del canal `contratacoes` (CONTRATACIÓN); hacen falta 2 votos iguales (o los dos directores, si el club está con dos bajo dirigencia irregular). Ese hilo de votación se elimina automáticamente cuando la contratación se aprueba o se rechaza — solo el hilo, la contratación en sí sigue su curso.\n" +
        "• Aprobado, tienes **24 horas** para firmar o cancelar.\n" +
        "• Firmar estando ya en un club es una **transferencia**: el vínculo anterior termina solo en el momento en que firmas — nunca estás en dos clubes a la vez.\n" +
        "• El tope de 15 miembros se verifica al postularte y de nuevo justo antes de firmar.\n" +
        "• Un fundador o director debe ceder antes la dirigencia en su club actual para firmar en otro.",
    },
  },
];

/** Constrói os embeds de um post de ajuda. No fórum EN é um embed em inglês; no fórum ES - BR são
 * dois embeds (português e espanhol). Usa objetos simples de embed (sem EmbedBuilder) porque o
 * conteúdo é estático. @param {(typeof HELP_TOPICS)[number]} topic @param {string} categoryKey */
function buildHelpPostEmbeds(topic, categoryKey) {
  if (categoryKey === "en") {
    return [{ color: HELP_POST_COLOR, title: `📘 ${topic.title.en}`, description: topic.body.en }];
  }
  return [
    { color: HELP_POST_COLOR, title: `🇧🇷 ${topic.title.pt}`, description: topic.body.pt },
    { color: HELP_POST_COLOR, title: `🇪🇸 ${topic.title.es}`, description: topic.body.es },
  ];
}

/** As 8 categorias compartilhadas onde `provisionClub` (em clubs.js) cria os dois canais de cada
 * clube. Ficam vazias aqui — cada clube aplica as próprias permissões em cada canal dele, não na
 * categoria — para não esbarrar no limite de 50 categorias por servidor mesmo com muitos clubes
 * ativos ao mesmo tempo (até 8 × 50 canais = 400 canais de clube possíveis). */
const CLUB_CATEGORY_PLAN = Array.from({ length: 8 }, (_, index) => ({
  key: `club${index + 1}`,
  name: `CLUBS ${index + 1}`,
  envVar: `DISCORD_CLUB_CATEGORY_${index + 1}_ID`,
  configId: (c) => c?.clubs?.categoryIds?.[index],
}));

/**
 * @param {{
 *   guild: import("discord.js").Guild,
 *   client: import("discord.js").Client,
 *   logger: import("fastify").FastifyBaseLogger,
 *   settingsRepository: import("@sopo/database").ReturnType<typeof import("@sopo/database").createSettingsRepository> | null,
 *   discordConfig?: ReturnType<typeof import("@sopo/config").loadConfig>["discord"] | null,
 *   writeEnvFile?: (content: string) => Promise<void>,
 * }} options
 */
export async function runDiscordBootstrap({
  guild,
  client,
  logger,
  settingsRepository,
  discordConfig = null,
  writeEnvFile = (content) => writeFile(OUTPUT_PATH, content, "utf8"),
}) {
  if (!settingsRepository) {
    logger.warn(
      "Provisionamento automático do Discord ignorado: banco de dados indisponível para " +
        "registrar se ele já foi executado. Ative DATABASE_ENABLED para usar este recurso.",
    );
    return null;
  }

  const existing = await settingsRepository.get(BOOTSTRAP_SETTING_KEY);
  // Reconciliação em TODO boot: o provisionamento é idempotente (cada recurso é buscado pelo id
  // salvo, depois pelo nome, e só então criado; os posts de ajuda são rastreados pelo ID do fórum).
  // Assim, rodar de novo mesmo depois de "completed" recria com segurança qualquer canal/fórum
  // apagado à mão (ex.: o fórum de ajuda) e republica seus posts, sem duplicar nada. Antes o bot
  // saía aqui quando já estava "completed", e por isso um fórum apagado nunca voltava.
  const alreadyProvisioned =
    existing && typeof existing === "object" && existing.status === "completed";

  const botId = guild.members.me?.id ?? client.user?.id;
  if (!botId) {
    throw new Error("Não foi possível identificar o próprio bot para o provisionamento inicial.");
  }

  // Item 18 (2.2.1): por padrão o bot NÃO CRIA nada no boot — só usa os IDs do .env e mantém o
  // fórum de ajuda atualizado. Se um recurso não for encontrado, avisa e pula (sem criar). Para
  // reativar a criação automática, defina DISCORD_AUTO_PROVISION=true.
  const autoProvision = process.env.DISCORD_AUTO_PROVISION === "true";
  class SkipProvision extends Error {}
  /** Chamado quando um recurso não existe. Com a criação desligada, avisa e pula (não cria).
   * @param {string} kind @param {string} name */
  function ensureCanCreate(kind, name) {
    if (!autoProvision) {
      logger.warn(
        { kind, name },
        `SOPO: '${name}' (${kind}) não encontrado e criação automática desligada ` +
          `(DISCORD_AUTO_PROVISION=false). Crie-o no Discord e informe o ID no .env.`,
      );
      throw new SkipProvision(name);
    }
  }

  /** @type {any} */
  const state =
    existing && typeof existing === "object" ? existing : { resources: {}, startedAt: null };
  state.status = "in_progress";
  state.resources = state.resources ?? {};
  state.startedAt = state.startedAt ?? new Date().toISOString();
  await settingsRepository.set(BOOTSTRAP_SETTING_KEY, state);

  logger.info(
    alreadyProvisioned
      ? "Reconciliando o servidor Discord: recriando recursos que estejam faltando (ex.: canais ou fóruns apagados à mão)."
      : "Iniciando o provisionamento automático do servidor Discord (primeira vez).",
  );

  async function persist() {
    await settingsRepository.set(BOOTSTRAP_SETTING_KEY, state);
  }

  /** @param {{ key: string, name: string, hoist: boolean, configId?: (c: any) => string | undefined }} plan */
  async function ensureRole(plan) {
    const preferredId = state.resources.roles?.[plan.key] ?? plan.configId?.(discordConfig);
    let role = preferredId ? await guild.roles.fetch(preferredId).catch(() => null) : null;
    if (!role) {
      const roles = await guild.roles.fetch();
      role = roles.find((candidate) => !candidate.managed && candidate.name === plan.name) ?? null;
    }
    if (!role) {
      ensureCanCreate("cargo", plan.name);
      role = await guild.roles.create({
        name: plan.name,
        hoist: plan.hoist,
        mentionable: false,
        reason: REASON,
      });
    }
    state.resources.roles = { ...(state.resources.roles ?? {}), [plan.key]: role.id };
    await persist();
    return role;
  }

  /** @type {Record<string, import("discord.js").Role>} */
  const roles = {};
  for (const plan of ROLE_PLAN) {
    try {
      roles[plan.key] = await ensureRole(plan);
    } catch (error) {
      if (!(error instanceof SkipProvision)) throw error;
    }
  }

  /** @param {string} roleId */
  function adminChannelOverwrites(roleId) {
    return [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
      {
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageChannels,
        ],
      },
    ];
  }

  /** @param {{ key: string, name: string, private?: boolean, overwrites?: (roles: any, botId: string, everyoneId: string) => any[], configId?: (c: any) => string | undefined }} plan */
  async function ensureTextChannel(plan) {
    // Permissões do canal: um construtor explícito em `plan.overwrites` tem prioridade; senão,
    // `plan.private` usa o padrão administrativo; senão, o canal é público (sem overwrites).
    const buildOverwrites = plan.overwrites
      ? () => plan.overwrites(roles, botId, guild.roles.everyone.id)
      : plan.private
        ? () => adminChannelOverwrites(roles.adminRoleId.id)
        : null;
    const preferredId = state.resources.channels?.[plan.key] ?? plan.configId?.(discordConfig);
    let channel = preferredId ? await guild.channels.fetch(preferredId).catch(() => null) : null;
    if (!channel || channel.type !== ChannelType.GuildText) {
      const channels = await guild.channels.fetch();
      channel =
        channels.find(
          (candidate) =>
            candidate?.type === ChannelType.GuildText &&
            candidate.parentId === null &&
            candidate.name === plan.name,
        ) ?? null;
    }
    if (!channel || channel.type !== ChannelType.GuildText) {
      ensureCanCreate("canal de texto", plan.name);
      channel = await guild.channels.create({
        name: plan.name,
        type: ChannelType.GuildText,
        permissionOverwrites: buildOverwrites ? buildOverwrites() : undefined,
        reason: REASON,
      });
    } else if (buildOverwrites) {
      // Reaproveitado (por ID conhecido ou por nome): reaplica as permissões mesmo assim, para o
      // canal nunca ficar visível ao servidor todo por engano — inclusive se alguém já tiver
      // criado manualmente um canal com este nome sem as permissões corretas.
      await channel.permissionOverwrites.set(
        buildOverwrites(),
        `${REASON} (revisão de acesso)`,
      );
    }
    if (plan.legacyName && channel.name === plan.legacyName) {
      // Migração única (achando o canal pelo ID salvo) do nome antigo em inglês para o novo em
      // português: só renomeia se o canal ainda estiver com o nome antigo, sem sobrescrever um nome
      // personalizado depois disso. Best-effort — uma falha aqui não interrompe a inicialização.
      await channel.setName(plan.name).catch(() => undefined);
    }
    state.resources.channels = { ...(state.resources.channels ?? {}), [plan.key]: channel.id };
    await persist();
    return channel;
  }

  /** @type {Record<string, import("discord.js").TextChannel>} */
  const textChannels = {};
  for (const plan of TEXT_CHANNEL_PLAN) {
    try {
      textChannels[plan.key] = await ensureTextChannel(plan);
    } catch (error) {
      if (!(error instanceof SkipProvision)) throw error;
    }
  }

  /**
   * Cria (idempotente) os posts explicativos de um fórum de ajuda. Cada post fica registrado por
   * tópico em `state.resources.helpPosts[idDoFórum][tópico]`, então uma retomada depois de uma
   * queda só cria os que ainda faltam, sem duplicar. A chave é o ID do fórum (não a categoria):
   * se o fórum de ajuda for recriado com um ID novo (por exemplo, apagado à mão no meio do
   * provisionamento), os posts são publicados de novo no fórum novo em vez de ficarem faltando.
   * @param {import("discord.js").ForumChannel} forum
   * @param {{ key: string }} plan
   */
  async function ensureHelpPosts(forum, plan) {
    state.resources.helpPosts = state.resources.helpPosts ?? {};
    state.resources.helpPosts[forum.id] = state.resources.helpPosts[forum.id] ?? {};
    const tracked = state.resources.helpPosts[forum.id];
    for (const topic of HELP_TOPICS) {
      if (tracked[topic.key]) continue;
      const name =
        plan.key === "en" ? topic.title.en : `${topic.title.pt} / ${topic.title.es}`;
      const thread = await forum.threads.create({
        name: name.slice(0, 100),
        message: { embeds: buildHelpPostEmbeds(topic, plan.key) },
        autoArchiveDuration: 10_080,
        reason: REASON,
      });
      tracked[topic.key] = thread.id;
      await persist();
    }
  }

  /**
   * Publica (idempotente, uma única vez) a mensagem de apresentação do canal `help-chat`/
   * `ajuda-chat`. Rastreado por ID do canal em `state.resources.helpChatIntro`, mesmo princípio
   * de {@link ensureHelpPosts}: se o canal for recriado com ID novo, a mensagem é publicada de
   * novo em vez de ficar faltando.
   * @param {import("discord.js").TextChannel} channel
   * @param {{ key: string }} plan
   */
  async function ensureHelpChatIntro(channel, plan) {
    state.resources.helpChatIntro = state.resources.helpChatIntro ?? {};
    if (state.resources.helpChatIntro[channel.id]) return;
    const embeds =
      plan.key === "en"
        ? [{ color: HELP_POST_COLOR, title: HELP_CHAT_INTRO.en.title, description: HELP_CHAT_INTRO.en.body }]
        : [
            { color: HELP_POST_COLOR, title: `🇧🇷 ${HELP_CHAT_INTRO.pt.title}`, description: HELP_CHAT_INTRO.pt.body },
            { color: HELP_POST_COLOR, title: `🇪🇸 ${HELP_CHAT_INTRO.es.title}`, description: HELP_CHAT_INTRO.es.body },
          ];
    await channel.send({ embeds });
    state.resources.helpChatIntro[channel.id] = true;
    await persist();
  }

  /**
   * Categoria de idioma com sua estrutura completa: bate-papo de texto e voz, canal de ajuda
   * livre (`help-chat`), fórum de ajuda (com posts), fórum de contratação, fórum de partida
   * (RF-PAR-001, reservado) e canal "procurar time". A visibilidade é restrita aos cargos de
   * idioma da categoria (um para EN, dois para ES - BR).
   * @param {(typeof LANGUAGE_CATEGORY_PLAN)[number]} plan
   */
  async function ensureLanguageCategory(plan) {
    const roleIds = plan.roleKeys.map((key) => roles[key].id);
    const roleViewAllows = roleIds.map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
      ],
    }));
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      ...roleViewAllows,
      {
        id: roles.adminRoleId.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
      {
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.SendMessagesInThreads,
          PermissionFlagsBits.ManageThreads,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
    ];

    const knownCategoryId = state.resources.categories?.[plan.key];
    let category = knownCategoryId
      ? await guild.channels.fetch(knownCategoryId).catch(() => null)
      : null;
    if (!category || category.type !== ChannelType.GuildCategory) {
      const channels = await guild.channels.fetch();
      category =
        channels.find(
          (candidate) =>
            candidate?.type === ChannelType.GuildCategory && candidate.name === plan.name,
        ) ?? null;
    }
    if (!category || category.type !== ChannelType.GuildCategory) {
      ensureCanCreate("categoria", plan.name);
      category = await guild.channels.create({
        name: plan.name,
        type: ChannelType.GuildCategory,
        permissionOverwrites: overwrites,
        reason: REASON,
      });
    } else {
      await category.permissionOverwrites.set(overwrites, `${REASON} (revisão de acesso)`);
    }
    state.resources.categories = { ...(state.resources.categories ?? {}), [plan.key]: category.id };
    await persist();

    /**
     * @param {string} childKey
     * @param {string} name
     * @param {ChannelType.GuildText | ChannelType.GuildVoice} type
     */
    async function ensureChild(childKey, name, type) {
      const knownChildId = state.resources.channels?.[childKey];
      let channel = knownChildId ? await guild.channels.fetch(knownChildId).catch(() => null) : null;
      if (!channel || channel.type !== type) {
        const channels = await guild.channels.fetch();
        channel =
          channels.find(
            (candidate) =>
              candidate?.type === type && candidate.parentId === category.id && candidate.name === name,
          ) ?? null;
      }
      if (!channel || channel.type !== type) {
        ensureCanCreate("canal", name);
        channel = await guild.channels.create({ name, type, parent: category.id, reason: REASON });
      } else if (channel.parentId !== category.id) {
        await channel.setParent(category.id, { lockPermissions: true });
      }
      await channel.lockPermissions();
      state.resources.channels = { ...(state.resources.channels ?? {}), [childKey]: channel.id };
      await persist();
      return channel;
    }

    /**
     * Fórum dentro da categoria de idioma, com permissões explícitas (não herdadas). No fórum de
     * ajuda os membros não abrem posts (`membersCanPost: false`) — só o bot publica e todos podem
     * responder dentro dos posts; no fórum de contratação os membros abrem os próprios posts.
     * @param {string} childKey @param {string} name @param {{ membersCanPost: boolean }} options
     */
    async function ensureCategoryForum(childKey, name, { membersCanPost }) {
      const forumOverwrites = [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        ...roleIds.map((id) => ({
          id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.SendMessagesInThreads,
            ...(membersCanPost ? [PermissionFlagsBits.SendMessages] : []),
          ],
          deny: membersCanPost ? [] : [PermissionFlagsBits.SendMessages],
        })),
        {
          id: roles.adminRoleId.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.SendMessagesInThreads,
            PermissionFlagsBits.ManageThreads,
            PermissionFlagsBits.ManageChannels,
          ],
        },
        {
          id: botId,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.SendMessagesInThreads,
            PermissionFlagsBits.ManageThreads,
            PermissionFlagsBits.ManageChannels,
          ],
        },
      ];
      const knownForumId = state.resources.channels?.[childKey];
      let forum = knownForumId ? await guild.channels.fetch(knownForumId).catch(() => null) : null;
      if (!forum || forum.type !== ChannelType.GuildForum) {
        const channels = await guild.channels.fetch();
        forum =
          channels.find(
            (candidate) =>
              candidate?.type === ChannelType.GuildForum &&
              candidate.parentId === category.id &&
              candidate.name === name,
          ) ?? null;
      }
      if (!forum || forum.type !== ChannelType.GuildForum) {
        ensureCanCreate("fórum", name);
        forum = await guild.channels.create({
          name,
          type: ChannelType.GuildForum,
          parent: category.id,
          permissionOverwrites: forumOverwrites,
          reason: REASON,
        });
      } else {
        if (forum.parentId !== category.id) {
          await forum.setParent(category.id, { lockPermissions: false });
        }
        await forum.permissionOverwrites.set(forumOverwrites, `${REASON} (revisão de acesso)`);
      }
      state.resources.channels = { ...(state.resources.channels ?? {}), [childKey]: forum.id };
      await persist();
      return forum;
    }

    await ensureChild(`${plan.key}-text`, "text-chat", ChannelType.GuildText);
    await ensureChild(`${plan.key}-voice`, "voice-chat", ChannelType.GuildVoice);
    // Criado imediatamente antes do fórum de ajuda, logo abaixo, para ficar posicionado
    // "logo em cima" dele na lista de canais (mesma ordem de criação = mesma ordem de posição,
    // num servidor novo). Canal comum, sem overwrites próprios (herda da categoria via
    // `lockPermissions`, igual a `text-chat`) — ao contrário do fórum de ajuda ao lado, aqui
    // qualquer membro pode postar livremente.
    const helpChat = await ensureChild(`${plan.key}-help-chat`, plan.helpChatName, ChannelType.GuildText);
    await ensureHelpChatIntro(helpChat, plan);
    const helpForum = await ensureCategoryForum(`${plan.key}-help`, plan.helpForumName, {
      membersCanPost: false,
    });
    await ensureHelpPosts(helpForum, plan);
    const hiringForum = await ensureCategoryForum(`${plan.key}-hiring`, plan.hiringForumName, {
      membersCanPost: true,
    });
    // Reservado para as partidas (RF-PAR-001), ainda não construídas: é aqui que um post
    // `/partida` vai abrir uma fila. Um fórum por categoria de idioma (igual ao de contratação),
    // criado agora para o servidor já nascer completo.
    const matchForum = await ensureCategoryForum(`${plan.key}-match`, plan.matchForumName, {
      membersCanPost: true,
    });
    const findTeam = await ensureChild(
      `${plan.key}-find-team`,
      plan.findTeamName,
      ChannelType.GuildText,
    );

    return Object.freeze({
      categoryId: category.id,
      helpChatId: helpChat.id,
      helpForumId: helpForum.id,
      hiringForumId: hiringForum.id,
      matchForumId: matchForum.id,
      findTeamId: findTeam.id,
    });
  }

  /** @type {Record<string, { categoryId: string, helpForumId: string, hiringForumId: string, matchForumId: string, findTeamId: string }>} */
  const languageResources = {};
  for (const plan of LANGUAGE_CATEGORY_PLAN) {
    try {
      languageResources[plan.key] = await ensureLanguageCategory(plan);
    } catch (error) {
      if (!(error instanceof SkipProvision)) throw error;
    }
  }

  /** Categorias compartilhadas de clube: ficam vazias (sem canais filhos fixos) — `provisionClub`
   * em clubs.js cria os canais de cada clube dentro delas, um por um, cada um com as próprias
   * permissões. @param {{ key: string, name: string, configId?: (c: any) => string | undefined }} plan */
  async function ensureClubCategory(plan) {
    const baseOverwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: roles.adminRoleId.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
      {
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
    ];
    const preferredId = state.resources.categories?.[plan.key] ?? plan.configId?.(discordConfig);
    let category = preferredId ? await guild.channels.fetch(preferredId).catch(() => null) : null;
    if (!category || category.type !== ChannelType.GuildCategory) {
      const channels = await guild.channels.fetch();
      category =
        channels.find(
          (candidate) =>
            candidate?.type === ChannelType.GuildCategory && candidate.name === plan.name,
        ) ?? null;
    }
    if (!category || category.type !== ChannelType.GuildCategory) {
      ensureCanCreate("categoria de clube", plan.name);
      category = await guild.channels.create({
        name: plan.name,
        type: ChannelType.GuildCategory,
        permissionOverwrites: baseOverwrites,
        reason: REASON,
      });
    } else {
      await category.permissionOverwrites.set(baseOverwrites, `${REASON} (revisão de acesso)`);
    }
    state.resources.categories = { ...(state.resources.categories ?? {}), [plan.key]: category.id };
    await persist();
    return category;
  }

  /** @type {Record<string, import("discord.js").CategoryChannel>} */
  const clubCategories = {};
  for (const plan of CLUB_CATEGORY_PLAN) {
    try {
      clubCategories[plan.key] = await ensureClubCategory(plan);
    } catch (error) {
      if (!(error instanceof SkipProvision)) throw error;
    }
  }

  /**
   * Categoria reservada `PARTIDAS EM ANDAMENTO` (RF-PAR-006), ainda vazia: os canais temporários de
   * cada partida serão criados aqui quando o módulo de partidas existir. Visível a `ADMIN`,
   * `ORGANIZADOR` e ao bot; oculta do restante do servidor.
   */
  async function ensureMatchesCategory() {
    const key = "matchesInProgress";
    const name = "PARTIDAS EM ANDAMENTO";
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: roles.adminRoleId.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
      {
        id: roles.organizerRoleId.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
      {
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
    ];
    const preferredId =
      state.resources.categories?.[key] ?? discordConfig?.championship?.matchesCategoryId;
    let category = preferredId ? await guild.channels.fetch(preferredId).catch(() => null) : null;
    if (!category || category.type !== ChannelType.GuildCategory) {
      const channels = await guild.channels.fetch();
      category =
        channels.find(
          (candidate) =>
            candidate?.type === ChannelType.GuildCategory && candidate.name === name,
        ) ?? null;
    }
    if (!category || category.type !== ChannelType.GuildCategory) {
      ensureCanCreate("categoria", name);
      category = await guild.channels.create({
        name,
        type: ChannelType.GuildCategory,
        permissionOverwrites: overwrites,
        reason: REASON,
      });
    } else {
      await category.permissionOverwrites.set(overwrites, `${REASON} (revisão de acesso)`);
    }
    state.resources.categories = { ...(state.resources.categories ?? {}), [key]: category.id };
    await persist();
    return category;
  }
  const matchesCategory = await ensureMatchesCategory();

  const envContent = buildGeneratedEnvFile({
    roles,
    textChannels,
    clubCategories,
    languageResources,
    matchesCategory,
    guild,
  });
  await writeEnvFile(envContent).catch((error) => {
    // Em hosts com disco efêmero/somente-leitura (ex.: Render), escrever o arquivo pode falhar —
    // não é problema: o bloco também vai para o log abaixo e os ids ficam salvos no banco.
    logger.warn({ error: String(error) }, "Não foi possível gravar .env.discord-generated (ok em hosts efêmeros).");
  });

  state.status = "completed";
  state.completedAt = new Date().toISOString();
  await persist();

  // Além do arquivo, imprime o bloco no log. Em hosts como o Render (sem acesso fácil ao arquivo),
  // é daqui que você copia os identificadores para as variáveis de ambiente. São ids de cargos e
  // canais do Discord (não são segredos; o token do bot NÃO aparece aqui).
  logger.info(
    { outputPath: OUTPUT_PATH },
    "Provisionamento automático do Discord concluído — esta rotina não executa novamente.\n" +
      "Copie os identificadores abaixo para as variáveis de ambiente (no Render, na aba Environment),\n" +
      "ligue os módulos e reinicie/redeploy:\n\n" +
      "===== COPIE A PARTIR DAQUI =====\n" +
      envContent +
      "\n===== ATÉ AQUI =====",
  );

  return state;
}

// Trava anti-laço da autocura (2.0.0): mesmo com a atualização no lugar, uma exclusão em rajada (ou
// duas instâncias do bot durante um deploy sobreposto) não pode disparar recriação de ajuda sem
// parar. Cada "vaga" de ajuda (canal/tópico) só recria uma vez por janela; recriações seguidas na
// mesma vaga são ignoradas. Em memória por instância — é uma rede de segurança, não um lock
// distribuído, mas corta qualquer laço de apaga-recria dentro do mesmo processo.
const HELP_RECREATE_THROTTLE_MS = 15_000;
/** @type {Map<string, number>} */
const helpRecreateAt = new Map();
/** @param {string} key @returns {boolean} true se deve PULAR a recriação (já recriou há pouco). */
function throttleHelpRecreate(key) {
  const now = Date.now();
  const last = helpRecreateAt.get(key);
  if (typeof last === "number" && now - last < HELP_RECREATE_THROTTLE_MS) return true;
  helpRecreateAt.set(key, now);
  if (helpRecreateAt.size > 256) {
    for (const [existingKey, at] of helpRecreateAt) {
      if (now - at >= HELP_RECREATE_THROTTLE_MS) helpRecreateAt.delete(existingKey);
    }
  }
  return false;
}

/**
 * Atualiza um post de ajuda (thread de fórum) NO LUGAR: reabre se estiver arquivado, edita a mensagem
 * inicial com o conteúdo mais recente e só renomeia se o título mudou. Nunca apaga nem recria — é o
 * que evita a enxurrada de posts a cada reinício. Best-effort: qualquer falha é registrada e ignorada,
 * mantendo o post atual (jamais duplica).
 * @param {{ thread: any, name: string, embeds: any[], logger: import("fastify").FastifyBaseLogger }} input
 */
async function editHelpThreadInPlace({ thread, name, embeds, logger }) {
  try {
    if (thread.archived) await thread.setArchived(false, REASON).catch(() => undefined);
    const starter = await thread.fetchStarterMessage().catch(() => null);
    if (starter) {
      await starter.edit({ embeds, allowedMentions: { parse: [] } }).catch((error) =>
        logger.warn(
          { error: String(error), threadId: thread.id },
          "Não foi possível editar a mensagem de um post de ajuda; mantendo o conteúdo anterior.",
        ),
      );
    }
    const trimmed = name.slice(0, 100);
    if (thread.name !== trimmed) await thread.setName(trimmed).catch(() => undefined);
  } catch (error) {
    logger.warn(
      { error: String(error), threadId: thread?.id },
      "Falha ao atualizar um post de ajuda no lugar; mantendo o post atual.",
    );
  }
}

/**
 * Atualiza os posts de ajuda a cada inicialização do bot — a mesma ideia do painel de score mundial,
 * que se republica sozinho no boot. IDEMPOTENTE (2.0.0): para cada fórum de ajuda, se o post rastreado
 * ainda existe, edita o conteúdo NO LUGAR (com o mais recente de {@link HELP_TOPICS}); só publica um
 * post novo quando não há nenhum rastreado ou quando o anterior sumiu de verdade. Antes esta rotina
 * APAGAVA e RECRIAVA todos os posts a cada boot — com o bot reiniciando em laço, isso virava uma
 * enxurrada de posts criados e apagados sem parar. É best-effort: qualquer falha do Discord é
 * registrada e ignorada, nunca derruba a inicialização. Não faz nada se o provisionamento inicial
 * ainda não criou os fóruns de ajuda (nesse caso o próprio bootstrap os cria na primeira execução).
 * @param {{
 *   client: import("discord.js").Client,
 *   guild: import("discord.js").Guild,
 *   settingsRepository: (ReturnType<typeof import("@sopo/database").createSettingsRepository>) | null,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} options
 */
export async function refreshHelpPosts({ client, settingsRepository, logger }) {
  if (!settingsRepository) return;
  /** @type {any} */
  const state = await settingsRepository.get(BOOTSTRAP_SETTING_KEY);
  if (!state || typeof state !== "object" || !state.resources || !state.resources.channels) return;
  state.resources.helpPosts = state.resources.helpPosts ?? {};

  for (const plan of LANGUAGE_CATEGORY_PLAN) {
    const forumId = state.resources.channels[`${plan.key}-help`];
    if (!forumId) continue;
    const forum = await client.channels.fetch(forumId).catch(() => null);
    if (!forum || forum.type !== ChannelType.GuildForum) {
      logger.warn(
        { forumId, language: plan.key },
        "Fórum de ajuda não encontrado; os posts de ajuda não foram reenviados.",
      );
      continue;
    }
    const tracked = { ...(state.resources.helpPosts[forumId] ?? {}) };
    let changed = false;
    for (const topic of HELP_TOPICS) {
      const name = plan.key === "en" ? topic.title.en : `${topic.title.pt} / ${topic.title.es}`;
      const embeds = buildHelpPostEmbeds(topic, plan.key);
      // 1) Se já existe um post rastreado e ele ainda está lá, EDITA no lugar — nunca apaga/recria.
      //    É o que impede a enxurrada de posts a cada reinício do bot.
      const existingId = tracked[topic.key];
      if (existingId) {
        const existing = await client.channels.fetch(existingId).catch(() => null);
        if (existing && typeof existing.isThread === "function" && existing.isThread()) {
          await editHelpThreadInPlace({ thread: existing, name, embeds, logger });
          continue;
        }
      }
      // 2) Só publica um post novo quando não há rastreado ou o anterior sumiu de verdade.
      let thread = null;
      try {
        thread = await forum.threads.create({
          name: name.slice(0, 100),
          message: { embeds },
          autoArchiveDuration: 10_080,
          reason: REASON,
        });
      } catch (error) {
        logger.warn(
          { error: String(error), topic: topic.key, language: plan.key },
          "Não foi possível publicar um post de ajuda ausente; mantendo o rastreio anterior.",
        );
        continue;
      }
      tracked[topic.key] = thread.id;
      changed = true;
      state.resources.helpPosts[forumId] = tracked;
      await settingsRepository.set(BOOTSTRAP_SETTING_KEY, state);
    }
    if (changed) {
      state.resources.helpPosts[forumId] = tracked;
      await settingsRepository.set(BOOTSTRAP_SETTING_KEY, state);
    }
    logger.info(
      { language: plan.key, count: Object.keys(tracked).length },
      "Posts de ajuda atualizados na inicialização do bot (no lugar, sem recriar).",
    );
  }
}

/**
 * Recria um post de ajuda que foi apagado com o bot já em execução — o mesmo autocuidado que o
 * painel de score mundial tem via `MessageDelete`. Como os posts de ajuda são threads de fórum, o
 * gatilho no cliente é `ThreadDelete`. Só age quando o id apagado é o post ATUAL de algum tópico
 * rastreado em `state.resources.helpPosts[idDoFórum][tópico]`: isso evita brigar com
 * {@link refreshHelpPosts}, que no boot apaga os ids ANTIGOS (já substituídos pelo id atual) —
 * esses ids antigos não são o valor atual de nenhum tópico, não são encontrados na varredura abaixo
 * e, portanto, não são recriados. Ao recriar, publica o post com o conteúdo mais recente de
 * {@link HELP_TOPICS}, grava o id novo no lugar do apagado e persiste. Best-effort: qualquer falha
 * do Discord é registrada e ignorada.
 * @param {{
 *   client: import("discord.js").Client,
 *   deletedThreadId: string | null | undefined,
 *   settingsRepository: (ReturnType<typeof import("@sopo/database").createSettingsRepository>) | null,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} options
 */
export async function recreateDeletedHelpPost({ client, deletedThreadId, settingsRepository, logger }) {
  if (!settingsRepository || !deletedThreadId) return;
  /** @type {any} */
  const state = await settingsRepository.get(BOOTSTRAP_SETTING_KEY);
  if (!state?.resources?.helpPosts) return;

  for (const [forumId, tracked] of Object.entries(state.resources.helpPosts)) {
    // Só recria se o id apagado for o post ATUAL de algum tópico deste fórum. Os ids antigos que o
    // refreshHelpPosts remove no boot não são o valor atual de nenhum tópico — não são encontrados
    // aqui e, portanto, não disparam recriação (é o que impede as duas rotinas de brigarem).
    const topicKey = Object.keys(tracked).find((k) => tracked[k] === deletedThreadId);
    if (!topicKey) continue;
    // Rede de segurança anti-laço: uma vaga de ajuda só recria uma vez por janela (evita apaga-recria
    // em rajada, inclusive com duas instâncias do bot durante um deploy sobreposto).
    if (throttleHelpRecreate(`forum:${forumId}:${topicKey}`)) return;

    const plan = LANGUAGE_CATEGORY_PLAN.find(
      (p) => state.resources.channels?.[`${p.key}-help`] === forumId,
    );
    const topic = HELP_TOPICS.find((t) => t.key === topicKey);
    if (!plan || !topic) return;

    const forum = await client.channels.fetch(forumId).catch(() => null);
    if (!forum || forum.type !== ChannelType.GuildForum) return;

    const name = plan.key === "en" ? topic.title.en : `${topic.title.pt} / ${topic.title.es}`;
    let newThread = null;
    try {
      newThread = await forum.threads.create({
        name: name.slice(0, 100),
        message: { embeds: buildHelpPostEmbeds(topic, plan.key) },
        autoArchiveDuration: 10_080,
        reason: REASON,
      });
    } catch (error) {
      logger.warn(
        { error: String(error), topic: topicKey, language: plan.key },
        "Não foi possível recriar o post de ajuda apagado.",
      );
      return;
    }
    tracked[topicKey] = newThread.id;
    await settingsRepository.set(BOOTSTRAP_SETTING_KEY, state);
    logger.info({ topicKey, language: plan.key }, "Post de ajuda apagado foi recriado.");
    return;
  }
}

/** Permissões do canal de comando (`/criar-clube`): todos veem e podem usar o comando de barra, mas
 * ninguém escreve solto no canal — cada operação vira um tópico privado que o bot abre. O bot tem
 * tudo que precisa para abrir tópicos privados, conduzir o fluxo e fixar a ajuda. O cargo ADMIN
 * recebe Manage Threads: como a análise da criação acontece num tópico PRIVADO, é o que garante que
 * os administradores enxerguem esse tópico mesmo que o cache de membros do bot esteja incompleto na
 * hora de inseri-los (num servidor grande o Discord não manda todos os membros no boot).
 * @param {import("discord.js").Guild} guild @param {string | undefined} botId @param {string | undefined} adminRoleId */
function commandChannelOverwrites(guild, botId, adminRoleId) {
  return [
    {
      id: guild.roles.everyone.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.UseApplicationCommands,
        PermissionFlagsBits.ReadMessageHistory,
      ],
      deny: [
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.CreatePrivateThreads,
      ],
    },
    ...(adminRoleId
      ? [
          {
            id: adminRoleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.SendMessagesInThreads,
              PermissionFlagsBits.ManageThreads,
            ],
          },
        ]
      : []),
    ...(botId
      ? [
          {
            id: botId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.SendMessagesInThreads,
              // Tópicos privados (criação de clube/contratação) e públicos (fila de partida, onde
              // todos precisam ver e entrar) são abertos pelo bot a partir destes canais.
              PermissionFlagsBits.CreatePrivateThreads,
              PermissionFlagsBits.CreatePublicThreads,
              PermissionFlagsBits.ManageThreads,
              PermissionFlagsBits.ManageMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.EmbedLinks,
            ],
          },
        ]
      : []),
  ];
}

/**
 * Garante que uma mensagem de ajuda trilíngue esteja fixada no canal, atualizada e auto-curável:
 * se a mensagem salva ainda existe, edita o conteúdo e reafixa; se foi apagada, publica uma nova e
 * a fixa. Best-effort: uma falha do Discord (ex.: sem permissão para fixar) é registrada e ignorada.
 * @param {{ channel: any, state: any, persist: () => Promise<void>, key: string, topic: any, logger: import("fastify").FastifyBaseLogger }} input
 */
async function ensurePinnedCommandHelp({ channel, state, persist, key, topic, logger }) {
  const embeds = buildCommandHelpEmbeds(topic);
  const savedId = state.help[key];
  if (savedId) {
    const existing = await channel.messages.fetch(savedId).catch(() => null);
    if (existing) {
      await existing.edit({ embeds, allowedMentions: { parse: [] } }).catch(() => undefined);
      if (!existing.pinned) await existing.pin(REASON).catch(() => undefined);
      return;
    }
  }
  const message = await channel.send({ embeds, allowedMentions: { parse: [] } });
  await message.pin(REASON).catch((error) => {
    logger.warn(
      { error: String(error), channelId: channel.id },
      "Não foi possível fixar a mensagem de ajuda do canal de comando.",
    );
  });
  state.help[key] = message.id;
  await persist();
}

/**
 * Garante os canais dos comandos `/criar-clube` e `/entrar-clube` e a ajuda fixada neles. Roda em
 * TODO boot (fora do gate do provisionamento inicial), para valer também em servidores já
 * provisionados antes da 1.15.19: cria o canal `criar-clube` se faltar (procurando primeiro pelo
 * id salvo, depois por um canal com o mesmo nome) e fixa a mensagem de ajuda nele e no canal de
 * contratação já existente (`contratacoes`). Best-effort de ponta a ponta: nunca derruba o boot.
 * Devolve o id do canal de criação para o controlador de clubes registrar o comando ali.
 * @param {{
 *   guild: import("discord.js").Guild,
 *   client: import("discord.js").Client,
 *   settingsRepository: (ReturnType<typeof import("@sopo/database").createSettingsRepository>) | null,
 *   discordConfig?: ReturnType<typeof import("@sopo/config").loadConfig>["discord"] | null,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} options
 * @returns {Promise<{ clubCreationChannelId: string | null, matchCommandChannelId: string | null }>}
 */
export async function ensureCommandChannels({ guild, client, settingsRepository, discordConfig, logger }) {
  if (!settingsRepository) return { clubCreationChannelId: null, matchCommandChannelId: null };
  const botId = guild.members.me?.id ?? client.user?.id ?? undefined;
  /** @type {any} */
  const state = (await settingsRepository.get(COMMAND_CHANNELS_SETTING_KEY)) ?? {};
  state.channels = state.channels ?? {};
  state.help = state.help ?? {};
  const persist = () => settingsRepository.set(COMMAND_CHANNELS_SETTING_KEY, state);

  const adminRoleId = discordConfig?.clubs?.adminRoleId;
  const overwrites = commandChannelOverwrites(guild, botId, adminRoleId);

  /**
   * Garante um canal de texto de comando: procura pelo id salvo → por um canal com o mesmo nome →
   * cria; reaplica as permissões (para o bot sempre poder abrir tópicos/fixar ajuda e o ADMIN ver
   * os tópicos privados) e fixa/atualiza a ajuda. Best-effort — devolve o id ou null se falhar.
   * @param {{ stateKey: string, name: string, helpKey: string, topic: any, preferredConfigId?: string }} input
   * @returns {Promise<string | null>}
   */
  async function ensureOneCommandChannel({ stateKey, name, legacyName, helpKey, topic, preferredConfigId }) {
    try {
      const preferredId = state.channels[stateKey] ?? preferredConfigId ?? null;
      let channel = preferredId ? await guild.channels.fetch(preferredId).catch(() => null) : null;
      if (!channel || channel.type !== ChannelType.GuildText) {
        const channels = await guild.channels.fetch();
        channel =
          channels.find(
            (candidate) => candidate?.type === ChannelType.GuildText && candidate.name === name,
          ) ?? null;
      }
      if (!channel || channel.type !== ChannelType.GuildText) {
        ensureCanCreate("canal", name);
        channel = await guild.channels.create({
          name,
          type: ChannelType.GuildText,
          permissionOverwrites: overwrites,
          reason: REASON,
        });
      } else {
        await channel.permissionOverwrites
          .set(overwrites, `${REASON} (revisão de acesso)`)
          .catch((error) =>
            logger.warn(
              { error: String(error), channelId: channel?.id },
              "Não foi possível revisar as permissões de um canal de comando.",
            ),
          );
      }
      if (legacyName && channel.name === legacyName) {
        // Migração única (por ID) do nome antigo em inglês para o novo em português; só renomeia se o
        // canal ainda estiver com o nome antigo, sem sobrescrever um nome personalizado depois.
        await channel.setName(name).catch(() => undefined);
      }
      if (state.channels[stateKey] !== channel.id) {
        state.channels[stateKey] = channel.id;
        await persist();
      }
      await ensurePinnedCommandHelp({
        channel,
        state,
        persist,
        key: `${helpKey}:${channel.id}`,
        topic,
        logger,
      });
      return channel.id;
    } catch (error) {
      logger.warn({ error: String(error), name }, "Falha ao garantir um canal de comando.");
      return null;
    }
  }

  const clubCreationChannelId = await ensureOneCommandChannel({
    stateKey: "clubCreationChannelId",
    name: CLUB_CREATION_CHANNEL_NAME,
    legacyName: CLUB_CREATION_CHANNEL_LEGACY_NAME,
    helpKey: "creation",
    topic: COMMAND_HELP.clubCreation,
    preferredConfigId: discordConfig?.clubs?.creationChannelId,
  });
  const matchCommandChannelId = await ensureOneCommandChannel({
    stateKey: "matchCommandChannelId",
    name: MATCH_COMMAND_CHANNEL_NAME,
    legacyName: MATCH_COMMAND_CHANNEL_LEGACY_NAME,
    helpKey: "match",
    topic: COMMAND_HELP.match,
    preferredConfigId: discordConfig?.championship?.matchCommandChannelId,
  });

  // Ajuda fixada no canal de contratação já existente (club-signings), onde `/entrar-clube` roda.
  const signingsId = discordConfig?.clubs?.clubSigningsChannelId;
  if (signingsId) {
    try {
      const channel = await client.channels.fetch(signingsId).catch(() => null);
      if (channel && channel.type === ChannelType.GuildText) {
        await ensurePinnedCommandHelp({
          channel,
          state,
          persist,
          key: `hiring:${channel.id}`,
          topic: COMMAND_HELP.hiring,
          logger,
        });
      }
    } catch (error) {
      logger.warn(
        { error: String(error) },
        "Falha ao fixar a ajuda de /entrar-clube no canal de contratação.",
      );
    }
  }

  return { clubCreationChannelId, matchCommandChannelId };
}

/**
 * Recria a mensagem de ajuda FIXADA de um canal de comando (`criar-clube` / `contratacoes`) se
 * alguém a apagar com o bot já rodando — o mesmo autocuidado que os painéis de Score Mundial e de
 * Ranking de Clubes têm via `MessageDelete`, e que os posts do fórum de ajuda têm via `ThreadDelete`
 * ({@link recreateDeletedHelpPost}). Só age quando o id apagado é o id ATUAL de alguma ajuda fixada
 * rastreada em `COMMAND_CHANNELS_SETTING_KEY.help`; republica com o conteúdo mais recente de
 * {@link COMMAND_HELP} e refixa. Best-effort: qualquer falha é registrada e ignorada.
 * @param {{
 *   client: import("discord.js").Client,
 *   deletedMessageId: string | null | undefined,
 *   settingsRepository: (ReturnType<typeof import("@sopo/database").createSettingsRepository>) | null,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} options
 */
export async function recreateDeletedCommandHelp({ client, deletedMessageId, settingsRepository, logger }) {
  if (!settingsRepository || !deletedMessageId) return;
  /** @type {any} */
  const state = await settingsRepository.get(COMMAND_CHANNELS_SETTING_KEY);
  if (!state || typeof state !== "object" || !state.help || typeof state.help !== "object") return;
  const entry = Object.entries(state.help).find(([, messageId]) => messageId === deletedMessageId);
  if (!entry) return;
  const key = entry[0];
  // Rede de segurança anti-laço: se esta vaga de ajuda já foi recriada há pouco, ignora (evita
  // apaga-recria em rajada, inclusive com duas instâncias do bot durante um deploy sobreposto).
  if (throttleHelpRecreate(`cmd:${key}`)) return;
  const separator = key.indexOf(":");
  const kind = key.slice(0, separator);
  const channelId = key.slice(separator + 1);
  const topic =
    kind === "creation"
      ? COMMAND_HELP.clubCreation
      : kind === "hiring"
        ? COMMAND_HELP.hiring
        : kind === "match"
          ? COMMAND_HELP.match
          : null;
  if (!topic) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) return;
  state.channels = state.channels ?? {};
  // ensurePinnedCommandHelp vê o id salvo (agora apagado), não encontra a mensagem e republica +
  // refixa, gravando o id novo. Mesmo caminho de auto-cura do boot, só que disparado na hora.
  await ensurePinnedCommandHelp({
    channel,
    state,
    persist: () => settingsRepository.set(COMMAND_CHANNELS_SETTING_KEY, state),
    key,
    topic,
    logger,
  });
  logger.info({ key }, "Ajuda fixada de canal de comando recriada após exclusão.");
}

/**
 * @param {{
 *   roles: Record<string, import("discord.js").Role>,
 *   textChannels: Record<string, import("discord.js").TextChannel>,
 *   clubCategories: Record<string, import("discord.js").CategoryChannel>,
 *   languageResources: Record<string, { categoryId: string, helpForumId: string, hiringForumId: string, matchForumId: string, findTeamId: string }>,
 *   matchesCategory: import("discord.js").CategoryChannel,
 *   guild: import("discord.js").Guild,
 * }} input
 */
function buildGeneratedEnvFile({
  roles,
  textChannels,
  clubCategories,
  languageResources,
  matchesCategory,
  guild,
}) {
  const enLang = languageResources.en;
  const esBrLang = languageResources["es-br"];
  const lines = [
    "# Gerado automaticamente pelo provisionamento inicial do SOPO — não editado manualmente.",
    "# Copie as linhas abaixo para o seu .env (mantenha o restante do arquivo como já estava).",
    `# Servidor: ${guild.name} (${guild.id})`,
    "",
    "DISCORD_GUILD_ID=" + guild.id,
    "",
    "# Etapa 1 — ranque de jogadores.",
    "DISCORD_RANKING_CHANNEL_ID=" + textChannels.rankingChannelId.id,
    "DISCORD_ROLE_GOALKEEPER_ID=" + roles.goalkeeperRoleId.id,
    "DISCORD_ROLE_DEFENDER_ID=" + roles.defenderRoleId.id,
    "DISCORD_ROLE_MIDFIELDER_ID=" + roles.midfielderRoleId.id,
    "DISCORD_ROLE_FORWARD_ID=" + roles.forwardRoleId.id,
    "DISCORD_ROLE_ENGLISH_ID=" + roles.englishRoleId.id,
    "DISCORD_ROLE_PORTUGUESE_ID=" + roles.portugueseRoleId.id,
    "DISCORD_ROLE_SPANISH_ID=" + roles.spanishRoleId.id,
    "",
    "# Etapa 2 — clubes.",
    "DISCORD_CLUB_ADMIN_CHANNEL_ID=" + textChannels.adminChannelId.id,
    "DISCORD_ROLE_ADMIN_ID=" + roles.adminRoleId.id,
    "DISCORD_ROLE_FOUNDER_ID=" + roles.founderRoleId.id,
    "DISCORD_ROLE_BOARD_ID=" + roles.boardRoleId.id,
    ...CLUB_CATEGORY_PLAN.map((plan) => `${plan.envVar}=${clubCategories[plan.key].id}`),
    "",
    "# Etapa 2 — liga de clubes e contratação/transferência (RF-CLB / RF-CON).",
    "DISCORD_CLUB_RANKING_CHANNEL_ID=" + textChannels.clubRankingChannelId.id,
    "DISCORD_CLUB_SIGNINGS_CHANNEL_ID=" + textChannels.clubSigningsChannelId.id,
    "# Fóruns de contratação por idioma (RF-CON-001): o módulo vigia os dois ao mesmo tempo.",
    "DISCORD_CLUB_CANDIDACY_FORUM_EN_ID=" + enLang.hiringForumId,
    "DISCORD_CLUB_CANDIDACY_FORUM_ES_BR_ID=" + esBrLang.hiringForumId,
    "",
    "# Estrutura por idioma (referência). Os fóruns de ajuda já vêm com posts explicativos e o",
    "# canal 'procurar time' é livre — nenhuma variável abaixo precisa ser ligada para funcionar.",
    "#   EN      → ajuda=" + enLang.helpForumId + "  procurar-time=" + enLang.findTeamId,
    "#   ES - BR → ajuda=" + esBrLang.helpForumId + "  procurar-time=" + esBrLang.findTeamId,
    "",
    "# Reservados para partidas (RF-PAR) e campeonato (RF-CAM) — as partidas já têm um fórum por",
    "# idioma criado, mas o módulo ainda não foi construído nesta versão.",
    "DISCORD_ROLE_ORGANIZER_ID=" + roles.organizerRoleId.id,
    "DISCORD_ROLE_CAMP_ID=" + roles.champRoleId.id,
    "# Fóruns de partida por idioma (RF-PAR-001): um post `/partida` abre uma fila em cada um.",
    "DISCORD_MATCH_FORUM_EN_ID=" + enLang.matchForumId,
    "DISCORD_MATCH_FORUM_ES_BR_ID=" + esBrLang.matchForumId,
    "DISCORD_MATCHES_CATEGORY_ID=" + matchesCategory.id,
    "DISCORD_CHAMPIONSHIP_CHANNEL_ID=" + textChannels.championshipChannelId.id,
    "DISCORD_FOUNDERS_CHANNEL_ID=" + textChannels.foundersChannelId.id,
    "",
    "# Depois de colar acima, lembre de ligar:",
    "# DISCORD_ENABLED=true",
    "# DISCORD_PLAYER_RANKING_ENABLED=true",
    "# DISCORD_CLUBS_ENABLED=true",
    "",
  ];
  return lines.join("\n");
}
