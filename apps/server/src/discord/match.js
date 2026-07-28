import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  canPickNormalTeam,
  CHECK_IN_GRACE_MS,
  CHECK_IN_WARNING_MS,
  evaluateNormalTeams,
  formatQueueId,
  formatRoomName,
  formMixTeams,
  generateRoomPassword,
  GOALKEEPERS_PER_MATCH,
  MATCH_CANCEL_WINDOW_MS,
  MATCH_DURATION_MS,
  MATCH_TEAM_SIZES,
  MatchError,
  QUEUE_FILL_MS,
  READY_MS,
  requiredParticipants,
  rollMatchMmr,
  rollMatchMmrForSize,
  tallyMatchVotes,
} from "@sopo/core";
import { discordErrorDetails } from "./error-details.js";
import {
  createInteractionGate,
  protectDiscordEvent,
  respondToInteractionSafely,
} from "./interaction-safety.js";
import { trilingualEmbeds } from "./trilingual-embeds.js";

const MATCH_PREFIX = "sopo:match:";
const SETUP_PREFIX = `${MATCH_PREFIX}setup:`;
const JOIN_ID = `${MATCH_PREFIX}join`;
const LEAVE_ID = `${MATCH_PREFIX}leave`;
const GK_ON_ID = `${MATCH_PREFIX}gk-on`;
const GK_OFF_ID = `${MATCH_PREFIX}gk-off`;
const CHECK_IN_ID = `${MATCH_PREFIX}checkin`;
const PICK_PREFIX = `${MATCH_PREFIX}pick:`;
const LEAVE_TEAM_ID = `${MATCH_PREFIX}leave-team`;
const READY_ID = `${MATCH_PREFIX}ready`;
// Resultado por VOTAÇÃO DA MAIORIA (RF-PAR-009): todos os participantes votam no vencedor; o time
// que alcançar a maioria de TODOS os participantes (6/10, 7/12, etc.) vence. Sem maioria na janela,
// a partida é anulada e todos perdem 30 de MMR.
const VOTE_PREFIX = `${MATCH_PREFIX}vote:`;
// Cancelamento pelo dono da partida, permitido só nos primeiros minutos após o início (2.0.0).
const CANCEL_MATCH_ID = `${MATCH_PREFIX}cancel`;

const MATCH_TITLE = "/partida";
// Comando de barra da fila de partida (1.15.20): usado num canal de texto dedicado, abre um tópico
// PÚBLICO onde a fila acontece. O fórum `/partida` segue como reserva de entrada.
const MATCH_COMMAND_NAME = "partida";

/** @param {import("discord.js").Guild} guild */
async function registerMatchCommand(guild) {
  const definition = new SlashCommandBuilder()
    .setName(MATCH_COMMAND_NAME)
    .setNameLocalizations({ "en-US": "match", "pt-BR": "partida", "es-ES": "partido" })
    .setDescription("Abre uma fila de partida num tópico")
    .setDescriptionLocalizations({
      "en-US": "Open a match queue in a thread",
      "pt-BR": "Abre uma fila de partida num tópico",
      "es-ES": "Abre una cola de partido en un hilo",
    })
    .addStringOption((option) =>
      option
        .setName("formato")
        .setNameLocalizations({ "en-US": "format", "pt-BR": "formato", "es-ES": "formato" })
        .setDescription("Tamanho da partida")
        .setDescriptionLocalizations({
          "en-US": "Match size",
          "pt-BR": "Tamanho da partida",
          "es-ES": "Tamaño del partido",
        })
        .setRequired(true)
        .addChoices(
          { name: "4v4", value: "4" },
          { name: "5v5", value: "5" },
          { name: "6v6", value: "6" },
          { name: "7v7", value: "7" },
          { name: "11v11", value: "11" },
        ),
    )
    .addStringOption((option) =>
      option
        .setName("modo")
        .setNameLocalizations({ "en-US": "mode", "pt-BR": "modo", "es-ES": "modo" })
        .setDescription("Modo da partida")
        .setDescriptionLocalizations({
          "en-US": "Match mode",
          "pt-BR": "Modo da partida",
          "es-ES": "Modo del partido",
        })
        .setRequired(true)
        .addChoices({ name: "MIX", value: "MIX" }, { name: "NORMAL", value: "NORMAL" }),
    )
    .addStringOption((option) =>
      option
        .setName("duracao")
        .setNameLocalizations({ "en-US": "duration", "pt-BR": "duracao", "es-ES": "duracion" })
        .setDescription("Duração da partida (padrão 30 min)")
        .setDescriptionLocalizations({
          "en-US": "Match duration (default 30 min)",
          "pt-BR": "Duração da partida (padrão 30 min)",
          "es-ES": "Duración del partido (por defecto 30 min)",
        })
        .setRequired(false)
        .addChoices(
          { name: "5 min", value: "5" },
          { name: "10 min", value: "10" },
          { name: "15 min", value: "15" },
          { name: "30 min", value: "30" },
        ),
    )
    .toJSON();
  const existingCommands = await guild.commands.fetch();
  const existing = existingCommands.find((command) => command.name === definition.name);
  if (existing) {
    await guild.commands.edit(existing.id, definition);
  } else {
    await guild.commands.create(definition);
  }
}

const PANEL_COLOR = 0x5c7cfa;
const CANCEL_COLOR = 0xfa5252;
const RESULT_COLOR = 0x12b886;

const TEAM_LABELS = /** @type {const} */ ({
  TEAM_A: "🔵 Team A",
  TEAM_B: "🔴 Team B",
});


// Só em inglês a partir da 1.15.20 (chrome de uma linha: nome de campo de embed). O texto
// instrutivo segue trilíngue empilhado via `trilingualBlock`. Assinatura mantida.
/** @param {string} english @param {string} _portuguese @param {string} _spanish */
function trilingualTitle(english, _portuguese, _spanish) {
  return english;
}

/** @param {string} english @param {string} portuguese @param {string} spanish */
function trilingualBlock(english, portuguese, spanish) {
  return `🇺🇸 ${english}\n\n🇧🇷 ${portuguese}\n\n🇪🇸 ${spanish}`;
}

/** Mensagens de erro pessoais (efêmeras) do módulo de partidas, sempre trilíngues (o post é
 * compartilhado por até 12 pessoas de idiomas diferentes). O português vem de `error.message`.
 * @param {unknown} error */
function matchErrorMessage(error) {
  if (!(error instanceof MatchError)) {
    return trilingualBlock(
      "Something went wrong. Please try again.",
      "Algo deu errado. Tente novamente.",
      "Algo salió mal. Inténtalo de nuevo.",
    );
  }
  const englishByCode = /** @type {Record<string, string>} */ ({
    MATCH_PROFILE_REQUIRED: "Create your player profile in the World Score before playing.",
    MATCH_ALREADY_IN_QUEUE: "You're already in an active queue or match.",
    MATCH_LOCKED_OUT: "You're temporarily blocked from queues for missing a match.",
    MATCH_FULL: "The queue is already full.",
    MATCH_NOT_FILLING: "This queue is no longer open.",
    MATCH_NOT_PARTICIPANT: "You're not in this match.",
    MATCH_GOALKEEPERS_FULL: "Both goalkeeper slots are already taken.",
    MATCH_NOT_CHECK_IN: "Check-in isn't open.",
    MATCH_NOT_READY_FOR_CHECK_IN: "The queue isn't full with two goalkeepers yet.",
    MATCH_NOT_PICKING: "Team selection isn't open.",
    MATCH_NOT_READY_CHECK: "The PRONTO confirmation isn't open.",
    MATCH_NOT_VOTING: "Voting isn't open.",
    MATCH_NOT_FOUND: "Queue not found.",
  });
  const spanishByCode = /** @type {Record<string, string>} */ ({
    MATCH_PROFILE_REQUIRED: "Crea tu perfil de jugador en la Clasificación Mundial antes de jugar.",
    MATCH_ALREADY_IN_QUEUE: "Ya estás en una cola o partido activo.",
    MATCH_LOCKED_OUT: "Estás bloqueado temporalmente de las colas por faltar a un partido.",
    MATCH_FULL: "La cola ya está llena.",
    MATCH_NOT_FILLING: "Esta cola ya no está abierta.",
    MATCH_NOT_PARTICIPANT: "No estás en este partido.",
    MATCH_GOALKEEPERS_FULL: "Las dos plazas de portero ya están ocupadas.",
    MATCH_NOT_CHECK_IN: "El check-in no está abierto.",
    MATCH_NOT_READY_FOR_CHECK_IN: "La cola aún no está llena con dos porteros.",
    MATCH_NOT_PICKING: "La selección de equipo no está abierta.",
    MATCH_NOT_READY_CHECK: "La confirmación PRONTO no está abierta.",
    MATCH_NOT_VOTING: "La votación no está abierta.",
    MATCH_NOT_FOUND: "Cola no encontrada.",
  });
  const english = englishByCode[error.code] ?? "The action could not be completed.";
  const spanish = spanishByCode[error.code] ?? "No se pudo completar la acción.";
  return trilingualBlock(english, error.message, spanish);
}

/** @param {{ discordUserId: string, isGoalkeeper: boolean }} participant */
function participantLine(participant) {
  return `<@${participant.discordUserId}>${participant.isGoalkeeper ? " 🧤" : ""}`;
}

/** @param {any[]} participants */
function mentionList(participants) {
  return participants.length > 0
    ? participants.map((p) => `<@${p.discordUserId}>`).join(" ")
    : "—";
}

/** Painel inicial: o dono do post escolhe tamanho e modo (RF-PAR-001). */
function buildSetupPanel() {
  const embeds = trilingualEmbeds({
    color: PANEL_COLOR,
    title: ["Organize a match", "Organizar partida", "Organizar partido"],
    description: [
      "Pick the size and mode. You'll be enrolled automatically and must check in like everyone else.",
      "Escolha o tamanho e o modo. Você entra automaticamente e faz check-in como todo mundo.",
      "Elige el tamaño y el modo. Entras automáticamente y haces check-in como todos.",
    ],
  });
  // Uma linha por modo, um botão por tamanho (4v4–7v7). Gerado de MATCH_TEAM_SIZES para não
  // desalinhar dos tamanhos válidos do domínio (2.0.0).
  const mixRow = new ActionRowBuilder().addComponents(
    ...MATCH_TEAM_SIZES.map((size) =>
      new ButtonBuilder()
        .setCustomId(`${SETUP_PREFIX}${size}:MIX`)
        .setLabel(`${size}v${size} MIX`)
        .setStyle(ButtonStyle.Primary),
    ),
  );
  const normalRow = new ActionRowBuilder().addComponents(
    ...MATCH_TEAM_SIZES.map((size) =>
      new ButtonBuilder()
        .setCustomId(`${SETUP_PREFIX}${size}:NORMAL`)
        .setLabel(`${size}v${size} NORMAL`)
        .setStyle(ButtonStyle.Secondary),
    ),
  );
  return {
    embeds,
    components: [mixRow.toJSON(), normalRow.toJSON()],
    allowedMentions: { parse: [] },
  };
}

/** Painel da fila em preenchimento (RF-PAR-002/003). */
function buildQueuePanel(queue) {
  const total = requiredParticipants(queue.teamSize);
  const goalkeepers = queue.participants.filter((p) => p.isGoalkeeper).length;
  const embed = new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setTitle(`${formatQueueId(queue.queueNumber)} • ${queue.teamSize}v${queue.teamSize} ${queue.mode}`)
    .setDescription(
      trilingualBlock(
        `Join in. The queue must fill within 5 minutes. Exactly ${GOALKEEPERS_PER_MATCH} goalkeepers are required (any player) and they end up on opposite teams.`,
        `Entrem. A fila precisa encher em 5 minutos. São exigidos exatamente ${GOALKEEPERS_PER_MATCH} goleiros (qualquer um) e eles ficam em times opostos.`,
        `Únanse. La cola debe llenarse en 5 minutos. Se exigen exactamente ${GOALKEEPERS_PER_MATCH} porteros (cualquiera) y quedan en equipos opuestos.`,
      ),
    )
    .addFields(
      {
        name: trilingualTitle(
          `Players (${queue.participants.length}/${total})`,
          `Jogadores (${queue.participants.length}/${total})`,
          `Jugadores (${queue.participants.length}/${total})`,
        ),
        value: queue.participants.map(participantLine).join("\n") || "—",
      },
      {
        name: trilingualTitle(
          `Goalkeepers ${goalkeepers}/${GOALKEEPERS_PER_MATCH}`,
          `Goleiros ${goalkeepers}/${GOALKEEPERS_PER_MATCH}`,
          `Porteros ${goalkeepers}/${GOALKEEPERS_PER_MATCH}`,
        ),
        value: mentionList(queue.participants.filter((p) => p.isGoalkeeper)),
      },
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(JOIN_ID).setEmoji("✅").setLabel("Entrar").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(LEAVE_ID).setEmoji("🚪").setLabel("Sair").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(GK_ON_ID).setEmoji("🧤").setLabel("Be goalkeeper").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(GK_OFF_ID).setLabel("Stop being GK").setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed.toJSON()], components: [row.toJSON()], allowedMentions: { parse: [] } };
}

/** Painel de check-in (RF-PAR-004). @param {any} queue @param {{ warned?: boolean }} [options] */
function buildCheckInPanel(queue, { warned = false } = {}) {
  const pending = queue.participants.filter((p) => !p.checkedInAt);
  const embed = new EmbedBuilder()
    .setColor(warned ? 0xffa94d : PANEL_COLOR)
    .setTitle(
      trilingualTitle(
        `Check-in • ${formatQueueId(queue.queueNumber)}`,
        `Check-in • ${formatQueueId(queue.queueNumber)}`,
        `Check-in • ${formatQueueId(queue.queueNumber)}`,
      ),
    )
    .setDescription(
      warned
        ? trilingualBlock(
            "Two minutes left! Everyone must confirm or the match is cancelled and no-shows lose 10 MMR.",
            "Faltam dois minutos! Todos precisam confirmar ou a partida é cancelada e os ausentes perdem 10 de MMR.",
            "¡Quedan dos minutos! Todos deben confirmar o el partido se cancela y los ausentes pierden 10 de MMR.",
          )
        : trilingualBlock(
            "The queue is full. Everyone must confirm presence. No-shows lose 10 MMR and are blocked for 10 minutes.",
            "A fila encheu. Todos precisam confirmar presença. Os ausentes perdem 10 de MMR e ficam 10 minutos bloqueados.",
            "La cola se llenó. Todos deben confirmar. Los ausentes pierden 10 de MMR y quedan 10 minutos bloqueados.",
          ),
    )
    .addFields(
      {
        name: trilingualTitle("Confirmed", "Confirmados", "Confirmados"),
        value: mentionList(queue.participants.filter((p) => p.checkedInAt)),
      },
      {
        name: trilingualTitle("Pending", "Faltando", "Faltando"),
        value: mentionList(pending),
      },
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(CHECK_IN_ID)
      .setEmoji("✅")
      .setLabel("Check in")
      .setStyle(ButtonStyle.Success),
  );
  return {
    content: pending.length > 0 ? mentionList(pending) : undefined,
    embeds: [embed.toJSON()],
    components: [row.toJSON()],
    allowedMentions: { users: pending.map((p) => p.discordUserId) },
  };
}

/** Painel de escolha de time no modo NORMAL (RF-PAR-005). @param {any} queue */
function buildTeamPickPanel(queue) {
  const teamA = queue.participants.filter((p) => p.team === "TEAM_A");
  const teamB = queue.participants.filter((p) => p.team === "TEAM_B");
  const unassigned = queue.participants.filter((p) => !p.team);
  const embed = new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setTitle(
      trilingualTitle(
        `Pick your team • ${formatQueueId(queue.queueNumber)}`,
        `Escolha seu time • ${formatQueueId(queue.queueNumber)}`,
        `Elige tu equipo • ${formatQueueId(queue.queueNumber)}`,
      ),
    )
    .setDescription(
      trilingualBlock(
        `Each team needs ${queue.teamSize} players with exactly one goalkeeper. The two goalkeepers must be on opposite teams.`,
        `Cada time precisa de ${queue.teamSize} jogadores com exatamente um goleiro. Os dois goleiros ficam em times opostos.`,
        `Cada equipo necesita ${queue.teamSize} jugadores con exactamente un portero. Los dos porteros van en equipos opuestos.`,
      ),
    )
    .addFields(
      { name: `${TEAM_LABELS.TEAM_A} (${teamA.length}/${queue.teamSize})`, value: teamA.map(participantLine).join("\n") || "—" },
      { name: `${TEAM_LABELS.TEAM_B} (${teamB.length}/${queue.teamSize})`, value: teamB.map(participantLine).join("\n") || "—" },
      { name: trilingualTitle("No team yet", "Sem time", "Sin equipo"), value: mentionList(unassigned) },
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${PICK_PREFIX}TEAM_A`).setLabel("Entrar no Time A").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`${PICK_PREFIX}TEAM_B`).setLabel("Entrar no Time B").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(LEAVE_TEAM_ID).setLabel("Sair do time").setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed.toJSON()], components: [row.toJSON()], allowedMentions: { parse: [] } };
}

/** Painel da sala + PRONTO (RF-PAR-007/008). @param {any} queue */
function buildRoomPanel(queue) {
  const teamA = queue.participants.filter((p) => p.team === "TEAM_A");
  const teamB = queue.participants.filter((p) => p.team === "TEAM_B");
  const pending = queue.participants.filter((p) => !p.readyAt);
  const embed = new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setTitle(`🎮 ${queue.roomName}`)
    .setDescription(
      trilingualBlock(
        "Teams are set. Join the room and press PRONTO within 2 minutes. Missing it costs 10 MMR and a 10-minute block.",
        "Os times estão prontos. Entrem na sala e apertem PRONTO em até 2 minutos. Faltar custa 10 de MMR e 10 minutos de bloqueio.",
        "Los equipos están listos. Entren a la sala y pulsen PRONTO en 2 minutos. Faltar cuesta 10 de MMR y 10 minutos de bloqueo.",
      ),
    )
    .addFields(
      {
        name: trilingualTitle("Room", "Sala", "Sala"),
        value: `**${queue.roomName}**\n${trilingualTitle("Password", "Senha", "Contraseña")}: \`${queue.password}\`\n${trilingualTitle("Host", "Host", "Anfitrión")}: <@${queue.creatorDiscordUserId}>`,
      },
      { name: `${TEAM_LABELS.TEAM_A}`, value: teamA.map(participantLine).join("\n") || "—" },
      { name: `${TEAM_LABELS.TEAM_B}`, value: teamB.map(participantLine).join("\n") || "—" },
      { name: trilingualTitle("Waiting on READY", "Faltam READY", "Falta READY"), value: mentionList(pending) },
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(READY_ID).setEmoji("🎯").setLabel("READY").setStyle(ButtonStyle.Success),
  );
  return {
    content: pending.length > 0 ? mentionList(pending) : undefined,
    embeds: [embed.toJSON()],
    components: [row.toJSON()],
    allowedMentions: { users: pending.map((p) => p.discordUserId) },
  };
}

/** Painel ÚNICO da partida ao vivo: aparece assim que a partida começa (2.0.0). Mostra a sala, a
 * senha, o host, os dois times e a VOTAÇÃO da maioria (RF-PAR-009) — todos votam no vencedor desde o
 * início, e o resultado sai assim que houver maioria. Traz o botão de cancelar (só o dono, nos
 * primeiros minutos). @param {any} queue */
function buildVotePanel(queue) {
  const tally = tallyMatchVotes(queue.votes ?? [], queue.participants.length);
  const teamA = queue.participants.filter((p) => p.team === "TEAM_A");
  const teamB = queue.participants.filter((p) => p.team === "TEAM_B");
  const durationMinutes = queue.durationMinutes ?? 30;
  const cancelMinutes = Math.round(MATCH_CANCEL_WINDOW_MS / 60_000);
  const embed = new EmbedBuilder()
    .setColor(RESULT_COLOR)
    .setTitle(
      `🗳️ ${trilingualTitle("Match on — vote the winner", "Partida rolando — votem o vencedor", "Partido en marcha — voten al ganador")} — ${formatQueueId(queue.queueNumber)}`,
    )
    .setDescription(
      trilingualBlock(
        `The match is on — vote the winner whenever it ends. The team reaching a majority of all ${queue.participants.length} players (${tally.majority}) wins. No majority within ${durationMinutes} minutes voids the match and everyone loses 30 MMR.`,
        `A partida está rolando — votem no vencedor assim que ela acabar. O time que alcançar a maioria dos ${queue.participants.length} jogadores (${tally.majority}) vence. Sem maioria em ${durationMinutes} minutos, a partida é anulada e todos perdem 30 de MMR.`,
        `El partido está en marcha — voten al ganador cuando termine. El equipo que alcance la mayoría de los ${queue.participants.length} jugadores (${tally.majority}) gana. Sin mayoría en ${durationMinutes} minutos, el partido se anula y todos pierden 30 de MMR.`,
      ),
    )
    .addFields(
      {
        name: trilingualTitle("Room", "Sala", "Sala"),
        value: `**${queue.roomName}**\n${trilingualTitle("Password", "Senha", "Contraseña")}: \`${queue.password}\`\n${trilingualTitle("Host", "Host", "Anfitrión")}: <@${queue.creatorDiscordUserId}>`,
      },
      {
        name: `${TEAM_LABELS.TEAM_A} — ${tally.teamA}/${tally.majority}`,
        value: teamA.map(participantLine).join("\n") || "—",
      },
      {
        name: `${TEAM_LABELS.TEAM_B} — ${tally.teamB}/${tally.majority}`,
        value: teamB.map(participantLine).join("\n") || "—",
      },
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${VOTE_PREFIX}TEAM_A`)
      .setLabel(`Vote ${TEAM_LABELS.TEAM_A}`)
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`${VOTE_PREFIX}TEAM_B`)
      .setLabel(`Vote ${TEAM_LABELS.TEAM_B}`)
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(CANCEL_MATCH_ID)
      .setEmoji("🛑")
      .setLabel(`Cancel (host, ${cancelMinutes} min)`)
      .setStyle(ButtonStyle.Secondary),
  );
  return { content: undefined, embeds: [embed.toJSON()], components: [row.toJSON()], allowedMentions: { parse: [] } };
}

/** Mensagem final de resultado concluído (RF-PAR-010). @param {any} queue */
function buildResultMessage(queue) {
  const winners = queue.participants.filter((p) => p.team === queue.winningTeam);
  const losers = queue.participants.filter((p) => p.team && p.team !== queue.winningTeam);
  const embed = new EmbedBuilder()
    .setColor(RESULT_COLOR)
    .setTitle(
      trilingualTitle(
        `${TEAM_LABELS[queue.winningTeam]} won!`,
        `${TEAM_LABELS[queue.winningTeam]} venceu!`,
        `¡${TEAM_LABELS[queue.winningTeam]} ganó!`,
      ),
    )
    .setDescription(
      trilingualBlock(
        `Winners gained +${queue.mmrRoll} MMR, losers lost ${queue.mmrRoll}.`,
        `Vencedores ganharam +${queue.mmrRoll} de MMR, perdedores perderam ${queue.mmrRoll}.`,
        `Los ganadores ganaron +${queue.mmrRoll} de MMR, los perdedores perdieron ${queue.mmrRoll}.`,
      ),
    )
    .addFields(
      { name: `🏆 ${TEAM_LABELS[queue.winningTeam]}`, value: mentionList(winners) },
      { name: trilingualTitle("Defeated", "Derrotados", "Derrotados"), value: mentionList(losers) },
    );
  return { content: undefined, embeds: [embed.toJSON()], components: [], allowedMentions: { parse: [] } };
}

const CANCEL_MESSAGES = /** @type {Record<string, [string, string, string]>} */ ({
  QUEUE_TIMEOUT: [
    "The queue wasn't filled in 5 minutes. It was cancelled.",
    "A fila não encheu em 5 minutos. Foi cancelada.",
    "La cola no se llenó en 5 minutos. Fue cancelada.",
  ],
  CREATOR_LEFT: [
    "The host left, so the whole queue was cancelled.",
    "O criador saiu, então toda a fila foi cancelada.",
    "El anfitrión salió, así que toda la cola fue cancelada.",
  ],
  CHECK_IN_TIMEOUT: [
    "Not everyone confirmed check-in. No-shows lost 10 MMR and were blocked for 10 minutes.",
    "Nem todos confirmaram o check-in. Os ausentes perderam 10 de MMR e ficaram 10 minutos bloqueados.",
    "No todos confirmaron el check-in. Los ausentes perdieron 10 de MMR y quedaron 10 minutos bloqueados.",
  ],
  READY_TIMEOUT: [
    "Not everyone pressed READY. No-shows lost 10 MMR and were blocked for 10 minutes.",
    "Nem todos apertaram READY. Os ausentes perderam 10 de MMR e ficaram 10 minutos bloqueados.",
    "No todos pulsaron READY. Los ausentes perdieron 10 de MMR y quedaron 10 minutos bloqueados.",
  ],
  FORMATION_TIMEOUT: [
    "The teams weren't formed in time. The match was cancelled without penalty.",
    "Os times não foram formados a tempo. A partida foi cancelada sem penalidade.",
    "Los equipos no se formaron a tiempo. El partido fue cancelado sin penalización.",
  ],
  CREATOR_CANCELLED: [
    "The host cancelled the match within the first minutes. No MMR was changed.",
    "O dono cancelou a partida nos primeiros minutos. Nenhum MMR foi alterado.",
    "El anfitrión canceló el partido en los primeros minutos. No se cambió ningún MMR.",
  ],
  NO_MAJORITY: [
    "Voting ended without a majority. Everyone lost 30 MMR.",
    "A votação terminou sem maioria. Todos perderam 30 de MMR.",
    "La votación terminó sin mayoría. Todos perdieron 30 de MMR.",
  ],
  BOT_RESTART: [
    "The bot restarted, so this match was cancelled without penalty.",
    "O bot reiniciou, então esta partida foi cancelada sem penalidade.",
    "El bot se reinició, así que este partido fue cancelado sin penalización.",
  ],
});

/** @param {string} reason */
function buildCancelMessage(reason) {
  const [en, pt, es] = CANCEL_MESSAGES[reason] ?? [
    "The match was cancelled.",
    "A partida foi cancelada.",
    "El partido fue cancelado.",
  ];
  const embeds = trilingualEmbeds({
    color: reason === "NO_MAJORITY" || reason.includes("TIMEOUT") ? CANCEL_COLOR : 0x868e96,
    title: ["Match cancelled", "Partida cancelada", "Partido cancelado"],
    description: [en, pt, es],
  });
  return { content: undefined, embeds, components: [], allowedMentions: { parse: [] } };
}

/**
 * Controlador das partidas comuns 4v4/5v5/6v6/7v7 (RF-PAR). Segue a estrutura de `createHiringController`:
 * ouve `ThreadCreate` nos fóruns de partida por idioma (título `/partida`), um único
 * `InteractionCreate` para os botões, e mantém os prazos SÓ em memória — um reinício cancela toda
 * partida não terminal (RF-PAR-012).
 * @param {{
 *   client: import("discord.js").Client,
 *   guild: import("discord.js").Guild,
 *   config: { matchForumIds?: string[], matchesCategoryId?: string, organizerRoleId?: string, adminRoleId?: string },
 *   matchService: ReturnType<typeof import("@sopo/core").createMatchService>,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} dependencies
 */
export function createMatchController({ client, guild, config, matchService, bridge = {}, logger }) {
  const interactionGate = createInteractionGate();
  const matchForumIds = new Set(config.matchForumIds ?? []);
  const botId = client.user?.id;
  /** @type {Map<string, Set<ReturnType<typeof setTimeout>>>} */
  const queueTimers = new Map();
  /** @type {Map<string, { threadId: string, messageId: string }>} */
  const queueContext = new Map();
  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const looseTimers = new Set();

  /** @param {string} threadId Reverso de queueContext: acha o queueId de um tópico. */
  function queueIdForThread(threadId) {
    for (const [queueId, context] of queueContext) {
      if (context.threadId === threadId) return queueId;
    }
    return null;
  }

  async function assertSetup() {
    // Precisa de ao menos uma entrada: o canal do comando `/partida` (1.15.20) ou um fórum de
    // partida (reserva). Sem nenhum, não há como abrir fila.
    if (!config.matchCommandChannelId && matchForumIds.size === 0) {
      throw new Error(
        "Nenhuma entrada de partida configurada (canal do comando /partida ou fórum de partida).",
      );
    }
    // Fóruns de partida são só RESERVA (o fluxo oficial é o comando `/partida`). Configurado mas
    // apagado / inválido = só um AVISO, nunca derruba o bot (2.0.0).
    for (const forumId of matchForumIds) {
      const forum = await client.channels.fetch(forumId).catch(() => null);
      if (!forum || forum.type !== ChannelType.GuildForum) {
        logger.warn(
          { forumId },
          "Fórum de partida (reserva) ausente ou inválido — ignorando. Se você o apagou, pode remover DISCORD_MATCH_FORUM_EN_ID / DISCORD_MATCH_FORUM_ES_BR_ID do ambiente.",
        );
      }
    }
  }

  /** @param {string} queueId @param {number} delayMs @param {() => Promise<void>} fn */
  function armTimer(queueId, delayMs, fn) {
    const set = queueTimers.get(queueId) ?? new Set();
    const timer = setTimeout(() => {
      set.delete(timer);
      void fn().catch((error) => {
        logger.error(
          { discordError: discordErrorDetails(error), queueId },
          "Falha em um temporizador de partida.",
        );
      });
    }, delayMs);
    timer.unref();
    set.add(timer);
    queueTimers.set(queueId, set);
  }

  /** @param {string} queueId */
  function clearTimers(queueId) {
    const set = queueTimers.get(queueId);
    if (set) {
      for (const timer of set) clearTimeout(timer);
      queueTimers.delete(queueId);
    }
  }

  /** @param {string} threadId @param {number} delayMs */
  function scheduleThreadDeletion(threadId, delayMs) {
    const timer = setTimeout(() => {
      looseTimers.delete(timer);
      void (async () => {
        const thread = await client.channels.fetch(threadId).catch(() => null);
        if (thread && "delete" in thread) await thread.delete().catch(() => undefined);
      })();
    }, delayMs);
    timer.unref();
    looseTimers.add(timer);
  }

  /** @param {string} queueId @param {any} payload */
  async function editPanel(queueId, payload) {
    const context = queueContext.get(queueId);
    if (!context) return;
    const thread = await client.channels.fetch(context.threadId).catch(() => null);
    if (!thread || !("messages" in thread)) return;
    const message = await thread.messages.fetch(context.messageId).catch(() => null);
    if (message) await message.edit(payload).catch(() => undefined);
  }

  /** Cria os dois canais temporários das equipes (RF-PAR-006). Falha → segue só pelo post. @param {any} queue */
  async function createTeamChannels(queue) {
    if (!config.matchesCategoryId) return { teamAChannelId: null, teamBChannelId: null };
    try {
      const category = await client.channels.fetch(config.matchesCategoryId).catch(() => null);
      if (!category || category.type !== ChannelType.GuildCategory) {
        return { teamAChannelId: null, teamBChannelId: null };
      }
      /** @param {"TEAM_A" | "TEAM_B"} teamKey @param {string} suffix */
      const make = async (teamKey, suffix) => {
        const members = queue.participants.filter((p) => p.team === teamKey);
        // Canais de VOZ (RF-PAR-006, ajuste do projeto): cada time conversa por voz durante a
        // partida. As permissões de voz são Connect/Speak; o chat de texto integrado do canal de
        // voz é liberado pelo mesmo `ViewChannel`, e é onde a mensagem de apresentação é publicada.
        const overwrites = [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
          ...(botId
            ? [
                {
                  id: botId,
                  allow: [
                    PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.Connect,
                    PermissionFlagsBits.SendMessages,
                    PermissionFlagsBits.ManageChannels,
                  ],
                },
              ]
            : []),
          ...members.map((member) => ({
            id: member.discordUserId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.Speak,
              PermissionFlagsBits.SendMessages,
            ],
          })),
          ...[config.adminRoleId, config.organizerRoleId]
            .filter((roleId) => Boolean(roleId))
            .map((roleId) => ({
              id: /** @type {string} */ (roleId),
              allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.Connect,
                PermissionFlagsBits.Speak,
                PermissionFlagsBits.SendMessages,
              ],
            })),
        ];
        const channel = await guild.channels.create({
          name: `partida-${queue.queueNumber}-${suffix}`,
          type: ChannelType.GuildVoice,
          parent: category.id,
          permissionOverwrites: overwrites,
          reason: "SOPO: canal de voz temporário de equipe (RF-PAR-006)",
        });
        await channel
          .send({
            embeds: [
              new EmbedBuilder()
                .setColor(PANEL_COLOR)
                .setTitle(`${TEAM_LABELS[teamKey]} • ${formatQueueId(queue.queueNumber)}`)
                .setDescription(
                  trilingualBlock(
                    "Private voice channel for your team. It is deleted when the match ends.",
                    "Canal de voz privado do seu time. Ele é apagado quando a partida termina.",
                    "Canal de voz privado de tu equipo. Se elimina cuando el partido termina.",
                  ),
                )
                .toJSON(),
            ],
            allowedMentions: { parse: [] },
          })
          .catch(() => undefined);
        return channel.id;
      };
      const teamAChannelId = await make("TEAM_A", "a");
      const teamBChannelId = await make("TEAM_B", "b");
      return { teamAChannelId, teamBChannelId };
    } catch (error) {
      logger.warn(
        { discordError: discordErrorDetails(error), queueId: queue.id },
        "Falha ao criar os canais temporários da partida; seguindo apenas pelo post.",
      );
      return { teamAChannelId: null, teamBChannelId: null };
    }
  }

  /** @param {any} queue */
  async function deleteTeamChannels(queue) {
    for (const channelId of [queue.teamAChannelId, queue.teamBChannelId]) {
      if (!channelId) continue;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (channel && "delete" in channel) await channel.delete().catch(() => undefined);
    }
  }

  /** @param {any} queue @param {any} finalPayload @param {number} deleteDelayMs */
  async function cleanupTerminal(queue, finalPayload, deleteDelayMs) {
    clearTimers(queue.id);
    await deleteTeamChannels(queue);
    await editPanel(queue.id, finalPayload);
    const context = queueContext.get(queue.id);
    scheduleThreadDeletion(context?.threadId ?? queue.forumThreadId, deleteDelayMs);
    queueContext.delete(queue.id);
  }

  // ---- Fluxo ----

  /** @param {import("discord.js").ThreadChannel} thread */
  async function handleThreadCreate(thread) {
    if (thread.guildId !== guild.id || !matchForumIds.has(thread.parentId ?? "")) return;
    // Tópicos criados pelo PRÓPRIO bot (fila aberta pelo site, via bridge) já são montados na criação
    // — não repostar o painel de setup neles.
    if (botId && thread.ownerId === botId) return;
    // Item 14 (2.2.1): não exige mais o título "/partida". Qualquer post no fórum de partidas recebe o
    // painel de abertura da fila (o "comando" fica DENTRO do post) e só o AUTOR do post pode acioná-lo
    // — a restrição ao criador já é feita em `handleSetup` (ownerId === quem clicou).
    await thread.send(buildSetupPanel()).catch(() => undefined);
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {4 | 5 | 6 | 7} teamSize @param {"MIX" | "NORMAL"} mode */
  async function handleSetup(interaction, teamSize, mode) {
    const thread = await client.channels.fetch(interaction.channelId).catch(() => null);
    const ownerId = thread && "ownerId" in thread ? thread.ownerId : null;
    if (ownerId && ownerId !== interaction.user.id) {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        content: trilingualBlock(
          "Only whoever opened the post can set it up.",
          "Só quem abriu o post pode configurá-lo.",
          "Solo quien abrió la publicación puede configurarla.",
        ),
      });
      return;
    }
    const queue = await matchService.createQueue({
      guildId: guild.id,
      forumThreadId: interaction.channelId,
      teamSize,
      mode,
      creatorDiscordUserId: interaction.user.id,
    });
    queueContext.set(queue.id, { threadId: interaction.channelId, messageId: interaction.message.id });
    await interaction.message.edit(buildQueuePanel(queue)).catch(() => undefined);
    armTimer(queue.id, QUEUE_FILL_MS, () => onFillDeadline(queue.id));
  }

  /** Comando `/partida` (1.15.20): abre um tópico público e já monta a fila com o formato/modo
   * escolhidos. Diferente do fórum (que abre o painel de setup), o comando já traz as escolhas.
   * @param {import("discord.js").ChatInputCommandInteraction} interaction */
  async function handlePartidaCommand(interaction) {
    if (!config.matchCommandChannelId) {
      await interaction.editReply({
        content: trilingualBlock(
          "Match queues by command aren't available yet. Please try again shortly.",
          "A fila de partida por comando ainda não está disponível. Tente novamente em instantes.",
          "La cola de partido por comando aún no está disponible. Inténtalo de nuevo en breve.",
        ),
      });
      return;
    }
    if (interaction.channelId !== config.matchCommandChannelId) {
      await interaction.editReply({
        content: trilingualBlock(
          `Use this command in <#${config.matchCommandChannelId}>.`,
          `Use este comando no canal <#${config.matchCommandChannelId}>.`,
          `Usa este comando en el canal <#${config.matchCommandChannelId}>.`,
        ),
      });
      return;
    }
    const teamSize = /** @type {4 | 5 | 6 | 7 | 11} */ (Number(interaction.options.getString("formato", true)));
    const mode = /** @type {"MIX" | "NORMAL"} */ (interaction.options.getString("modo", true));
    const durationMinutes = /** @type {5 | 10 | 15 | 30} */ (
      Number(interaction.options.getString("duracao") ?? "30")
    );
    const channel = await client.channels.fetch(config.matchCommandChannelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildText) {
      throw new Error("O canal de partida não está disponível.");
    }
    // Tópico PÚBLICO: a fila precisa ser visível para todos entrarem. É `bot-owned`, então o
    // handleThreadCreate do fórum não interfere (ele ignora tópicos do próprio bot).
    const thread = await channel.threads.create({
      name: MATCH_TITLE,
      type: ChannelType.PublicThread,
      reason: "SOPO: fila de partida por comando (1.15.20)",
    });
    /** @type {any} */
    let queue = null;
    try {
      queue = await matchService.createQueue({
        guildId: guild.id,
        forumThreadId: thread.id,
        teamSize,
        mode,
        durationMinutes,
        creatorDiscordUserId: interaction.user.id,
      });
      // Arma o timer de preenchimento LOGO após criar a fila (antes de postar o painel): se o envio
      // do painel falhar, a fila ainda é anulada automaticamente em vez de prender o criador.
      armTimer(queue.id, QUEUE_FILL_MS, () => onFillDeadline(queue.id));
      const panel = await thread.send(buildQueuePanel(queue));
      queueContext.set(queue.id, { threadId: thread.id, messageId: panel.id });
    } catch (error) {
      // Se a fila chegou a ser criada mas algo depois falhou, anula já (sem MMR) para liberar o
      // criador na hora, em vez de esperar o timer; depois remove o tópico órfão.
      if (queue) {
        clearTimers(queue.id);
        queueContext.delete(queue.id);
        await matchService
          .cancelQueueById({ queueId: queue.id, reason: "Falha ao abrir a fila.", penalty: null })
          .catch(() => undefined);
      }
      await thread.delete("SOPO: fila não iniciada").catch(() => undefined);
      throw error;
    }
    await interaction.editReply({
      content: trilingualBlock(
        `✅ Your match queue is open here: ${thread.url}`,
        `✅ Sua fila de partida está aberta aqui: ${thread.url}`,
        `✅ Tu cola de partido está abierta aquí: ${thread.url}`,
      ),
    });
  }

  /** @param {string} queueId */
  async function onFillDeadline(queueId) {
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "FILLING") return;
    const cancelled = await matchService.cancelQueueById({
      queueId,
      reason: "QUEUE_TIMEOUT",
      penalty: null,
    });
    await cleanupTerminal(cancelled, buildCancelMessage("QUEUE_TIMEOUT"), 15_000);
  }

  /** @param {any} queue */
  async function maybeBeginCheckIn(queue) {
    const full = queue.participants.length === requiredParticipants(queue.teamSize);
    const goalkeepers = queue.participants.filter((p) => p.isGoalkeeper).length;
    if (!full || goalkeepers !== GOALKEEPERS_PER_MATCH) return false;
    const checkInQueue = await matchService.beginCheckIn({ queueId: queue.id });
    if (checkInQueue.state !== "CHECK_IN") return false;
    clearTimers(queue.id);
    await editPanel(queue.id, buildCheckInPanel(checkInQueue));
    armTimer(queue.id, CHECK_IN_WARNING_MS, () => onCheckInWarn(queue.id));
    armTimer(queue.id, CHECK_IN_WARNING_MS + CHECK_IN_GRACE_MS, () => onCheckInDeadline(queue.id));
    return true;
  }

  // Núcleos compartilhados pelo botão do Discord E pela ponte do site. Atualizam o painel por
  // `editPanel` (via queueContext), então funcionam sem uma interação. Assim o site e o Discord
  // rodam exatamente a mesma lógica (temporizadores, avanço de estado, painel).
  /** @param {string} forumThreadId @param {string} discordUserId */
  async function joinQueueCore(forumThreadId, discordUserId) {
    const queue = await matchService.joinQueue({ forumThreadId, discordUserId });
    const began = await maybeBeginCheckIn(queue);
    if (!began) await editPanel(queue.id, buildQueuePanel(queue));
    return queue;
  }

  /** @param {string} forumThreadId @param {string} discordUserId */
  async function leaveQueueCore(forumThreadId, discordUserId) {
    const { queue, cancelledByCreator } = await matchService.leaveQueue({ forumThreadId, discordUserId });
    if (cancelledByCreator) {
      await cleanupTerminal(queue, buildCancelMessage("CREATOR_LEFT"), 15_000);
    } else {
      await editPanel(queue.id, buildQueuePanel(queue));
    }
    return { queue, cancelledByCreator };
  }

  /** @param {string} forumThreadId @param {string} discordUserId @param {boolean} isGoalkeeper */
  async function setGoalkeeperCore(forumThreadId, discordUserId, isGoalkeeper) {
    const queue = await matchService.setGoalkeeper({ forumThreadId, discordUserId, isGoalkeeper });
    const began = await maybeBeginCheckIn(queue);
    if (!began) await editPanel(queue.id, buildQueuePanel(queue));
    return queue;
  }

  /** Núcleo da escolha de time no modo NORMAL (RF-PAR-005), chamado pela PONTE do site. Espelha
   * `handlePickTeam`, mas atualiza o painel do tópico por `editPanel` (sem interação) e PROPAGA os
   * erros como `MatchError` para o site responder o status certo. @param {string} forumThreadId
   * @param {string} discordUserId @param {"TEAM_A" | "TEAM_B" | null} team */
  async function pickTeamCore(forumThreadId, discordUserId, team) {
    const current = await matchService.findQueueByThreadId(forumThreadId);
    if (!current || current.state !== "TEAM_FORMATION") {
      throw new MatchError("MATCH_NOT_PICKING", "A escolha de time não está aberta.", 409);
    }
    const mover = current.participants.find((p) => p.discordUserId === discordUserId);
    if (!mover) throw new MatchError("MATCH_NOT_PARTICIPANT", "Você não está nesta partida.", 409);
    if (team !== null && !canPickNormalTeam(current.participants, current.teamSize, mover, team)) {
      throw new MatchError(
        "MATCH_TEAM_UNAVAILABLE",
        "Esse lado está cheio ou colocaria os dois goleiros juntos.",
        409,
      );
    }
    const queue = await matchService.pickTeam({ forumThreadId, discordUserId, team });
    const evaluation = evaluateNormalTeams(queue.participants, queue.teamSize);
    if (evaluation.locked) {
      clearTimers(queue.id);
      await editPanel(queue.id, buildTeamPickPanel(queue));
      await proceedToRoom(queue.id);
    } else {
      await editPanel(queue.id, buildTeamPickPanel(queue));
    }
    return queue;
  }

  /**
   * Abre uma nova fila a partir do SITE (RF-PAR-001 via web): cria o tópico `/partida` no fórum do
   * idioma escolhido, registra a fila e arma o temporizador de preenchimento — o mesmo que o botão de
   * setup do Discord faz, mas sem o passo do painel de setup (o tamanho/modo já vêm do site).
   * @param {{ teamSize: 4 | 5 | 6 | 7, mode: "MIX" | "NORMAL", language: string, creatorDiscordUserId: string }} input
   */
  async function createQueueViaWeb({ teamSize, mode, language, creatorDiscordUserId }) {
    const forumId = config.matchForums?.[language] ?? config.matchForums?.EN ?? [...matchForumIds][0];
    if (!forumId) throw new MatchError("MATCH_FORUM_MISSING", "Nenhum fórum de partida configurado.", 503);
    const forum = await client.channels.fetch(forumId).catch(() => null);
    if (!forum || forum.type !== ChannelType.GuildForum) {
      throw new MatchError("MATCH_FORUM_MISSING", "O fórum de partida está indisponível.", 503);
    }
    const thread = await forum.threads.create({
      name: "/partida",
      message: { content: "🎮", allowedMentions: { parse: [] } },
      reason: "SOPO: fila de partida aberta pelo site (RF-PAR-001)",
    });
    let queue;
    try {
      queue = await matchService.createQueue({
        guildId: guild.id,
        forumThreadId: thread.id,
        teamSize,
        mode,
        creatorDiscordUserId,
      });
    } catch (error) {
      // Sem tópico órfão: se a fila não pôde ser criada (sem perfil, já está em outra fila, etc.),
      // apaga o tópico recém-criado e propaga o erro para o site mostrar a mensagem certa.
      await thread.delete().catch(() => undefined);
      throw error;
    }
    const starter = await thread.fetchStarterMessage().catch(() => null);
    if (starter) {
      // content: "" limpa o "🎮" inicial (semente obrigatória do tópico de fórum); o painel é só embed.
      await starter.edit({ ...buildQueuePanel(queue), content: "" }).catch(() => undefined);
      queueContext.set(queue.id, { threadId: thread.id, messageId: starter.id });
    } else {
      const sent = await thread.send(buildQueuePanel(queue)).catch(() => null);
      if (sent) queueContext.set(queue.id, { threadId: thread.id, messageId: sent.id });
    }
    armTimer(queue.id, QUEUE_FILL_MS, () => onFillDeadline(queue.id));
    return { queueId: queue.id, forumThreadId: thread.id, queueNumber: queue.queueNumber };
  }

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handleJoin(interaction) {
    await joinQueueCore(interaction.channelId, interaction.user.id);
  }

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handleLeave(interaction) {
    await leaveQueueCore(interaction.channelId, interaction.user.id);
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {boolean} isGoalkeeper */
  async function handleGoalkeeper(interaction, isGoalkeeper) {
    await setGoalkeeperCore(interaction.channelId, interaction.user.id, isGoalkeeper);
  }

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handleCheckIn(interaction) {
    const queue = await matchService.confirmCheckIn({
      forumThreadId: interaction.channelId,
      discordUserId: interaction.user.id,
    });
    if (queue.participants.every((p) => p.checkedInAt)) {
      await beginFormation(queue.id);
    } else {
      await interaction.message.edit(buildCheckInPanel(queue)).catch(() => undefined);
    }
  }

  /** @param {string} queueId */
  async function onCheckInWarn(queueId) {
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "CHECK_IN") return;
    await editPanel(queueId, buildCheckInPanel(queue, { warned: true }));
  }

  function buildReopenNotice() {
    return trilingualBlock(
      "⏳ Some players didn't confirm check-in. They were removed (−10 MMR, 10-min block) and the queue is open again — join to fill the empty spots.",
      "⏳ Alguns não confirmaram o check-in. Foram removidos (−10 MMR, 10 min bloqueados) e a fila reabriu — entrem para completar as vagas.",
      "⏳ Algunos no confirmaron el check-in. Fueron eliminados (−10 MMR, 10 min bloqueados) y la cola se reabrió — únanse para llenar los lugares.",
    );
  }

  /** @param {string} queueId */
  async function onCheckInDeadline(queueId) {
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "CHECK_IN") return;
    if (queue.participants.every((p) => p.checkedInAt)) return;
    // Item 3 (2.2.1): se ALGUÉM confirmou, a fila volta ao estado inicial (FILLING) mantendo quem
    // confirmou e removendo/penalizando os ausentes — abre para novos jogadores completarem. Se
    // NINGUÉM confirmou, não há quem manter e a fila é cancelada.
    if (queue.participants.some((p) => p.checkedInAt)) {
      const reopened = await matchService.reopenQueueDroppingNoShows({
        queueId,
        penalty: { stage: "CHECK_IN", amount: 10 },
      });
      clearTimers(queueId);
      await editPanel(queueId, { ...buildQueuePanel(reopened), content: buildReopenNotice() });
      armTimer(queueId, QUEUE_FILL_MS, () => onFillDeadline(queueId));
      return;
    }
    const cancelled = await matchService.cancelQueueById({
      queueId,
      reason: "CHECK_IN_TIMEOUT",
      penalty: { stage: "CHECK_IN", amount: 10 },
    });
    await cleanupTerminal(cancelled, buildCancelMessage("CHECK_IN_TIMEOUT"), 15_000);
  }

  /** @param {string} queueId */
  async function beginFormation(queueId) {
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "CHECK_IN") return;
    clearTimers(queueId);
    if (queue.mode === "MIX") {
      const formed = formMixTeams(
        queue.participants.map((p) => ({
          id: p.profileId,
          profileId: p.profileId,
          isGoalkeeper: p.isGoalkeeper,
        })),
      );
      const assignments = formed.map((p) => ({ profileId: p.profileId, team: p.team }));
      await matchService.beginTeamFormation({ queueId, assignments });
      await proceedToRoom(queueId);
      return;
    }
    // NORMAL: os jogadores escolhem o lado; um prazo de segurança evita fila travada.
    const formationQueue = await matchService.beginTeamFormation({ queueId });
    await editPanel(queueId, buildTeamPickPanel(formationQueue));
    armTimer(queueId, QUEUE_FILL_MS, () => onFormationDeadline(queueId));
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {"TEAM_A" | "TEAM_B" | null} team */
  async function handlePickTeam(interaction, team) {
    const current = await matchService.findQueueByThreadId(interaction.channelId);
    if (!current || current.state !== "TEAM_FORMATION") {
      throw new MatchError("MATCH_NOT_PICKING", "A escolha de time não está aberta.", 409);
    }
    const mover = current.participants.find((p) => p.discordUserId === interaction.user.id);
    if (!mover) throw new MatchError("MATCH_NOT_PARTICIPANT", "Você não está nesta partida.", 409);
    if (team !== null && !canPickNormalTeam(current.participants, current.teamSize, mover, team)) {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        content: trilingualBlock(
          "That side is full or would put both goalkeepers together.",
          "Esse lado está cheio ou colocaria os dois goleiros juntos.",
          "Ese lado está lleno o pondría a los dos porteros juntos.",
        ),
      });
      return;
    }
    const queue = await matchService.pickTeam({
      forumThreadId: interaction.channelId,
      discordUserId: interaction.user.id,
      team,
    });
    const evaluation = evaluateNormalTeams(queue.participants, queue.teamSize);
    if (evaluation.locked) {
      clearTimers(queue.id);
      await interaction.message.edit(buildTeamPickPanel(queue)).catch(() => undefined);
      await proceedToRoom(queue.id);
    } else {
      await interaction.message.edit(buildTeamPickPanel(queue)).catch(() => undefined);
    }
  }

  /** @param {string} queueId */
  async function onFormationDeadline(queueId) {
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "TEAM_FORMATION") return;
    const cancelled = await matchService.cancelQueueById({
      queueId,
      reason: "FORMATION_TIMEOUT",
      penalty: null,
    });
    await cleanupTerminal(cancelled, buildCancelMessage("FORMATION_TIMEOUT"), 15_000);
  }

  /** @param {string} queueId */
  async function proceedToRoom(queueId) {
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "TEAM_FORMATION") return;
    const { teamAChannelId, teamBChannelId } = await createTeamChannels(queue);
    const roomQueue = await matchService.setRoomReady({
      queueId,
      roomName: formatRoomName(queue.mode, queue.queueNumber),
      password: generateRoomPassword(),
      teamAChannelId,
      teamBChannelId,
    });
    await editPanel(queueId, buildRoomPanel(roomQueue));
    armTimer(queueId, READY_MS, () => onReadyDeadline(queueId));
  }

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handleReady(interaction) {
    const queue = await matchService.confirmReady({
      forumThreadId: interaction.channelId,
      discordUserId: interaction.user.id,
    });
    if (queue.participants.every((p) => p.readyAt)) {
      await startMatchFlow(queue.id);
    } else {
      await interaction.message.edit(buildRoomPanel(queue)).catch(() => undefined);
    }
  }

  /** @param {string} queueId */
  async function onReadyDeadline(queueId) {
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "READY_CHECK") return;
    if (queue.participants.every((p) => p.readyAt)) return;
    const cancelled = await matchService.cancelQueueById({
      queueId,
      reason: "READY_TIMEOUT",
      penalty: { stage: "READY", amount: 10 },
    });
    await cleanupTerminal(cancelled, buildCancelMessage("READY_TIMEOUT"), 15_000);
  }

  /** @param {string} queueId */
  async function startMatchFlow(queueId) {
    const started = await matchService.startMatch({ queueId });
    if (started.state !== "IN_PROGRESS") return;
    clearTimers(queueId);
    // A votação abre JÁ no início da partida (2.0.0): todos votam no vencedor assim que o jogo
    // acabar. O prazo de MATCH_DURATION_MS é a janela até anular por falta de maioria.
    const queue = await matchService.openVoting({ queueId });
    if (queue.state !== "VOTING") return;
    await editPanel(queueId, buildVotePanel(queue));
    armTimer(queueId, (queue.durationMinutes ?? 30) * 60_000, () => onVotingDeadline(queueId));
  }

  /** Voto de um participante no vencedor. Ao alcançar a maioria de todos os participantes, aplica o
   * resultado (MMR). @param {import("discord.js").ButtonInteraction} interaction
   * @param {"TEAM_A" | "TEAM_B"} votedTeam */
  async function handleVote(interaction, votedTeam) {
    const queue = await matchService.castVote({
      forumThreadId: interaction.channelId,
      discordUserId: interaction.user.id,
      votedTeam,
    });
    if (!queue || queue.state !== "VOTING") return;
    const tally = tallyMatchVotes(queue.votes ?? [], queue.participants.length);
    if (tally.decided && tally.winner) {
      clearTimers(queue.id);
      await finalizeResult(queue.id, tally.winner);
    } else {
      await interaction.message.edit(buildVotePanel(queue)).catch(() => undefined);
    }
  }

  /** @param {string} queueId @param {"TEAM_A" | "TEAM_B"} winningTeam */
  async function finalizeResult(queueId, winningTeam) {
    // Item 6 (2.2.1): o MMR escala com o tamanho da partida. teamSize sai dos participantes; se por
    // algum motivo não for um tamanho válido, cai no MMR fixo (20–25) — nunca quebra a finalização.
    const current = await matchService.findQueueById(queueId);
    const teamSize = current ? current.participants.length / 2 : 5;
    const roll = [4, 5, 6, 7, 11].includes(teamSize) ? rollMatchMmrForSize(teamSize) : rollMatchMmr();
    const queue = await matchService.applyResult({ queueId, winningTeam, roll });
    await cleanupTerminal(queue, buildResultMessage(queue), 60_000);
  }

  /** Fim da janela de votação. Se houver maioria, aplica; senão anula e todos perdem 30 de MMR
   * (RF-PAR-009). @param {string} queueId */
  async function onVotingDeadline(queueId) {
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "VOTING") return;
    const tally = tallyMatchVotes(queue.votes ?? [], queue.participants.length);
    if (tally.decided && tally.winner) {
      await finalizeResult(queueId, tally.winner);
      return;
    }
    const cancelled = await matchService.applyNoMajority({ queueId });
    if (cancelled.state === "CANCELLED") {
      await cleanupTerminal(cancelled, buildCancelMessage("NO_MAJORITY"), 60_000);
    }
  }

  /** Cancelamento pelo dono, permitido só nos primeiros MATCH_CANCEL_WINDOW_MS após o início
   * (2.0.0). @param {import("discord.js").ButtonInteraction} interaction */
  async function handleCancelMatch(interaction) {
    const queueId = queueIdForThread(interaction.channelId);
    if (!queueId) return;
    const queue = await matchService.findQueueById(queueId);
    if (!queue || queue.state !== "VOTING") {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        content: trilingualBlock(
          "The match can no longer be cancelled.",
          "A partida não pode mais ser cancelada.",
          "El partido ya no puede cancelarse.",
        ),
      });
      return;
    }
    if (interaction.user.id !== queue.creatorDiscordUserId) {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        content: trilingualBlock(
          "Only the match host can cancel it.",
          "Só o dono da partida pode cancelá-la.",
          "Solo el anfitrión del partido puede cancelarlo.",
        ),
      });
      return;
    }
    const startedAt = queue.startedAt ? new Date(queue.startedAt).getTime() : null;
    if (!startedAt || Date.now() - startedAt > MATCH_CANCEL_WINDOW_MS) {
      const minutes = Math.round(MATCH_CANCEL_WINDOW_MS / 60_000);
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        content: trilingualBlock(
          `Cancelling is only allowed in the first ${minutes} minutes.`,
          `O cancelamento só é permitido nos primeiros ${minutes} minutos.`,
          `Cancelar solo se permite en los primeros ${minutes} minutos.`,
        ),
      });
      return;
    }
    clearTimers(queueId);
    const cancelled = await matchService.cancelQueueById({
      queueId,
      reason: "CREATOR_CANCELLED",
      penalty: null,
    });
    if (cancelled.state === "CANCELLED") {
      await cleanupTerminal(cancelled, buildCancelMessage("CREATOR_CANCELLED"), 30_000);
    }
  }

  /** @param {import("discord.js").Interaction} interaction */
  async function handleInteraction(interaction) {
    const isMatchCommand =
      interaction.isChatInputCommand() && interaction.commandName === MATCH_COMMAND_NAME;
    if (!interaction.isButton() && !isMatchCommand) return;
    if (!interaction.inGuild() || interaction.guildId !== guild.id) return;
    if (interaction.isButton() && !interaction.customId.startsWith(MATCH_PREFIX)) return;

    /** @type {null | (() => void)} */
    let release = null;
    try {
      // Comando responde de forma privada (deferReply ephemeral); botões atualizam o painel
      // (deferUpdate).
      if (isMatchCommand) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      } else {
        await interaction.deferUpdate();
      }
      release = interactionGate.enter(`${interaction.user.id}:${interaction.channelId}`);
      if (!release) {
        const busy = trilingualBlock(
          "Your previous action is still processing. Please wait.",
          "Sua ação anterior ainda está sendo processada. Aguarde.",
          "Tu acción anterior todavía se está procesando. Espera.",
        );
        if (isMatchCommand) {
          await interaction.editReply({ content: busy });
        } else {
          await interaction.followUp({ flags: MessageFlags.Ephemeral, content: busy });
        }
        return;
      }

      if (isMatchCommand) {
        await handlePartidaCommand(interaction);
        return;
      }

      const customId = interaction.customId;
      if (customId.startsWith(SETUP_PREFIX)) {
        const [rawSize, mode] = customId.slice(SETUP_PREFIX.length).split(":");
        await handleSetup(
          interaction,
          /** @type {4 | 5 | 6 | 7} */ (Number(rawSize)),
          /** @type {"MIX" | "NORMAL"} */ (mode),
        );
      } else if (customId === JOIN_ID) {
        await handleJoin(interaction);
      } else if (customId === LEAVE_ID) {
        await handleLeave(interaction);
      } else if (customId === GK_ON_ID) {
        await handleGoalkeeper(interaction, true);
      } else if (customId === GK_OFF_ID) {
        await handleGoalkeeper(interaction, false);
      } else if (customId === CHECK_IN_ID) {
        await handleCheckIn(interaction);
      } else if (customId.startsWith(PICK_PREFIX)) {
        await handlePickTeam(
          interaction,
          /** @type {"TEAM_A" | "TEAM_B"} */ (customId.slice(PICK_PREFIX.length)),
        );
      } else if (customId === LEAVE_TEAM_ID) {
        await handlePickTeam(interaction, null);
      } else if (customId === READY_ID) {
        await handleReady(interaction);
      } else if (customId.startsWith(VOTE_PREFIX)) {
        await handleVote(
          interaction,
          /** @type {"TEAM_A" | "TEAM_B"} */ (customId.slice(VOTE_PREFIX.length)),
        );
      } else if (customId === CANCEL_MATCH_ID) {
        await handleCancelMatch(interaction);
      }
    } catch (error) {
      if (!(error instanceof MatchError)) {
        logger.error(
          { discordError: discordErrorDetails(error), interactionId: interaction.id },
          "Erro ao responder uma interação de partida.",
        );
      }
      await interaction
        .followUp({ flags: MessageFlags.Ephemeral, content: matchErrorMessage(error) })
        .catch(async () => {
          await respondToInteractionSafely({
            interaction,
            payload: { content: matchErrorMessage(error) },
            logger,
            context: "partidas",
          });
        });
    } finally {
      release?.();
    }
  }

  const onThreadCreate = protectDiscordEvent(handleThreadCreate, {
    logger,
    eventName: "partidas:threadCreate",
  });
  const onInteractionCreate = protectDiscordEvent(handleInteraction, {
    logger,
    eventName: "partidas:interactionCreate",
  });

  /** RF-PAR-012: ao ligar, cancela toda partida não terminal deixada por um reinício e remove os
   * recursos do Discord (canais temporários e post). */
  async function cleanupOrphanQueuesOnStart() {
    const cancelled = await matchService.cancelAllActiveQueues();
    for (const queue of cancelled) {
      await deleteTeamChannels(queue);
      const thread = await client.channels.fetch(queue.forumThreadId).catch(() => null);
      if (thread && "send" in thread) {
        await thread.send(buildCancelMessage("BOT_RESTART")).catch(() => undefined);
      }
      scheduleThreadDeletion(queue.forumThreadId, 30_000);
    }
  }

  // Ponte para o app web (RF-PAR via site): o site chama estas funções para CRIAR/ENTRAR/SAIR numa
  // fila. Ao contrário da ponte de campeonato (que só dispara efeitos e engole erros), estas EXECUTAM
  // a ação (a fila vive num tópico com temporizadores em memória, aqui no controlador) e PROPAGAM os
  // erros (MatchError) para o site responder o status certo.
  bridge.createQueue = (input) => createQueueViaWeb(input);
  bridge.join = ({ forumThreadId, discordUserId }) => joinQueueCore(forumThreadId, discordUserId);
  bridge.leave = ({ forumThreadId, discordUserId }) => leaveQueueCore(forumThreadId, discordUserId);
  bridge.setGoalkeeper = ({ forumThreadId, discordUserId, isGoalkeeper }) =>
    setGoalkeeperCore(forumThreadId, discordUserId, Boolean(isGoalkeeper));
  bridge.pickTeam = ({ forumThreadId, discordUserId, team }) =>
    pickTeamCore(forumThreadId, discordUserId, team ?? null);

  return Object.freeze({
    async start() {
      await assertSetup();
      await registerMatchCommand(guild);
      await cleanupOrphanQueuesOnStart();
      client.on(Events.ThreadCreate, onThreadCreate);
      client.on(Events.InteractionCreate, onInteractionCreate);
      return () => {
        for (const set of queueTimers.values()) {
          for (const timer of set) clearTimeout(timer);
        }
        queueTimers.clear();
        for (const timer of looseTimers) clearTimeout(timer);
        looseTimers.clear();
        queueContext.clear();
        interactionGate.clear();
        client.off(Events.ThreadCreate, onThreadCreate);
        client.off(Events.InteractionCreate, onInteractionCreate);
      };
    },
  });
}
