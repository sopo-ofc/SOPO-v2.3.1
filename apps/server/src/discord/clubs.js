import { ClubError, CLUB_COUNTRY_OPTIONS, formatClubCountry } from "@sopo/core";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  Events,
  escapeMarkdown,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from "discord.js";
import { discordErrorDetails } from "./error-details.js";
import {
  createInteractionGate,
  protectDiscordEvent,
  respondToInteractionSafely,
} from "./interaction-safety.js";
import { resolveClubOriginLanguage } from "./locale.js";
import { trilingualEmbeds } from "./trilingual-embeds.js";

const CLUB_PREFIX = "sopo:club:";
const START_PREFIX = `${CLUB_PREFIX}start:`;
const DETAILS_PREFIX = `${CLUB_PREFIX}details:`;
const COUNTRY_PREFIX = `${CLUB_PREFIX}country:`;
const MEMBERS_PREFIX = `${CLUB_PREFIX}members:`;
const DIRECTORS_PREFIX = `${CLUB_PREFIX}directors:`;
const CANCEL_CREATION_PREFIX = `${CLUB_PREFIX}cancel-creation:`;
const ACCEPT_PREFIX = `${CLUB_PREFIX}accept:`;
const DECLINE_PREFIX = `${CLUB_PREFIX}decline:`;
const APPROVE_PREFIX = `${CLUB_PREFIX}approve:`;
const REJECT_PREFIX = `${CLUB_PREFIX}reject:`;
const REJECT_MODAL_PREFIX = `${CLUB_PREFIX}reject-modal:`;
const ACKNOWLEDGE_PREFIX = `${CLUB_PREFIX}acknowledge:`;
const DISSOLVE_CONFIRM_PREFIX = `${CLUB_PREFIX}dissolve-confirm:`;
const DISSOLVE_CANCEL_PREFIX = `${CLUB_PREFIX}dissolve-cancel:`;
const LEAVE_CONFIRM_PREFIX = `${CLUB_PREFIX}leave-confirm:`;
const LEAVE_CANCEL_PREFIX = `${CLUB_PREFIX}leave-cancel:`;
const BOARD_VOTE_PREFIX = `${CLUB_PREFIX}board-vote:`;
const LEADERSHIP_ACCEPT_PREFIX = `${CLUB_PREFIX}leadership-accept:`;
const LEADERSHIP_DECLINE_PREFIX = `${CLUB_PREFIX}leadership-decline:`;
const CLUB_COMMAND_NAME = "clube";
// Comando de barra dedicado à criação de clube. O jogador usa `/criar-clube` num canal de texto e
// toda a operação acontece num tópico privado que o bot abre ali mesmo (o antigo fórum "CLUB
// CREATION" foi removido do projeto na 2.0.0).
const CREATE_CLUB_COMMAND_NAME = "criar-clube";

/** @typedef {ReturnType<typeof import("@sopo/core").createClubService>} ClubService */
/** @typedef {ReturnType<typeof import("@sopo/config").loadConfig>["discord"]["clubs"]} ClubConfig */

/** @param {string} customId @param {string} prefix */
function customRequestId(customId, prefix) {
  const id = customId.slice(prefix.length);
  if (!id || id.length > 64) {
    throw new ClubError("INVALID_CLUB_REQUEST", "Identificador da solicitação inválido.");
  }
  return id;
}

/**
 * Todas as respostas — pessoais (reply/editReply/DM) ou compartilhadas (canal/thread) — são
 * sempre trilíngues, na ordem inglês → português → espanhol, cada idioma com a bandeira do país
 * correspondente (🇺🇸 EUA, 🇧🇷 Brasil, 🇪🇸 Espanha) no início de cada trecho. Não existe mais
 * resposta resolvida para um único idioma — por isso a antiga `localized(locale, pt, es, en)` foi
 * removida e cada ponto de chamada usa diretamente `trilingualBlock`/`trilingualTitle`/
 * `trilingualCompact` conforme o tipo de conteúdo (bloco de texto, título/rótulo curto ou campo
 * de modal com limite de 45 caracteres).
 *
 * Rótulo/título curto (botão, campo de seleção, título de embed, rodapé). A partir da 1.15.20 fica
 * só em INGLÊS: esses lugares são de uma linha só (o Discord não quebra linha em título/rótulo/
 * botão), então empilhar os 3 idiomas era impossível e enfileirá-los com " • " poluía a interface.
 * O texto instrutivo de verdade continua trilíngue e empilhado via `trilingualBlock`. Mantém a
 * assinatura de 3 argumentos para não mexer em todas as chamadas.
 */
function trilingualTitle(english, _portuguese, _spanish) {
  return english;
}

/**
 * Junta um bloco de texto (descrição, corpo de mensagem) nas 3 línguas, na ordem inglês →
 * português → espanhol, cada um envolto pela bandeira do país correspondente no início e no fim
 * (🇺🇸 EUA, 🇧🇷 Brasil, 🇪🇸 Espanha).
 */
function trilingualBlock(english, portuguese, spanish) {
  return `🇺🇸 ${english}\n\n🇧🇷 ${portuguese}\n\n🇪🇸 ${spanish}`;
}

/**
 * Rótulo curto para título/campo de modal (limite de 45 caracteres da API do Discord). A partir da
 * 1.15.20 fica só em INGLÊS, mesmo motivo de `trilingualTitle` (é chrome de uma linha só).
 */
function trilingualCompact(english, _portuguese, _spanish) {
  return english;
}

/**
 * Traduz um erro de clube para exibição. Painéis e ações de ADMIN (`isAdminAction: true`) sempre
 * recebem só o inglês, mesmo quando o erro tem uma mensagem em português "embutida" — o mesmo
 * padrão usado no resto do módulo para telas administrativas. Para todo o resto (jogadores comuns)
 * a mensagem volta a ser trilíngue, com bandeira no início e no fim de cada idioma.
 * @param {unknown} error @param {{ isAdminAction?: boolean }} [options]
 */
function clubErrorMessage(error, options = {}) {
  const isAdminAction = options.isAdminAction ?? false;
  if (!(error instanceof ClubError)) {
    const english = "Unable to complete the operation. Please try again.";
    if (isAdminAction) return english;
    return trilingualBlock(
      english,
      "Não foi possível concluir a operação. Tente novamente.",
      "No fue posible completar la operación. Inténtalo de nuevo.",
    );
  }
  if (error.code === "CLUB_WRONG_CHANNEL") {
    // Só usado pelo comando `/clube` (nunca por um botão de ADMIN, então `isAdminAction` nunca é
    // verdadeiro aqui). A mensagem já vem pronta em `error.message` no formato final trilíngue,
    // com a menção do canal certo — a menção `<#id>` é igual nas três línguas, então não há por
    // que passar pelos mapas de tradução por código abaixo (feitos para texto estático).
    return error.message;
  }
  const spanishByCode = /** @type {Record<string, string>} */ ({
    INVALID_CLUB_REQUEST: "Identificador de la solicitud inválido.",
    CLUB_CREATION_NOT_FOUND: "Solicitud de creación de club no encontrada.",
    CLUB_CREATION_INCOMPLETE: "La solicitud aún no tiene todos los datos y aceptaciones.",
    CLUB_CREATION_CONFLICT: "El nombre o uno de los jugadores dejó de estar disponible.",
    PLAYER_PROFILE_REQUIRED: "Crea tu perfil de jugador antes de crear un club.",
    PLAYER_ALREADY_IN_CLUB: "Ya perteneces a un club.",
    CLUB_CREATION_ALREADY_OPEN: "Ya tienes una creación de club en curso.",
    CLUB_NAME_UNAVAILABLE: "Ese nombre ya está siendo usado o reservado.",
    CLUB_MEMBER_INELIGIBLE: "Uno de los jugadores seleccionados no está disponible.",
    CLUB_CREATION_EXPIRED: "El plazo de esta creación ha terminado.",
    CLUB_CREATION_FORBIDDEN: "Solo el autor puede continuar esta creación.",
    CLUB_INVITATION_FORBIDDEN: "Esta invitación pertenece a otro jugador.",
    INVALID_CLUB_CREATION_STATE: "Esta etapa ya terminó o todavía no está disponible.",
    CLUB_NOT_FOUND: "Club no encontrado.",
    CLUB_DISSOLUTION_FORBIDDEN: "Solo el fundador puede disolver el club.",
    INVALID_CLUB_STATE: "El club no está activo o ya está en otro proceso.",
    CLUB_MEMBERSHIP_NOT_FOUND: "No perteneces a este club.",
    CLUB_LEAVE_FOUNDER_FORBIDDEN:
      "El fundador no puede salir directamente. Primero completa la sucesión o disuelve el club.",
    CLUB_LEAVE_DIRECTOR_FORBIDDEN:
      "Un director debe ser sustituido antes de poder salir del club.",
    CLUB_BOARD_ACTION_FORBIDDEN: "Solo un director puede realizar esta acción.",
    CLUB_BOARD_TARGET_INVALID:
      "Solo se puede proponer la remoción de un miembro común (no fundador ni director).",
    CLUB_BOARD_VOTE_ALREADY_OPEN: "Ya hay una votación de remoción en curso para este jugador.",
    CLUB_BOARD_VOTE_NOT_FOUND: "Votación de remoción no encontrada.",
    CLUB_BOARD_VOTE_CLOSED: "Esta votación ya fue concluida o expiró.",
    CLUB_BOARD_VOTE_ALREADY_CAST: "Ya registraste tu voto en esta votación.",
    CLUB_LEADERSHIP_CASE_ALREADY_OPEN: "Ya hay un proceso de liderazgo en curso para este club.",
    CLUB_LEADERSHIP_CASE_NOT_FOUND: "No hay un proceso de liderazgo pendiente para esta acción.",
    CLUB_LEADERSHIP_CASE_CLOSED: "Este proceso de liderazgo ya fue concluido o expiró.",
    CLUB_LEADERSHIP_IRREGULAR:
      "El liderazgo del club está irregular. Resuelve la sucesión o sustitución pendiente antes de proponer remociones.",
    CLUB_TRANSFER_FORBIDDEN: "Solo el fundador puede transferir la fundación del club.",
    CLUB_TRANSFER_TARGET_INVALID: "El nominado debe ser un integrante activo de este mismo club.",
  });
  const englishByCode = /** @type {Record<string, string>} */ ({
    INVALID_CLUB_REQUEST: "Invalid request identifier.",
    CLUB_CREATION_NOT_FOUND: "Club creation request not found.",
    CLUB_CREATION_INCOMPLETE: "The request doesn't have all the data and acceptances yet.",
    CLUB_CREATION_CONFLICT: "The name or one of the players is no longer available.",
    PLAYER_PROFILE_REQUIRED: "Create your player profile before creating a club.",
    PLAYER_ALREADY_IN_CLUB: "You already belong to a club.",
    CLUB_CREATION_ALREADY_OPEN: "You already have a club creation in progress.",
    CLUB_NAME_UNAVAILABLE: "That name is already in use or reserved.",
    CLUB_MEMBER_INELIGIBLE: "One of the selected players is not available.",
    CLUB_CREATION_EXPIRED: "The deadline for this creation has ended.",
    CLUB_CREATION_FORBIDDEN: "Only the author can continue this creation.",
    CLUB_INVITATION_FORBIDDEN: "This invitation belongs to another player.",
    INVALID_CLUB_CREATION_STATE: "This step has already ended or isn't available yet.",
    CLUB_NOT_FOUND: "Club not found.",
    CLUB_DISSOLUTION_FORBIDDEN: "Only the founder can dissolve the club.",
    INVALID_CLUB_STATE: "The club isn't active or is already in another process.",
    CLUB_MEMBERSHIP_NOT_FOUND: "You don't belong to this club.",
    CLUB_LEAVE_FOUNDER_FORBIDDEN:
      "The founder can't leave directly. First complete the succession or dissolve the club.",
    CLUB_LEAVE_DIRECTOR_FORBIDDEN: "A director must be replaced before they can leave the club.",
    CLUB_BOARD_ACTION_FORBIDDEN: "Only a director can perform this action.",
    CLUB_BOARD_TARGET_INVALID:
      "Only the removal of a regular member (not the founder or a director) can be proposed.",
    CLUB_BOARD_VOTE_ALREADY_OPEN: "There's already a removal vote in progress for this player.",
    CLUB_BOARD_VOTE_NOT_FOUND: "Removal vote not found.",
    CLUB_BOARD_VOTE_CLOSED: "This vote has already ended or expired.",
    CLUB_BOARD_VOTE_ALREADY_CAST: "You've already cast your vote in this poll.",
    CLUB_LEADERSHIP_CASE_ALREADY_OPEN: "There's already a leadership process in progress for this club.",
    CLUB_LEADERSHIP_CASE_NOT_FOUND: "There's no pending leadership process for this action.",
    CLUB_LEADERSHIP_CASE_CLOSED: "This leadership process has already ended or expired.",
    CLUB_LEADERSHIP_IRREGULAR:
      "The club's leadership is irregular. Resolve the pending succession or substitution before proposing removals.",
    CLUB_TRANSFER_FORBIDDEN: "Only the founder can transfer the club's foundation.",
    CLUB_TRANSFER_TARGET_INVALID: "The nominee must be an active member of this same club.",
  });
  const english = englishByCode[error.code] ?? error.message;
  if (isAdminAction) return english;
  const spanish = spanishByCode[error.code] ?? error.message;
  return trilingualBlock(english, error.message, spanish);
}

/**
 * Usa somente os cargos enviados na própria interação; não faz chamada de rede.
 * @param {import("discord.js").Interaction} interaction
 * @param {string | undefined} roleId
 */
function interactionHasRole(interaction, roleId) {
  if (!roleId || !interaction.member) return false;
  const roles = interaction.member.roles;
  if (Array.isArray(roles)) return roles.includes(roleId);
  return roles.cache.has(roleId);
}

/** @param {any} request */
export function buildClubCreationWelcomePayload(request) {
  const embeds = trilingualEmbeds({
    color: 0x20c997,
    author: "SOPO • Sistema De Organização De Partidas Online",
    title: ["🏟️ Create club", "🏟️ Criar clube", "🏟️ Crear club"],
    description: [
      "Set up your club's initial structure safely. You'll be the **founder** and will also join the **Board**.",
      "Monte a estrutura inicial do seu clube com segurança. Você será o **fundador** e também fará parte da **Diretoria**.",
      "Crea la estructura inicial de tu club de forma segura. Serás el **fundador** y también formarás parte de la **Directiva**.",
    ],
    fields: [
      {
        name: ["1️⃣ Identity", "1️⃣ Identidade", "1️⃣ Identidad"],
        value: [
          "Name of 3–24 characters and a preset color or HEX.",
          "Nome de 3–24 caracteres e cor predefinida ou HEX.",
          "Nombre de 3–24 caracteres y color predefinido o HEX.",
        ],
      },
      {
        name: ["2️⃣ Lineup", "2️⃣ Formação", "2️⃣ Plantilla"],
        value: [
          "Invite **4 players** and choose **2 directors** among them.",
          "Convide **4 jogadores** e escolha **2 diretores** entre eles.",
          "Invita a **4 jugadores** y elige a **2 directores** entre ellos.",
        ],
      },
      {
        name: ["3️⃣ Acceptances", "3️⃣ Aceites", "3️⃣ Aceptaciones"],
        value: [
          "Everyone must accept before the administrative review. There is no time limit: the topic stays open until everyone accepts, someone declines, or the founder cancels.",
          "Todos precisam aceitar antes da análise administrativa. Não há prazo: o tópico fica aberto até todos aceitarem, alguém recusar ou o criador cancelar.",
          "Todos deben aceptar antes de la revisión administrativa. No hay plazo: el tema permanece abierto hasta que todos acepten, alguien rechace o el fundador cancele.",
        ],
      },
    ],
    footer: [
      "The draft expires in 5 minutes",
      "O rascunho expira em 5 minutos",
      "El borrador vence en 5 minutos",
    ],
    timestamp: request.createdAt ?? new Date(),
  });

  return {
    embeds,
    components: [
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${START_PREFIX}${request.id}`)
            .setEmoji("🚀")
            .setLabel(trilingualTitle("Start", "Começar", "Comenzar"))
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`${CANCEL_CREATION_PREFIX}${request.id}`)
            .setEmoji("🗑️")
            .setLabel(trilingualTitle("Cancel", "Cancelar", "Cancelar"))
            .setStyle(ButtonStyle.Danger),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/**
 * Seleção do país do clube (2.0.0): passo entre a identidade (nome/cor) e a formação. Lista curada de
 * países (o Discord limita o menu a 25 opções) vinda de CLUB_COUNTRY_OPTIONS, então bandeira + nome.
 * @param {any} request
 */
function buildCountrySelectionPayload(request) {
  const color = request.colorHex ? Number.parseInt(request.colorHex.slice(1), 16) : 0x20c997;
  const embeds = trilingualEmbeds({
    color,
    title: ["🌎 Club country", "🌎 País do clube", "🌎 País del club"],
    description: [
      "Choose the country your club represents. It appears on the club's profile and on the website.",
      "Escolha o país que o seu clube representa. Ele aparece no perfil do clube e no site.",
      "Elige el país que representa tu club. Aparece en el perfil del club y en el sitio.",
    ],
  });
  const options = CLUB_COUNTRY_OPTIONS.map((country) => ({
    label: country.name.slice(0, 100),
    value: country.code,
    emoji: country.flag,
  }));
  const selector = new StringSelectMenuBuilder()
    .setCustomId(`${COUNTRY_PREFIX}${request.id}`)
    .setPlaceholder(trilingualTitle("Choose a country", "Escolha um país", "Elige un país"))
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(options);
  return {
    embeds,
    components: [
      new ActionRowBuilder().addComponents(selector).toJSON(),
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${CANCEL_CREATION_PREFIX}${request.id}`)
            .setEmoji("🗑️")
            .setLabel(trilingualTitle("Cancel creation", "Cancelar criação", "Cancelar creación"))
            .setStyle(ButtonStyle.Danger),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/** @param {any} request */
export function buildMemberSelectionPayload(request) {
  const embeds = trilingualEmbeds({
    color: Number.parseInt(request.colorHex.slice(1), 16),
    title: [
      `👥 ${request.name} lineup`,
      `👥 Formação do ${request.name}`,
      `👥 Plantilla de ${request.name}`,
    ],
    description: [
      "Select exactly **four players other than yourself**. The founder automatically joins as the fifth member. Everyone needs an active profile and must not belong to another club.",
      "Selecione exatamente **quatro jogadores diferentes de você**. O fundador já entra automaticamente como o quinto membro. Todos precisam ter um perfil ativo e não pertencer a outro clube.",
      "Selecciona exactamente **cuatro jugadores diferentes de ti**. El fundador ya entra automáticamente como quinto miembro. Todos necesitan un perfil activo y no pueden pertenecer a otro club.",
    ],
  });
  const selector = new UserSelectMenuBuilder()
    .setCustomId(`${MEMBERS_PREFIX}${request.id}`)
    .setPlaceholder(trilingualTitle("Choose 4 players", "Escolha 4 jogadores", "Elige 4 jugadores"))
    .setMinValues(4)
    .setMaxValues(4);
  return {
    embeds,
    components: [
      new ActionRowBuilder().addComponents(selector).toJSON(),
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${CANCEL_CREATION_PREFIX}${request.id}`)
            .setEmoji("🗑️")
            .setLabel(trilingualTitle("Cancel creation", "Cancelar criação", "Cancelar creación"))
            .setStyle(ButtonStyle.Danger),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/** @param {any} request */
function buildDirectorSelectionPayload(request) {
  const invitations = /** @type {any[]} */ (request.invitations);
  const options = invitations.map((invitation) => ({
    label: (invitation.profile.displayName ?? invitation.profile.discordUserId).slice(0, 100),
    value: invitation.profile.discordUserId,
    description: trilingualTitle("To the Board", "Para a Diretoria", "Para la Directiva"),
    emoji: "🛡️",
  }));
  const embeds = trilingualEmbeds({
    color: Number.parseInt(request.colorHex.slice(1), 16),
    title: ["🛡️ Choose the Board", "🛡️ Escolha a Diretoria", "🛡️ Elige la Directiva"],
    description: [
      "Choose **two** of the four invitees. With you, the club will have exactly three Board members.",
      "Escolha **dois** dos quatro convidados. Com você, o clube terá exatamente três integrantes na Diretoria.",
      "Elige **dos** de los cuatro invitados. Contigo, el club tendrá exactamente tres integrantes en la Directiva.",
    ],
  });
  const selector = new StringSelectMenuBuilder()
    .setCustomId(`${DIRECTORS_PREFIX}${request.id}`)
    .setPlaceholder(trilingualTitle("Choose 2 directors", "Escolha 2 diretores", "Elige 2 directores"))
    .setMinValues(2)
    .setMaxValues(2)
    .addOptions(options);
  return {
    embeds,
    components: [
      new ActionRowBuilder().addComponents(selector).toJSON(),
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${CANCEL_CREATION_PREFIX}${request.id}`)
            .setEmoji("🗑️")
            .setLabel(trilingualTitle("Cancel creation", "Cancelar criação", "Cancelar creación"))
            .setStyle(ButtonStyle.Danger),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/** @param {any} request @param {any} invitation */
function buildInvitationPayload(request, invitation) {
  const roleEnglish = invitation.isDirector ? "Player and Board member" : "Player";
  const rolePortuguese = invitation.isDirector ? "Jogador e membro da Diretoria" : "Jogador";
  const roleSpanish = invitation.isDirector ? "Jugador y miembro de la Directiva" : "Jugador";
  const embeds = trilingualEmbeds({
    color: Number.parseInt(request.colorHex.slice(1), 16),
    author: "SOPO • Convite oficial",
    title: [
      `📨 Invitation to ${request.name}`,
      `📨 Convite para ${request.name}`,
      `📨 Invitación a ${request.name}`,
    ],
    description: [
      `You were invited by **${escapeMarkdown(request.founderProfile.displayName ?? "Founder")}**.\n\nProposed role: **${roleEnglish}**`,
      `Você foi convidado por **${escapeMarkdown(request.founderProfile.displayName ?? "Fundador")}**.\n\nFunção proposta: **${rolePortuguese}**`,
      `Has sido invitado por **${escapeMarkdown(request.founderProfile.displayName ?? "Fundador")}**.\n\nFunción propuesta: **${roleSpanish}**`,
    ],
    footer: [
      "Accept, decline, or wait for the founder",
      "Aceite, recuse ou aguarde o criador",
      "Acepta, rechaza o espera al fundador",
    ],
  });
  return {
    embeds,
    components: [
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${ACCEPT_PREFIX}${request.id}`)
            .setEmoji("✅")
            .setLabel(trilingualTitle("Accept", "Aceitar", "Aceptar"))
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`${DECLINE_PREFIX}${request.id}`)
            .setEmoji("✖️")
            .setLabel(trilingualTitle("Decline", "Recusar", "Rechazar"))
            .setStyle(ButtonStyle.Danger),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/** @param {any} request @param {"pending" | "provisioning" | "approved" | "rejected"} state */
export function buildClubAdminPayload(request, state = "pending") {
  const colors = {
    pending: 0xf59f00,
    provisioning: 0x228be6,
    approved: 0x20c997,
    rejected: 0xfa5252,
  };
  const titles = {
    pending: "🗂️ Club awaiting review",
    provisioning: "⚙️ Club approved — provisioning",
    approved: "✅ Club approved and active",
    rejected: "❌ Request rejected",
  };
  const invitations = /** @type {any[]} */ (request.invitations);
  const members = invitations
    .map(
      (invitation) =>
        `• ${escapeMarkdown(invitation.profile.displayName ?? "Player")} ${
          invitation.isDirector ? "🛡️" : ""
        }`,
    )
    .join("\n");
  const embed = new EmbedBuilder()
    .setColor(colors[state])
    .setAuthor({ name: "SOPO • Club Administration" })
    .setTitle(titles[state])
    .setDescription(
      `Review this club creation request right here in this thread (<#${request.threadId}>).`,
    )
    .addFields(
      { name: "Clube", value: escapeMarkdown(request.name ?? "—"), inline: true },
      { name: "Cor", value: `\`${request.colorHex ?? "—"}\``, inline: true },
      { name: "País", value: formatClubCountry(request.country)?.label ?? "—", inline: true },
      {
        name: "Fundador e diretor",
        value: escapeMarkdown(request.founderProfile.displayName ?? "—"),
        inline: false,
      },
      { name: "Jogadores convidados", value: members || "—", inline: false },
      {
        name: "Consentimentos",
        value: `${invitations.filter((item) => item.status === "ACCEPTED").length}/4 accepted`,
        inline: true,
      },
    )
    .setFooter({ text: `Request ${request.id}` })
    .setTimestamp(request.updatedAt ?? new Date());
  if (state === "rejected" && request.decisionReason) {
    embed.addFields({ name: "Motivo", value: escapeMarkdown(request.decisionReason) });
  }
  const components =
    state === "pending"
      ? [
          new ActionRowBuilder()
            .addComponents(
              new ButtonBuilder()
                .setCustomId(`${APPROVE_PREFIX}${request.id}`)
                .setEmoji("✅")
                .setLabel("Aprovar")
                .setStyle(ButtonStyle.Success),
              new ButtonBuilder()
                .setCustomId(`${REJECT_PREFIX}${request.id}`)
                .setEmoji("✖️")
                .setLabel("Recusar")
                .setStyle(ButtonStyle.Danger),
            )
            .toJSON(),
        ]
      : [];
  return { embeds: [embed.toJSON()], components, allowedMentions: { parse: [] } };
}

/** @param {any} club */
export function buildDissolveConfirmationPayload(club) {
  const embeds = trilingualEmbeds({
    color: 0xfa5252,
    title: ["⚠️ Dissolve the club?", "⚠️ Dissolver o clube?", "⚠️ ¿Disolver el club?"],
    description: [
      `This action is **final**. **${club.name}**'s role and channels will be deleted, and all active memberships will end. Discord names and resources aren't kept in the history.`,
      `Esta ação é **definitiva**. O cargo e os canais de **${club.name}** serão excluídos, e todos os vínculos ativos serão encerrados. Nomes e recursos do Discord não permanecem no histórico.`,
      `Esta acción es **definitiva**. El rol y los canales de **${club.name}** serán eliminados, y todos los vínculos activos se cerrarán. Nombres y recursos de Discord no permanecen en el historial.`,
    ],
  });
  return {
    embeds,
    components: [
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${DISSOLVE_CONFIRM_PREFIX}${club.id}`)
            .setEmoji("🗑️")
            .setLabel(trilingualTitle("Dissolve club", "Dissolver clube", "Disolver club"))
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId(`${DISSOLVE_CANCEL_PREFIX}${club.id}`)
            .setLabel(trilingualTitle("Cancel", "Cancelar", "Cancelar"))
            .setStyle(ButtonStyle.Secondary),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/** @param {any} club */
export function buildLeaveConfirmationPayload(club) {
  const embeds = trilingualEmbeds({
    color: 0xfa5252,
    title: ["⚠️ Leave the club?", "⚠️ Sair do clube?", "⚠️ ¿Salir del club?"],
    description: [
      `You're going to leave **${club.name}**. Your MMR and history are preserved, but your membership with the club will end immediately.`,
      `Você vai deixar **${club.name}**. Seu MMR e histórico são preservados, mas o vínculo com o clube será encerrado imediatamente.`,
      `Vas a dejar **${club.name}**. Tu MMR e historial se conservan, pero el vínculo con el club se cerrará de inmediato.`,
    ],
  });
  return {
    embeds,
    components: [
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${LEAVE_CONFIRM_PREFIX}${club.id}`)
            .setEmoji("🚪")
            .setLabel(trilingualTitle("Leave club", "Sair do clube", "Salir del club"))
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId(`${LEAVE_CANCEL_PREFIX}${club.id}`)
            .setLabel(trilingualTitle("Cancel", "Cancelar", "Cancelar"))
            .setStyle(ButtonStyle.Secondary),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/**
 * Publicada no canal do clube (visível a toda a Diretoria) — por isso é trilíngue, e não
 * resolvida para um único idioma como as demais respostas diretas de interação.
 * @param {any} removalCase @param {string} targetLabel
 */
export function buildBoardRemovalPanelPayload(removalCase, targetLabel) {
  const embeds = trilingualEmbeds({
    color: 0xf08c00,
    title: ["🗳️ Board vote", "🗳️ Votação da Diretoria", "🗳️ Votación de la Directiva"],
    description: [
      `The removal of ${targetLabel} from the club has been proposed.\n\n**Reason:** ${escapeMarkdown(removalCase.reason)}\n\nAll three directors must vote. Two matching decisions close the vote. Maximum deadline: 12 hours.`,
      `Foi proposta a remoção de ${targetLabel} do clube.\n\n**Motivo:** ${escapeMarkdown(removalCase.reason)}\n\nOs três diretores devem votar. Duas decisões iguais encerram a votação. Prazo máximo: 12 horas.`,
      `Se propuso la remoción de ${targetLabel} del club.\n\n**Motivo:** ${escapeMarkdown(removalCase.reason)}\n\nLos tres directores deben votar. Dos decisiones iguales cierran la votación. Plazo máximo: 12 horas.`,
    ],
  });
  return {
    embeds,
    components: [
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${BOARD_VOTE_PREFIX}REMOVE:${removalCase.id}`)
            .setEmoji("❌")
            .setLabel(trilingualTitle("Remove", "Remover", "Remover"))
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId(`${BOARD_VOTE_PREFIX}KEEP:${removalCase.id}`)
            .setEmoji("✅")
            .setLabel(trilingualTitle("Keep", "Manter", "Mantener"))
            .setStyle(ButtonStyle.Success),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/** @param {any} leadershipCase @param {string} clubName */
export function buildLeadershipInvitePayload(leadershipCase, clubName) {
  const isFounderCase = leadershipCase.type === "FOUNDER_SUCCESSION";
  const embeds = trilingualEmbeds({
    color: 0x2986cc,
    title: isFounderCase
      ? [
          "👑 Invitation to become founder",
          "👑 Convite para fundador(a)",
          "👑 Invitación para fundador/a",
        ]
      : [
          "🎖️ Invitation to the Board",
          "🎖️ Convite para a Diretoria",
          "🎖️ Invitación para la Directiva",
        ],
    description: isFounderCase
      ? [
          `You've been nominated to become the founder of **${clubName}**. Do you accept?`,
          `Você foi indicado para assumir como fundador(a) do clube **${clubName}**. Aceita?`,
          `Fuiste nominado para asumir como fundador/a del club **${clubName}**. ¿Aceptas?`,
        ]
      : [
          `You've been nominated to fill a Board seat of **${clubName}**. Do you accept?`,
          `Você foi indicado para assumir uma vaga na Diretoria do clube **${clubName}**. Aceita?`,
          `Fuiste nominado para ocupar una vacante en la Directiva del club **${clubName}**. ¿Aceptas?`,
        ],
  });
  return {
    embeds,
    components: [
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(`${LEADERSHIP_ACCEPT_PREFIX}${leadershipCase.id}`)
            .setEmoji("✅")
            .setLabel(trilingualTitle("Accept", "Aceitar", "Aceptar"))
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`${LEADERSHIP_DECLINE_PREFIX}${leadershipCase.id}`)
            .setEmoji("❌")
            .setLabel(trilingualTitle("Decline", "Recusar", "Rechazar"))
            .setStyle(ButtonStyle.Secondary),
        )
        .toJSON(),
    ],
    allowedMentions: { parse: [] },
  };
}

/** @param {import("discord.js").Guild} guild */
async function registerClubCommands(guild) {
  const definition = new SlashCommandBuilder()
    .setName(CLUB_COMMAND_NAME)
    .setNameLocalizations({ "en-US": "club", "pt-BR": "clube", "es-ES": "club" })
    .setDescription("Gerenciamento do clube")
    .setDescriptionLocalizations({
      "en-US": "Club management",
      "pt-BR": "Gerenciamento do clube",
      "es-ES": "Gestión del club",
    })
    .addSubcommand((subcommand) =>
      subcommand
        .setName("dissolver")
        .setNameLocalizations({ "en-US": "dissolve", "pt-BR": "dissolver", "es-ES": "disolver" })
        .setDescription("Dissolve o clube (somente o fundador, no canal de texto do clube)")
        .setDescriptionLocalizations({
          "en-US": "Dissolves the club (founder only, in the club's text channel)",
          "pt-BR": "Dissolve o clube (somente o fundador, no canal de texto do clube)",
          "es-ES": "Disuelve el club (solo el fundador, en el canal de texto del club)",
        }),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("sair")
        .setNameLocalizations({ "en-US": "leave", "pt-BR": "sair", "es-ES": "salir" })
        .setDescription("Sai do clube (jogadores comuns)")
        .setDescriptionLocalizations({
          "en-US": "Leaves the club (regular members)",
          "pt-BR": "Sai do clube (jogadores comuns)",
          "es-ES": "Sale del club (jugadores comunes)",
        }),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("remover")
        .setNameLocalizations({ "en-US": "remove", "pt-BR": "remover", "es-ES": "remover" })
        .setDescription("Propõe a remoção de um jogador comum do clube (somente Diretoria)")
        .setDescriptionLocalizations({
          "en-US": "Proposes removing a regular member from the club (Board only)",
          "pt-BR": "Propõe a remoção de um jogador comum do clube (somente Diretoria)",
          "es-ES": "Propone la remoción de un jugador común del club (solo Directiva)",
        })
        .addUserOption((option) =>
          option
            .setName("jogador")
            .setNameLocalizations({ "en-US": "player", "pt-BR": "jogador", "es-ES": "jugador" })
            .setDescription("Jogador a ser removido")
            .setDescriptionLocalizations({
              "en-US": "Player to be removed",
              "pt-BR": "Jogador a ser removido",
              "es-ES": "Jugador a remover",
            })
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("motivo")
            .setNameLocalizations({ "en-US": "reason", "pt-BR": "motivo", "es-ES": "motivo" })
            .setDescription("Motivo da remoção")
            .setDescriptionLocalizations({
              "en-US": "Reason for the removal",
              "pt-BR": "Motivo da remoção",
              "es-ES": "Motivo de la remoción",
            })
            .setMaxLength(300)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("substituir-diretor")
        .setNameLocalizations({
          "en-US": "replace-director",
          "pt-BR": "substituir-diretor",
          "es-ES": "sustituir-director",
        })
        .setDescription("Substitui um diretor ou preenche uma vaga da Diretoria")
        .setDescriptionLocalizations({
          "en-US": "Replaces a director or fills an open Board seat",
          "pt-BR": "Substitui um diretor ou preenche uma vaga da Diretoria",
          "es-ES": "Sustituye a un director o llena una vacante de la Directiva",
        })
        .addUserOption((option) =>
          option
            .setName("substituto")
            .setNameLocalizations({
              "en-US": "replacement",
              "pt-BR": "substituto",
              "es-ES": "sustituto",
            })
            .setDescription("Novo diretor indicado")
            .setDescriptionLocalizations({
              "en-US": "Nominated new director",
              "pt-BR": "Novo diretor indicado",
              "es-ES": "Nuevo director nominado",
            })
            .setRequired(true),
        )
        .addUserOption((option) =>
          option
            .setName("diretor")
            .setNameLocalizations({ "en-US": "director", "pt-BR": "diretor", "es-ES": "director" })
            .setDescription("Diretor atual a ser substituído (omita para preencher uma vaga aberta)")
            .setDescriptionLocalizations({
              "en-US": "Current director being replaced (omit to fill an open seat)",
              "pt-BR": "Diretor atual a ser substituído (omita para preencher uma vaga aberta)",
              "es-ES": "Director actual a sustituir (omite para llenar una vacante abierta)",
            })
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("indicar-sucessor")
        .setNameLocalizations({
          "en-US": "nominate-successor",
          "pt-BR": "indicar-sucessor",
          "es-ES": "nominar-sucesor",
        })
        .setDescription("Indica um sucessor para o fundador (após saída do fundador)")
        .setDescriptionLocalizations({
          "en-US": "Nominates a successor for the founder (after the founder leaves)",
          "pt-BR": "Indica um sucessor para o fundador (após saída do fundador)",
          "es-ES": "Nomina un sucesor para el fundador (después de la salida del fundador)",
        })
        .addUserOption((option) =>
          option
            .setName("sucessor")
            .setNameLocalizations({
              "en-US": "successor",
              "pt-BR": "sucessor",
              "es-ES": "sucesor",
            })
            .setDescription("Jogador indicado a fundador(a)")
            .setDescriptionLocalizations({
              "en-US": "Player nominated as the new founder",
              "pt-BR": "Jogador indicado a fundador(a)",
              "es-ES": "Jugador nominado a fundador(a)",
            })
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("transferir-fundacao")
        .setNameLocalizations({
          "en-US": "transfer-founding",
          "pt-BR": "transferir-fundacao",
          "es-ES": "transferir-fundacion",
        })
        .setDescription(
          "Transfere a fundação para outro integrante do clube (somente o fundador, no canal do clube)",
        )
        .setDescriptionLocalizations({
          "en-US": "Transfers the founding to another club member (founder only, in the club's channel)",
          "pt-BR":
            "Transfere a fundação para outro integrante do clube (somente o fundador, no canal do clube)",
          "es-ES":
            "Transfiere la fundación a otro integrante del club (solo el fundador, en el canal del club)",
        })
        .addUserOption((option) =>
          option
            .setName("novo-fundador")
            .setNameLocalizations({
              "en-US": "new-founder",
              "pt-BR": "novo-fundador",
              "es-ES": "nuevo-fundador",
            })
            .setDescription("Integrante do clube que se tornará o novo fundador")
            .setDescriptionLocalizations({
              "en-US": "Club member who will become the new founder",
              "pt-BR": "Integrante do clube que se tornará o novo fundador",
              "es-ES": "Integrante del club que se convertirá en el nuevo fundador",
            })
            .setRequired(true),
        ),
    )
    .toJSON();
  // Comando dedicado à criação de clube: `/criar-clube` (top-level, sem subcomando). Fica separado
  // de `/clube` de propósito — a criação é o único fluxo aberto a quem ainda não tem clube, então
  // vale um comando próprio e curto, com o nome localizado em cada idioma.
  const createDefinition = new SlashCommandBuilder()
    .setName(CREATE_CLUB_COMMAND_NAME)
    .setNameLocalizations({ "en-US": "create-club", "pt-BR": "criar-clube", "es-ES": "crear-club" })
    .setDescription("Cria um novo clube (abre um tópico guiado)")
    .setDescriptionLocalizations({
      "en-US": "Creates a new club (opens a guided thread)",
      "pt-BR": "Cria um novo clube (abre um tópico guiado)",
      "es-ES": "Crea un nuevo club (abre un hilo guiado)",
    })
    .toJSON();
  const existingCommands = await guild.commands.fetch();
  for (const candidate of [definition, createDefinition]) {
    const existing = existingCommands.find((command) => command.name === candidate.name);
    if (existing) {
      await guild.commands.edit(existing.id, candidate);
    } else {
      await guild.commands.create(candidate);
    }
  }
}

/**
 * @param {{ client: import("discord.js").Client, guild: import("discord.js").Guild, config: ClubConfig & { creationChannelId?: string }, clubService: ClubService, logger: import("fastify").FastifyBaseLogger }} dependencies
 */
export function createClubController({ client, guild, config, clubService, logger }) {
  /** @type {Set<NodeJS.Timeout>} */
  const timers = new Set();
  const interactionGate = createInteractionGate();
  let recoveryQueue = Promise.resolve();
  let provisioningQueue = Promise.resolve();
  let dissolutionQueue = Promise.resolve();

  /** @param {number} delay @param {() => void | Promise<void>} callback */
  function schedule(delay, callback) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      void Promise.resolve(callback()).catch((error) => {
        logger.warn(
          { discordError: discordErrorDetails(error) },
          "Uma ação agendada do módulo de clubes falhou.",
        );
      });
    }, delay);
    timer.unref();
    timers.add(timer);
  }

  /** @param {string} threadId @param {number} delay */
  function scheduleThreadDeletion(threadId, delay) {
    schedule(delay, async () => {
      const channel = await client.channels.fetch(threadId).catch(() => null);
      if (channel?.isThread()) await channel.delete("SOPO: encerramento da criação de clube");
    });
  }

  /** @param {import("discord.js").RepliableInteraction} interaction */
  async function deferPrivate(interaction) {
    await interaction.deferReply(
      interaction.inGuild() ? { flags: MessageFlags.Ephemeral } : undefined,
    );
  }

  /** @param {import("discord.js").RepliableInteraction} interaction @param {string} content */
  async function replyPrivate(interaction, content) {
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content, components: [] });
    } else if (interaction.inGuild()) {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    } else {
      await interaction.reply({ content });
    }
  }

  /** @param {string} threadId */
  async function fetchCreationThread(threadId) {
    const channel = await client.channels.fetch(threadId).catch(() => null);
    return channel?.isThread() ? channel : null;
  }

  /** Canal público de criação de clubes (club-creation), usado como fallback quando a DM do convite
   * falha E não há tópico real — por exemplo, clubes criados pelo SITE usam um threadId sintético (não
   * é um tópico do Discord), ou o tópico foi apagado. Assim o convidado ainda é marcado e recebe os
   * botões de aceitar/recusar em vez de o convite ficar preso. Retorna null se o canal não existir. */
  async function fetchCreationChannel() {
    if (!config.creationChannelId) return null;
    const channel = await client.channels.fetch(config.creationChannelId).catch(() => null);
    return channel?.isTextBased?.() && "send" in channel ? channel : null;
  }

  /** Canal de análise administrativa (aprovar-clubes), usado como fallback do painel de aprovação
   * quando o pedido não tem tópico de criação — por exemplo, clubes criados pelo site. Os admins já
   * enxergam esse canal, então o painel de aprovar/reprovar aparece para eles ali. Null se não houver. */
  async function fetchAdminChannel() {
    if (!config.adminChannelId) return null;
    const channel = await client.channels.fetch(config.adminChannelId).catch(() => null);
    return channel?.isTextBased?.() && "send" in channel ? channel : null;
  }

  /**
   * Insere no tópico de criação os membros com o cargo ADMIN (1.15.19), para eles serem NOTIFICADOS
   * de que há uma análise a fazer. A VISIBILIDADE do tópico privado não depende disto: o canal
   * `criar-clube` concede Manage Threads ao cargo ADMIN (ver commandChannelOverwrites em
   * bootstrap.js), então todo admin já enxerga o tópico mesmo que o cache de membros esteja
   * incompleto aqui. Best-effort por membro: uma falha isolada é registrada e não derruba o fluxo.
   * @param {import("discord.js").ThreadChannel} thread
   */
  async function addAdminsToThread(thread) {
    if (!config.adminRoleId) return;
    const role = await guild.roles.fetch(config.adminRoleId).catch(() => null);
    if (!role) return;
    for (const discordUserId of role.members.keys()) {
      await thread.members.add(discordUserId).catch((error) => {
        logger.warn(
          { discordError: discordErrorDetails(error), discordUserId },
          "Falha ao inserir um ADMIN no tópico de criação de clube.",
        );
      });
    }
  }

  /** @param {any} request */
  async function publishAdminRequest(request) {
    // A análise administrativa acontece DENTRO do tópico de criação (1.15.19): o bot insere os
    // admins no tópico e posta ali o painel de aprovar/reprovar. Quando não há tópico (ex.: clubes
    // criados pelo site, com threadId sintético, ou tópico apagado), caímos para o canal de análise
    // administrativa (aprovar-clubes), que os admins já enxergam — assim o pedido não fica preso.
    const thread = await fetchCreationThread(request.threadId);
    const target = thread ?? (await fetchAdminChannel());
    if (!target || !("send" in target)) {
      logger.warn(
        { requestId: request.id, threadId: request.threadId },
        "Sem tópico e sem canal de análise; a aprovação administrativa não pôde ser publicada.",
      );
      return null;
    }
    if (thread) await addAdminsToThread(thread);
    const payload = buildClubAdminPayload(request, "pending");
    if (request.adminMessageId) {
      const existing = await target.messages.fetch(request.adminMessageId).catch(() => null);
      if (existing) {
        await existing.edit(payload);
        return existing;
      }
    }
    const message = await target.send(payload);
    await clubService.saveAdminMessage({ requestId: request.id, adminMessageId: message.id });
    return message;
  }

  /** @param {any} request @param {"provisioning" | "approved" | "rejected"} state */
  async function updateAdminRequest(request, state) {
    if (!request.adminMessageId) return;
    const thread = await fetchCreationThread(request.threadId);
    if (!thread) return;
    const message = await thread.messages.fetch(request.adminMessageId).catch(() => null);
    if (message) await message.edit(buildClubAdminPayload(request, state));
  }

  /** @param {any} request @param {any} invitation */
  // Evita repetir o aviso ao criador a cada varredura de recuperação: notificamos no máximo uma vez
  // por convite (por processo). Reinícios podem reenviar — funciona como um lembrete.
  const undeliverableNotified = new Set();

  /** Avisa o CRIADOR (por DM, best-effort) quando um convite não pôde ser entregue de jeito nenhum —
   * sem DM, sem tópico e sem canal —, para ele cancelar e refazer com outro membro. @param {any} request */
  async function notifyFounderUndeliverable(request, inviteeDiscordUserId) {
    const founderId = request.founderProfile?.discordUserId;
    if (!founderId) return;
    const key = `${request.id}:${inviteeDiscordUserId}`;
    if (undeliverableNotified.has(key)) return;
    undeliverableNotified.add(key);
    try {
      const founder = await client.users.fetch(founderId);
      await founder.send(
        `⚠️ Não consegui entregar o convite de criação do clube para <@${inviteeDiscordUserId}>. ` +
          "Ele pode estar com a DM fechada ou ter saído do servidor. " +
          "Se quiser, cancele esta criação e tente com outro membro.",
      );
    } catch (error) {
      logger.warn(
        { discordError: discordErrorDetails(error), founderId },
        "Não foi possível avisar o criador sobre o convite não entregue.",
      );
    }
  }

  async function deliverInvitation(request, invitation) {
    if (invitation.deliveredAt || invitation.status !== "PENDING") return;
    const discordUserId = invitation.profile.discordUserId;
    if (!discordUserId) return;
    const payload = buildInvitationPayload(request, invitation);
    let message = null;
    try {
      const user = await client.users.fetch(discordUserId);
      message = await user.send(payload);
    } catch (error) {
      logger.warn(
        { discordError: discordErrorDetails(error), discordUserId },
        "A DM de convite falhou; o SOPO usará o tópico/canal de criação.",
      );
      // Fallback: tópico de criação (clubes feitos no Discord) ou, se não houver, o canal público de
      // criação (clubes feitos no site usam threadId sintético, sem tópico). Nunca relança o erro —
      // assim a recuperação não trava e o convite não fica preso (o consentimento não expira mais).
      const target =
        (await fetchCreationThread(request.threadId)) ?? (await fetchCreationChannel());
      if (!target) {
        logger.warn(
          { discordUserId },
          "Convite não entregue: sem DM, sem tópico e sem canal de criação. O SOPO tentará novamente.",
        );
        await notifyFounderUndeliverable(request, discordUserId);
        return;
      }
      message = await target.send({
        ...payload,
        content: `<@${discordUserId}>`,
        allowedMentions: { users: [discordUserId] },
      });
    }
    await clubService.saveInvitationDelivery({
      invitationId: invitation.id,
      channelId: message.channelId,
      messageId: message.id,
    });
  }

  /** @param {any} request */
  async function deliverPendingInvitations(request) {
    for (const invitation of request.invitations) {
      await deliverInvitation(request, invitation);
    }
  }

  /** @param {any} request @param {string} title @param {string} description @param {number} color */
  async function notifyFounderAndThread(request, title, description, color) {
    const payload = {
      embeds: [
        new EmbedBuilder()
          .setColor(color)
          .setTitle(title)
          .setDescription(description)
          .setTimestamp()
          .toJSON(),
      ],
      allowedMentions: { parse: [] },
    };
    const founderId = request.founderProfile.discordUserId;
    if (founderId) {
      try {
        const user = await client.users.fetch(founderId);
        await user.send(payload);
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error), founderId },
          "Não foi possível enviar a notificação do clube por DM.",
        );
      }
    }
    const thread = await fetchCreationThread(request.threadId);
    if (thread) await thread.send(payload);
  }

  /**
   * Permissões aplicadas diretamente em cada canal (texto e voz) do clube — não na categoria, que
   * agora é compartilhada entre vários clubes (veja `pickClubCategoryId`). Sem isso, qualquer
   * pessoa com acesso à categoria enxergaria os canais de todos os clubes ali dentro.
   * @param {string} roleId
   */
  function clubChannelOverwrites(roleId) {
    const botId = guild.members.me?.id ?? client.user?.id;
    if (!botId || !config.adminRoleId) throw new Error("Cargos internos do Discord indisponíveis.");
    return [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
        ],
      },
      {
        id: config.adminRoleId,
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
  }

  /**
   * Escolhe a categoria compartilhada de clube onde criar os canais do novo clube. Item 15 (2.2.1):
   * cada categoria comporta **15 clubes** (2 canais por clube = 30 canais); o bot ENCHE uma categoria
   * até os 15 clubes antes de passar para a próxima (na ordem do `.env`), em vez de espalhar. Se todas
   * já atingiram os 15, cai na menos cheia que ainda caiba (limite físico de 50 canais do Discord).
   */
  async function pickClubCategoryId() {
    if (!config.categoryIds || config.categoryIds.length === 0) {
      throw new Error("Categorias de clube não configuradas.");
    }
    const CLUBS_PER_CATEGORY = 15;
    const CHANNELS_PER_CLUB = 2; // texto + voz
    const CAPACITY = CLUBS_PER_CATEGORY * CHANNELS_PER_CLUB; // 30 canais = 15 clubes
    const channels = await guild.channels.fetch();
    const counts = new Map(config.categoryIds.map((id) => [id, 0]));
    // `.values()` existe tanto em `Array` quanto na `Collection` real do discord.js, então esta
    // contagem funciona igual em teste (mock com array) e em produção.
    for (const candidate of channels.values()) {
      if (candidate && counts.has(candidate.parentId)) {
        counts.set(candidate.parentId, counts.get(candidate.parentId) + 1);
      }
    }
    // Enche em ordem: primeira categoria com menos de 15 clubes (30 canais).
    for (const categoryId of config.categoryIds) {
      if ((counts.get(categoryId) ?? 0) < CAPACITY) {
        return categoryId;
      }
    }
    // Todas com 15 clubes: usa a menos cheia que ainda caiba fisicamente.
    let chosenId = config.categoryIds[0];
    let chosenCount = Number.POSITIVE_INFINITY;
    for (const [categoryId, count] of counts) {
      if (count < chosenCount) {
        chosenId = categoryId;
        chosenCount = count;
      }
    }
    if (chosenCount >= 48) {
      throw new Error(
        "Todas as categorias de clube já têm 15 clubes e estão perto do limite de canais do Discord.",
      );
    }
    return chosenId;
  }

  /** @param {any} initialClub */
  async function provisionClub(initialClub) {
    let club = initialClub;
    if (!club.name || !club.colorHex) throw new Error("O clube não possui identidade persistida.");
    try {
      let role = club.discordRoleId
        ? await guild.roles.fetch(club.discordRoleId).catch(() => null)
        : null;
      if (!role) {
        const roles = await guild.roles.fetch();
        role =
          roles.find(
            (candidate) =>
              !candidate.managed &&
              candidate.name === club.name &&
              candidate.createdTimestamp >= new Date(club.approvedAt).getTime() - 60_000,
          ) ?? null;
      }
      if (!role) {
        role = await guild.roles.create({
          name: club.name,
          color: Number.parseInt(club.colorHex.slice(1), 16),
          mentionable: false,
          hoist: false,
          reason: `SOPO: provisionamento do clube ${club.id}`,
        });
      }
      if (club.discordRoleId !== role.id) {
        club = await clubService.saveProvisioningResource({
          clubId: club.id,
          resource: "discordRoleId",
          discordId: role.id,
        });
      }

      // As categorias `CLUBS 1`..`CLUBS 8` já existem (criadas uma única vez pelo provisionamento
      // automático do servidor — veja bootstrap.js) e são compartilhadas entre muitos clubes, para
      // não esbarrar no limite de 50 categorias por servidor do Discord. Cada clube só ganha os
      // dois canais dele — texto e voz — dentro da categoria escolhida, cada um com permissões
      // próprias (ver `clubChannelOverwrites`), então nenhum outro clube enxerga esses canais
      // mesmo compartilhando a mesma categoria.
      const categoryId =
        club.discordCategoryId && config.categoryIds?.includes(club.discordCategoryId)
          ? club.discordCategoryId
          : await pickClubCategoryId();
      if (club.discordCategoryId !== categoryId) {
        club = await clubService.saveProvisioningResource({
          clubId: club.id,
          resource: "discordCategoryId",
          discordId: categoryId,
        });
      }

      const desiredTextName = `Chat-${club.name}`;
      let textChannel = club.discordTextChannelId
        ? await guild.channels.fetch(club.discordTextChannelId).catch(() => null)
        : null;
      if (!textChannel || textChannel.type !== ChannelType.GuildText) {
        const channels = await guild.channels.fetch();
        textChannel =
          channels.find(
            (candidate) =>
              candidate?.type === ChannelType.GuildText &&
              candidate.parentId === categoryId &&
              candidate.name.toLocaleLowerCase("pt-BR") ===
                desiredTextName.toLocaleLowerCase("pt-BR"),
          ) ?? null;
      }
      if (!textChannel || textChannel.type !== ChannelType.GuildText) {
        textChannel = await guild.channels.create({
          name: desiredTextName,
          type: ChannelType.GuildText,
          parent: categoryId,
          permissionOverwrites: clubChannelOverwrites(role.id),
          reason: `SOPO: provisionamento do clube ${club.id}`,
        });
      } else {
        if (textChannel.parentId !== categoryId) {
          await textChannel.setParent(categoryId, { lockPermissions: false });
        }
        // Nunca `lockPermissions()` aqui: a categoria é compartilhada e não carrega o cargo deste
        // clube, então sincronizar com ela apagaria o acesso exclusivo do clube ao próprio canal.
        await textChannel.permissionOverwrites.set(
          clubChannelOverwrites(role.id),
          `SOPO: revisão de acesso do clube ${club.id}`,
        );
      }
      if (club.discordTextChannelId !== textChannel.id) {
        club = await clubService.saveProvisioningResource({
          clubId: club.id,
          resource: "discordTextChannelId",
          discordId: textChannel.id,
        });
      }

      const desiredVoiceName = `Voz-${club.name}`;
      let voiceChannel = club.discordVoiceChannelId
        ? await guild.channels.fetch(club.discordVoiceChannelId).catch(() => null)
        : null;
      if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
        const channels = await guild.channels.fetch();
        voiceChannel =
          channels.find(
            (candidate) =>
              candidate?.type === ChannelType.GuildVoice &&
              candidate.parentId === categoryId &&
              candidate.name === desiredVoiceName,
          ) ?? null;
      }
      if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
        voiceChannel = await guild.channels.create({
          name: desiredVoiceName,
          type: ChannelType.GuildVoice,
          parent: categoryId,
          permissionOverwrites: clubChannelOverwrites(role.id),
          reason: `SOPO: provisionamento do clube ${club.id}`,
        });
      } else {
        if (voiceChannel.parentId !== categoryId) {
          await voiceChannel.setParent(categoryId, { lockPermissions: false });
        }
        await voiceChannel.permissionOverwrites.set(
          clubChannelOverwrites(role.id),
          `SOPO: revisão de acesso do clube ${club.id}`,
        );
      }
      if (club.discordVoiceChannelId !== voiceChannel.id) {
        club = await clubService.saveProvisioningResource({
          clubId: club.id,
          resource: "discordVoiceChannelId",
          discordId: voiceChannel.id,
        });
      }

      if (!config.founderRoleId || !config.boardRoleId) {
        throw new Error("Cargos de Fundador e Diretoria não configurados.");
      }
      for (const membership of club.memberships) {
        const discordUserId = membership.profile.discordUserId;
        if (!discordUserId) throw new Error("Um membro aprovado não possui identidade no Discord.");
        const member = await guild.members.fetch(discordUserId);
        const roles = [role.id];
        if (membership.isDirector) roles.push(config.boardRoleId);
        if (membership.isFounder) roles.push(config.founderRoleId);
        await member.roles.add(roles, `SOPO: ingresso no clube ${club.name}`);
      }

      const activeClub = await clubService.completeProvisioning({ clubId: club.id });
      const request = activeClub.creationRequest;
      if (request) {
        const currentRequest = await clubService.getCreationRequest(request.id);
        if (currentRequest) {
          await updateAdminRequest(currentRequest, "approved");
          await notifyFounderAndThread(
            currentRequest,
            trilingualTitle(
              `✅ ${activeClub.name} was created`,
              `✅ ${activeClub.name} foi criado`,
              `✅ ${activeClub.name} fue creado`,
            ),
            trilingualBlock(
              "The club is active. The role and private channels are already available.",
              "O clube está ativo. Os cargos e os canais privados já estão disponíveis.",
              "El club está activo. Los roles y los canales privados ya están disponibles.",
            ),
            0x20c997,
          );
          scheduleThreadDeletion(currentRequest.threadId, 5 * 60 * 1_000);
        }
      }
      return activeClub;
    } catch (error) {
      await clubService.recordProvisioningFailure({
        clubId: club.id,
        errorMessage: error instanceof Error ? error.message : "Falha desconhecida no Discord.",
      });
      throw error;
    }
  }

  /** @param {any} club */
  function enqueueProvisioning(club) {
    const operation = provisioningQueue.then(() => provisionClub(club));
    provisioningQueue = operation.catch((error) => {
      logger.error(
        { discordError: discordErrorDetails(error), clubId: club.id },
        "O provisionamento do clube falhou e será retomado automaticamente.",
      );
    });
    return operation;
  }

  /**
   * Remove os recursos do Discord do clube em dissolução e só então apaga a identidade no banco.
   * Cada etapa é idempotente (o Discord retorna "não encontrado" para recursos já removidos), o
   * que permite retomar com segurança depois de um reinício no meio do processo — o mesmo
   * princípio usado em `provisionClub`, mas em ordem inversa.
   * @param {any} club
   */
  async function dissolveClubResources(club) {
    try {
      if (club.discordVoiceChannelId) {
        const channel = await guild.channels.fetch(club.discordVoiceChannelId).catch(() => null);
        if (channel) await channel.delete(`SOPO: dissolução do clube ${club.id}`);
      }
      if (club.discordTextChannelId) {
        const channel = await guild.channels.fetch(club.discordTextChannelId).catch(() => null);
        if (channel) await channel.delete(`SOPO: dissolução do clube ${club.id}`);
      }
      // A categoria NÃO é apagada aqui: desde a versão 1.6.0 ela é compartilhada entre vários
      // clubes (`CLUBS 1`..`CLUBS 8`, criadas uma única vez pelo provisionamento automático do
      // servidor), então apagá-la destruiria os canais de outros clubes ainda ativos.

      const leadershipRoleIds = [config.founderRoleId, config.boardRoleId].filter(
        /** @returns {value is string} */ (value) => Boolean(value),
      );
      for (const membership of club.memberships) {
        const discordUserId = membership.profile.discordUserId;
        // Sem membro (ex.: saiu do servidor) não há cargo a retirar; segue adiante. Mas uma
        // falha ao remover o cargo de quem AINDA está no servidor precisa interromper e ser
        // repetida pelo ciclo de recuperação — do contrário, `completeDissolution` avançaria e o
        // clube sairia de `listDissolvingClubs()`, deixando FUNDADOR/DIRETORIA presos para
        // sempre nessa pessoa, o que violaria a política de dissolução (RF-DIS-003).
        if (!discordUserId || leadershipRoleIds.length === 0) continue;
        const member = await guild.members.fetch(discordUserId).catch(() => null);
        if (!member) continue;
        await member.roles.remove(leadershipRoleIds, `SOPO: dissolução do clube ${club.id}`);
      }

      // Apagar o cargo colorido do clube já remove automaticamente esse cargo de todos os
      // membros; não é necessário retirá-lo membro a membro como FUNDADOR/DIRETORIA acima.
      if (club.discordRoleId) {
        const role = await guild.roles.fetch(club.discordRoleId).catch(() => null);
        if (role) await role.delete(`SOPO: dissolução do clube ${club.id}`);
      }

      const dissolvedClub = await clubService.completeDissolution({ clubId: club.id });

      const founderId = club.memberships.find((membership) => membership.isFounder)?.profile
        ?.discordUserId;
      if (founderId) {
        try {
          const user = await client.users.fetch(founderId);
          await user.send({
            embeds: trilingualEmbeds({
              color: 0xfa5252,
              title: ["🗑️ Club dissolved", "🗑️ Clube dissolvido", "🗑️ Club disuelto"],
              description: [
                `${club.name ?? "The club"} was dissolved. Roles and channels were removed. You can start a new club whenever you'd like.`,
                `${club.name ?? "O clube"} foi dissolvido. Cargos e canais foram removidos. Você pode iniciar um novo clube quando quiser.`,
                `${club.name ?? "El club"} fue disuelto. Roles y canales fueron eliminados. Puedes iniciar un nuevo club cuando quieras.`,
              ],
              timestamp: new Date(),
            }),
            allowedMentions: { parse: [] },
          });
        } catch (error) {
          logger.warn(
            { discordError: discordErrorDetails(error), founderId },
            "Não foi possível confirmar a dissolução do clube por DM.",
          );
        }
      }

      return dissolvedClub;
    } catch (error) {
      logger.error(
        { discordError: discordErrorDetails(error), clubId: club.id },
        "A dissolução do clube falhou e será retomada automaticamente.",
      );
      throw error;
    }
  }

  /** @param {any} club */
  function enqueueDissolution(club) {
    const operation = dissolutionQueue.then(() => dissolveClubResources(club));
    dissolutionQueue = operation.catch((error) => {
      logger.error(
        { discordError: discordErrorDetails(error), clubId: club.id },
        "A dissolução do clube será retomada automaticamente.",
      );
    });
    return operation;
  }

  /** @param {string} clubId */
  async function fetchClubTextChannel(clubId) {
    const club = await clubService.getClub(clubId);
    if (!club?.discordTextChannelId) return { club, channel: null };
    const channel = await client.channels.fetch(club.discordTextChannelId).catch(() => null);
    return { club, channel: channel?.isTextBased() && "send" in channel ? channel : null };
  }

  /**
   * Concede e retira os cargos de Discord (`FUNDADOR`/`DIRETORIA`) depois de uma mudança de
   * liderança já confirmada no banco (substituição de diretor, sucessão de fundador ou
   * transferência voluntária de fundação). Sem isso, o banco e o Discord ficam dessincronizados —
   * a pessoa que saiu continua com o cargo colorido de liderança, e quem entrou não recebe nada.
   * Best-effort e não lança: quem já saiu do servidor simplesmente não tem cargo a retirar.
   * @param {{ grant?: { discordUserId: string, roleIds: string[] }, revoke?: { discordUserId: string, roleIds: string[] } }} input
   */
  async function syncLeadershipRoles({ grant, revoke }) {
    for (const [action, entry] of /** @type {const} */ ([
      ["add", grant],
      ["remove", revoke],
    ])) {
      if (!entry || entry.roleIds.length === 0) continue;
      const member = await guild.members.fetch(entry.discordUserId).catch(() => null);
      if (!member) continue;
      try {
        await member.roles[action](entry.roleIds, "SOPO: atualização de liderança do clube");
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error), discordUserId: entry.discordUserId, action },
          "Não foi possível sincronizar um cargo de liderança do clube.",
        );
      }
    }
  }

  /**
   * Retira do jogador os cargos do clube quando ele SAI ou é REMOVIDO: o cargo colorido do clube e,
   * se aplicável, os de Diretoria/Fundador. O colorido é por clube; Diretoria/Fundador são
   * compartilhados, mas cada pessoa está em um só clube, então removê-los é seguro. Best-effort: se a
   * pessoa já saiu do servidor, o Discord já removeu os cargos e não há nada a fazer.
   * @param {string | null | undefined} discordUserId
   * @param {string | null | undefined} clubRoleId
   * @param {{ director?: boolean, founder?: boolean }} [leadership]
   */
  async function stripClubRoles(discordUserId, clubRoleId, leadership = {}) {
    if (!discordUserId) return;
    const roleIds = [
      clubRoleId,
      leadership.director ? config.boardRoleId : null,
      leadership.founder ? config.founderRoleId : null,
    ].filter(/** @returns {value is string} */ (value) => Boolean(value));
    if (roleIds.length === 0) return;
    const member = await guild.members.fetch(discordUserId).catch(() => null);
    if (!member) return;
    try {
      await member.roles.remove(roleIds, "SOPO: saída/remoção do clube");
    } catch (error) {
      logger.warn(
        { discordError: discordErrorDetails(error), discordUserId },
        "Não foi possível retirar os cargos do clube de quem saiu.",
      );
    }
  }

  /**
   * Envia o convite de liderança (substituição de diretor ou sucessão de fundador) por DM,
   * com o mesmo fallback de `deliverInvitation`: se a DM falhar, publica no canal do clube
   * marcando o indicado.
   * @param {any} leadershipCase @param {any} club @param {string} nomineeDiscordUserId
   */
  async function sendLeadershipInvite(leadershipCase, club, nomineeDiscordUserId) {
    const payload = buildLeadershipInvitePayload(leadershipCase, club.name);
    try {
      const user = await client.users.fetch(nomineeDiscordUserId);
      await user.send(payload);
    } catch (error) {
      logger.warn(
        { discordError: discordErrorDetails(error), nomineeDiscordUserId },
        "A DM de convite de liderança falhou; o SOPO usará o canal do clube.",
      );
      if (club.discordTextChannelId) {
        const channel = await client.channels.fetch(club.discordTextChannelId).catch(() => null);
        if (channel?.isTextBased() && "send" in channel) {
          await channel.send({
            ...payload,
            content: `<@${nomineeDiscordUserId}>`,
            allowedMentions: { users: [nomineeDiscordUserId] },
          });
        }
      }
    }
  }

  /**
   * Anuncia no canal do clube que uma substituição de diretor ou sucessão de fundador foi
   * concluída.
   * @param {"director" | "founder"} kind
   * @param {{ clubId: string, nomineeDiscordUserId: string, outgoingDiscordUserId?: string | null }} input
   */
  async function announceLeadershipChange(kind, input) {
    const { channel } = await fetchClubTextChannel(input.clubId);
    if (!channel) return;
    const title =
      kind === "founder"
        ? trilingualTitle("👑 New founder", "👑 Novo(a) fundador(a)", "👑 Nuevo/a fundador/a")
        : trilingualTitle(
            "🎖️ Board updated",
            "🎖️ Diretoria atualizada",
            "🎖️ Directiva actualizada",
          );
    const description =
      kind === "founder"
        ? trilingualBlock(
            `<@${input.nomineeDiscordUserId}> became the club's founder.`,
            `<@${input.nomineeDiscordUserId}> assumiu como fundador(a) do clube.`,
            `<@${input.nomineeDiscordUserId}> asumió como fundador/a del club.`,
          )
        : input.outgoingDiscordUserId
          ? trilingualBlock(
              `<@${input.nomineeDiscordUserId}> took over the director seat from <@${input.outgoingDiscordUserId}>.`,
              `<@${input.nomineeDiscordUserId}> assumiu a vaga de diretor de <@${input.outgoingDiscordUserId}>.`,
              `<@${input.nomineeDiscordUserId}> asumió la vacante de director de <@${input.outgoingDiscordUserId}>.`,
            )
          : trilingualBlock(
              `<@${input.nomineeDiscordUserId}> took over an open Board seat.`,
              `<@${input.nomineeDiscordUserId}> assumiu uma vaga aberta na Diretoria.`,
              `<@${input.nomineeDiscordUserId}> asumió una vacante abierta en la Directiva.`,
            );
    await channel
      .send({
        embeds: [
          new EmbedBuilder()
            .setColor(0x2986cc)
            .setTitle(title)
            .setDescription(description)
            .setTimestamp()
            .toJSON(),
        ],
        allowedMentions: { users: [input.nomineeDiscordUserId, input.outgoingDiscordUserId].filter(
          /** @returns {value is string} */ (value) => Boolean(value),
        ) },
      })
      .catch(() => null);
  }

  /**
   * Avisa por DM cada integrante ativo do clube sobre uma transferência voluntária de fundação
   * (`/clube transferir-fundacao`), além do anúncio trilíngue já publicado no canal do clube por
   * `announceLeadershipChange`. Melhor esforço: a falha ao entregar uma DM (ex.: DM fechada) não
   * interrompe o aviso aos demais integrantes.
   * @param {any} club @param {string} outgoingDiscordUserId @param {string} nomineeDiscordUserId
   */
  async function notifyClubOfFounderTransfer(club, outgoingDiscordUserId, nomineeDiscordUserId) {
    const payload = {
      embeds: trilingualEmbeds({
        color: 0x2986cc,
        title: ["👑 New founder", "👑 Novo(a) fundador(a)", "👑 Nuevo/a fundador/a"],
        description: [
          `<@${outgoingDiscordUserId}> transferred the club's foundation to <@${nomineeDiscordUserId}>.`,
          `<@${outgoingDiscordUserId}> transferiu a fundação do clube para <@${nomineeDiscordUserId}>.`,
          `<@${outgoingDiscordUserId}> transfirió la fundación del club a <@${nomineeDiscordUserId}>.`,
        ],
        timestamp: new Date(),
      }),
      allowedMentions: { parse: [] },
    };
    for (const membership of club.memberships) {
      const discordUserId = membership.profile?.discordUserId;
      if (!discordUserId) continue;
      try {
        const user = await client.users.fetch(discordUserId);
        await user.send(payload);
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error), discordUserId },
          "Não foi possível avisar um integrante do clube por DM sobre a transferência de fundação.",
        );
      }
    }
  }

  /**
   * Anuncia no canal do clube o resultado de uma votação de remoção da Diretoria (aprovada,
   * mantida ou expirada sem decisão).
   * @param {any} removalCase
   */
  async function announceBoardVoteResult(removalCase) {
    if (removalCase.status === "PENDING") return;
    const { channel } = await fetchClubTextChannel(removalCase.clubId);
    if (!channel) return;
    const targetDiscordUserId = removalCase.target?.profile?.discordUserId;
    const mention = targetDiscordUserId
      ? `<@${targetDiscordUserId}>`
      : "the player / o jogador / el jugador";
    const byStatus = /** @type {Record<string, { title: string, description: string }>} */ ({
      APPROVED: {
        title: trilingualTitle("❌ Removal approved", "❌ Remoção aprovada", "❌ Remoción aprobada"),
        description: trilingualBlock(
          `The Board decided to remove ${mention} from the club.`,
          `A Diretoria decidiu remover ${mention} do clube.`,
          `La Directiva decidió remover a ${mention} del club.`,
        ),
      },
      CANCELLED: {
        title: trilingualTitle("✅ Player kept", "✅ Jogador mantido", "✅ Jugador mantenido"),
        description: trilingualBlock(
          `The Board decided to keep ${mention} in the club.`,
          `A Diretoria decidiu manter ${mention} no clube.`,
          `La Directiva decidió mantener a ${mention} en el club.`,
        ),
      },
      EXPIRED: {
        title: trilingualTitle("⌛ Vote expired", "⌛ Votação expirada", "⌛ Votación expirada"),
        description: trilingualBlock(
          `The vote about ${mention} expired without a decision and was cancelled.`,
          `A votação sobre ${mention} expirou sem decisão e foi cancelada.`,
          `La votación sobre ${mention} expiró sin decisión y fue cancelada.`,
        ),
      },
    });
    const content = byStatus[removalCase.status];
    if (!content) return;
    await channel
      .send({
        embeds: [
          new EmbedBuilder()
            .setColor(removalCase.status === "APPROVED" ? 0xfa5252 : 0x2986cc)
            .setTitle(content.title)
            .setDescription(content.description)
            .setTimestamp()
            .toJSON(),
        ],
        allowedMentions: { users: targetDiscordUserId ? [targetDiscordUserId] : [] },
      })
      .catch(() => null);
  }

  /** @param {any} club */
  async function notifyAutoDissolution(club) {
    if (!club.discordTextChannelId) return;
    const channel = await client.channels.fetch(club.discordTextChannelId).catch(() => null);
    if (!channel?.isTextBased() || !("send" in channel)) return;
    await channel
      .send({
        embeds: trilingualEmbeds({
          color: 0xfa5252,
          title: [
            "🗑️ Automatic dissolution",
            "🗑️ Dissolução automática",
            "🗑️ Disolución automática",
          ],
          description: [
            "The club's regularization deadline ended without correction and the automatic dissolution has begun.",
            "O prazo de regularização do clube terminou sem correção e a dissolução automática foi iniciada.",
            "El plazo de regularización del club terminó sin corrección y la disolución automática fue iniciada.",
          ],
          timestamp: new Date(),
        }),
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
  }

  /** @param {any} result @param {any} club */
  async function notifyDeparture(result, club) {
    if (!club?.discordTextChannelId) return;
    const channel = await client.channels.fetch(club.discordTextChannelId).catch(() => null);
    if (!channel?.isTextBased() || !("send" in channel)) return;
    const roleNote = result.wasFounder
      ? trilingualBlock(
          "Since they were the founder, the remaining Board has 5 days to nominate and get the acceptance of a new founder (`/clube indicar-sucessor`).",
          "Como era fundador(a), a Diretoria remanescente tem 5 dias para indicar e obter o aceite de um(a) novo(a) fundador(a) (`/clube indicar-sucessor`).",
          "Como era fundador/a, la Directiva restante tiene 5 días para nominar y obtener la aceptación de un/a nuevo/a fundador/a (`/clube indicar-sucessor`).",
        )
      : result.wasDirector
        ? trilingualBlock(
            "Since they were a director, the founder has 5 days to nominate a replacement (`/clube substituir-diretor`).",
            "Como era diretor(a), o(a) fundador(a) tem 5 dias para indicar um substituto (`/clube substituir-diretor`).",
            "Como era director/a, el/la fundador/a tiene 5 días para nominar un sustituto (`/clube substituir-diretor`).",
          )
        : trilingualBlock(
            "The membership with the club was closed automatically.",
            "O vínculo com o clube foi encerrado automaticamente.",
            "El vínculo con el club fue cerrado automáticamente.",
          );
    await channel
      .send({
        embeds: [
          new EmbedBuilder()
            .setColor(0xf08c00)
            .setTitle(
              trilingualTitle("🚪 Server departure", "🚪 Saída do servidor", "🚪 Salida del servidor"),
            )
            .setDescription(
              `${trilingualBlock(
                "A member left the Discord server and their membership with the club was closed.",
                "Um integrante saiu do servidor do Discord e o vínculo com o clube foi encerrado.",
                "Un integrante salió del servidor de Discord y el vínculo con el club fue cerrado.",
              )}\n\n${roleNote}`,
            )
            .setTimestamp()
            .toJSON(),
        ],
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
  }

  /** @param {string} profileId */
  async function processDeparture(profileId) {
    const result = await clubService.processClubMemberDeparture({ profileId });
    if (!result) return;
    await notifyDeparture(result, result.club);
  }

  /** @param {import("discord.js").GuildMember | import("discord.js").PartialGuildMember} member */
  async function handleMemberRemove(member) {
    if (member.guild.id !== guild.id) return;
    const profileId = await clubService.findActiveMembershipProfileId(member.id);
    if (!profileId) return;
    await processDeparture(profileId);
  }

  async function recoverPersistentWork() {
    const expired = await clubService.expireCreationRequests();
    for (const request of expired) {
      await notifyFounderAndThread(
        request,
        trilingualTitle("⌛ Creation closed", "⌛ Criação encerrada", "⌛ Creación finalizada"),
        trilingualBlock(
          "The deadline ended and the request was cancelled.",
          "O prazo terminou e a solicitação foi cancelada.",
          "El plazo terminó y la solicitud fue cancelada.",
        ),
        0xfa5252,
      );
      scheduleThreadDeletion(request.threadId, 15_000);
    }

    // Cada solicitação é isolada: uma falha do Discord numa (ex.: DM bloqueada com tópico já
    // apagado, envio recusado) não pode abortar a recuperação das demais nem das etapas seguintes
    // (provisionamento, dissolução, órfãos, regularização), que vêm logo abaixo.
    const awaitingConsent = await clubService.listAwaitingConsentRequests();
    for (const request of awaitingConsent) {
      try {
        await deliverPendingInvitations(request);
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error), requestId: request.id },
          "Falha ao reenviar convites pendentes de um clube na recuperação.",
        );
      }
    }

    const pendingAdmin = await clubService.listPendingAdminRequests();
    for (const request of pendingAdmin) {
      try {
        await publishAdminRequest(request);
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error), requestId: request.id },
          "Falha ao republicar a análise administrativa de um clube na recuperação.",
        );
      }
    }

    const provisioning = await clubService.listProvisioningClubs();
    for (const club of provisioning) await enqueueProvisioning(club);

    const dissolving = await clubService.listDissolvingClubs();
    for (const club of dissolving) await enqueueDissolution(club);

    const expiredVotes = await clubService.expireBoardRemovalCases();
    for (const removalCase of expiredVotes) await announceBoardVoteResult(removalCase);

    // Rede de segurança da corrida com a anonimização de perfil (ver `handleMemberRemove` /
    // `client.js`): processa qualquer saída de servidor que o listener direto tenha perdido.
    const orphaned = await clubService.listOrphanedDepartedMemberships();
    for (const { profileId } of orphaned) await processDeparture(profileId);

    const autoDissolved = await clubService.sweepClubRegularization();
    for (const club of autoDissolved) {
      await notifyAutoDissolution(club);
      await enqueueDissolution(club);
    }
  }

  function enqueueRecovery() {
    const operation = recoveryQueue.then(recoverPersistentWork);
    recoveryQueue = operation.catch((error) => {
      logger.error(
        { discordError: discordErrorDetails(error) },
        "Falha na recuperação dos fluxos persistentes de clubes.",
      );
    });
    return operation;
  }

  async function assertDiscordSetup() {
    const botMember = guild.members.me ?? (await guild.members.fetchMe());
    const guildPermissions = /** @type {Array<[bigint, string]>} */ ([
      [PermissionFlagsBits.ManageRoles, "Manage Roles / Gerenciar cargos"],
      [PermissionFlagsBits.ManageChannels, "Manage Channels / Gerenciar canais"],
      [PermissionFlagsBits.ManageThreads, "Manage Threads / Gerenciar threads"],
    ]);
    const missingGuildPermissions = guildPermissions
      .filter(([permission]) => !botMember.permissions.has(permission))
      .map(([, name]) => name);
    if (missingGuildPermissions.length > 0) {
      throw new Error(`Permissões ausentes para clubes: ${missingGuildPermissions.join(", ")}.`);
    }
    // Canal de texto do comando `/criar-clube` (1.15.19): o bot abre um tópico privado por criação
    // e conduz o fluxo ali. Validado quando configurado; se ainda não existir, o comando avisa que
    // está indisponível em vez de derrubar a inicialização.
    if (config.creationChannelId) {
      const channel = await client.channels.fetch(config.creationChannelId).catch(() => null);
      if (!channel || channel.type !== ChannelType.GuildText || !("permissionsFor" in channel)) {
        throw new Error("O canal de criação de clube (club-creation) precisa ser um canal de texto.");
      }
      const permissions = channel.permissionsFor(botMember);
      if (
        !permissions?.has(PermissionFlagsBits.ViewChannel) ||
        !permissions.has(PermissionFlagsBits.SendMessages) ||
        !permissions.has(PermissionFlagsBits.CreatePrivateThreads) ||
        !permissions.has(PermissionFlagsBits.SendMessagesInThreads) ||
        !permissions.has(PermissionFlagsBits.ManageThreads)
      ) {
        throw new Error(
          "O bot precisa de View Channel, Send Messages, Create Private Threads, Send Messages in " +
            "Threads e Manage Threads no canal de criação de clube.",
        );
      }
    }
    const configuredRoles = /** @type {Array<[string | undefined, string]>} */ ([
      [config.adminRoleId, "ADMIN"],
      [config.founderRoleId, "FUNDADOR"],
      [config.boardRoleId, "DIRETORIA"],
    ]);
    for (const [roleId, name] of configuredRoles) {
      const role = roleId ? await guild.roles.fetch(roleId).catch(() => null) : null;
      if (!role) {
        throw new Error(`O cargo ${name} não foi encontrado.`);
      }
      if (["FUNDADOR", "DIRETORIA"].includes(name) && !role.editable) {
        throw new Error(`O cargo do bot precisa ficar acima do cargo ${name} na hierarquia.`);
      }
    }
  }

  /** @param {import("discord.js").Interaction} interaction */
  function assertAdmin(interaction) {
    if (!interaction.inGuild() || interaction.guildId !== guild.id || !config.adminRoleId) {
      throw new ClubError("ADMIN_REQUIRED", "Only administrators can perform this action.", 403);
    }
    if (!interactionHasRole(interaction, config.adminRoleId)) {
      throw new ClubError("ADMIN_REQUIRED", "Only administrators can perform this action.", 403);
    }
  }

  /** @param {import("discord.js").Interaction} interaction */
  async function handleInteraction(interaction) {
    const isClubCommand =
      interaction.isChatInputCommand() &&
      (interaction.commandName === CLUB_COMMAND_NAME ||
        interaction.commandName === CREATE_CLUB_COMMAND_NAME);
    const isClubComponent =
      (interaction.isButton() ||
        interaction.isModalSubmit() ||
        interaction.isUserSelectMenu() ||
        interaction.isStringSelectMenu()) &&
      "customId" in interaction &&
      interaction.customId.startsWith(CLUB_PREFIX);
    if (!isClubCommand && !isClubComponent) return;
    if (interaction.inGuild() && interaction.guildId !== guild.id) return;
    // Painéis e ações de ADMIN são sempre em inglês (nunca trilíngues como o restante das
    // respostas) — é a única exceção ao formato trilíngue padrão deste módulo.
    const isAdminAction =
      "customId" in interaction &&
      (interaction.customId.startsWith(APPROVE_PREFIX) ||
        interaction.customId.startsWith(REJECT_PREFIX) ||
        interaction.customId.startsWith(REJECT_MODAL_PREFIX));
    /** @type {null | (() => void)} */
    let releaseInteraction = null;

    try {
      const opensModal =
        interaction.isButton() &&
        (interaction.customId.startsWith(START_PREFIX) ||
          interaction.customId.startsWith(REJECT_PREFIX));
      if (!opensModal) {
        await deferPrivate(interaction);
        releaseInteraction = interactionGate.enter(interaction.user.id);
        if (!releaseInteraction) {
          await replyPrivate(
            interaction,
            trilingualBlock(
              "⏳ Your previous operation is still in progress. Wait a moment and try again.",
              "⏳ Sua operação anterior ainda está em andamento. Aguarde um instante e tente novamente.",
              "⏳ Tu operación anterior todavía está en curso. Espera un momento e inténtalo de nuevo.",
            ),
          );
          return;
        }
      }

      if (
        interaction.isChatInputCommand() &&
        interaction.commandName === CREATE_CLUB_COMMAND_NAME
      ) {
        if (!config.creationChannelId) {
          await replyPrivate(
            interaction,
            trilingualBlock(
              "Club creation by command isn't available yet. Please try again shortly.",
              "A criação de clube por comando ainda não está disponível. Tente novamente em instantes.",
              "La creación de club por comando aún no está disponible. Inténtalo de nuevo en breve.",
            ),
          );
          return;
        }
        if (interaction.channelId !== config.creationChannelId) {
          await replyPrivate(
            interaction,
            trilingualBlock(
              `Use this command in <#${config.creationChannelId}>.`,
              `Use este comando no canal <#${config.creationChannelId}>.`,
              `Usa este comando en el canal <#${config.creationChannelId}>.`,
            ),
          );
          return;
        }
        const channel = await client.channels.fetch(config.creationChannelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildText) {
          throw new Error("O canal de criação de clube não está disponível.");
        }
        // Um tópico privado por criação: o fundador é adicionado e o fluxo guiado acontece ali.
        const thread = await channel.threads.create({
          name: `criar-clube-${interaction.user.username}`.slice(0, 100),
          type: ChannelType.PrivateThread,
          invitable: false,
          reason: "SOPO: criação de clube por comando (1.15.19)",
        });
        try {
          // Sem o catch aqui: se não der para inserir o fundador no tópico privado, ele ficaria
          // sem acesso a um tópico que existe — melhor tratar como falha, remover o tópico e avisar.
          await thread.members.add(interaction.user.id);
          const request = await clubService.beginCreation({
            guildId: guild.id,
            threadId: thread.id,
            founderDiscordUserId: interaction.user.id,
            idempotencyKey: `discord:club-cmd:${thread.id}`,
          });
          await thread.send(buildClubCreationWelcomePayload(request));
        } catch (error) {
          // Sem criação iniciada, o tópico órfão é removido para não acumular lixo no canal.
          await thread.delete("SOPO: criação de clube não iniciada").catch(() => undefined);
          throw error;
        }
        await interaction.editReply({
          content: trilingualBlock(
            `✅ Your club creation started here: ${thread.url}`,
            `✅ A criação do seu clube começou aqui: ${thread.url}`,
            `✅ La creación de tu club empezó aquí: ${thread.url}`,
          ),
          components: [],
        });
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(START_PREFIX)) {
        const requestId = customRequestId(interaction.customId, START_PREFIX);
        const modal = new ModalBuilder()
          .setCustomId(`${DETAILS_PREFIX}${requestId}`)
          // Título de modal tem limite fixo de 45 caracteres na API do Discord — não cabe o
          // formato trilíngue completo com bandeira dobrada, por isso usa `trilingualCompact`.
          .setTitle(trilingualCompact("New club", "Novo clube", "Nuevo club"))
          .addComponents(
            /** @type {ActionRowBuilder<TextInputBuilder>} */ (
              new ActionRowBuilder()
            ).addComponents(
              new TextInputBuilder()
                .setCustomId("club-name")
                .setLabel(trilingualCompact("Name", "Nome", "Nombre"))
                .setPlaceholder("Ex.: Fênix FC")
                .setMinLength(3)
                .setMaxLength(24)
                .setRequired(true)
                .setStyle(TextInputStyle.Short),
            ),
            /** @type {ActionRowBuilder<TextInputBuilder>} */ (
              new ActionRowBuilder()
            ).addComponents(
              new TextInputBuilder()
                .setCustomId("club-color")
                .setLabel(trilingualCompact("Color", "Cor", "Color"))
                .setPlaceholder(
                  trilingualCompact("E.g.: Blue or #2986CC", "Ex.: Azul ou #2986CC", "Ej.: Azul o #2986CC"),
                )
                .setMinLength(3)
                .setMaxLength(20)
                .setRequired(true)
                .setStyle(TextInputStyle.Short),
            ),
          );
        await interaction.showModal(modal);
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(CANCEL_CREATION_PREFIX)) {
        const cancelled = await clubService.cancelCreation({
          requestId: customRequestId(interaction.customId, CANCEL_CREATION_PREFIX),
          actorDiscordUserId: interaction.user.id,
        });
        await interaction.editReply({
          content: trilingualBlock(
            "🗑️ Club creation cancelled. This topic will close shortly.",
            "🗑️ Criação do clube cancelada. Este tópico será fechado em instantes.",
            "🗑️ Creación del club cancelada. Este tema se cerrará en breve.",
          ),
          embeds: [],
          components: [],
        });
        // Item 1 (2.2.1): ao cancelar, o tópico da operação é DELETADO (curto atraso para ler o aviso).
        const cancelThreadId = cancelled?.threadId ?? interaction.channelId;
        if (cancelThreadId) scheduleThreadDeletion(cancelThreadId, 30_000);
        return;
      }

      if (interaction.isModalSubmit() && interaction.customId.startsWith(DETAILS_PREFIX)) {
        const request = await clubService.setCreationDetails({
          requestId: customRequestId(interaction.customId, DETAILS_PREFIX),
          actorDiscordUserId: interaction.user.id,
          name: interaction.fields.getTextInputValue("club-name"),
          color: interaction.fields.getTextInputValue("club-color"),
        });
        await interaction.editReply(buildCountrySelectionPayload(request));
        return;
      }

      if (interaction.isStringSelectMenu() && interaction.customId.startsWith(COUNTRY_PREFIX)) {
        const request = await clubService.setCreationCountry({
          requestId: customRequestId(interaction.customId, COUNTRY_PREFIX),
          actorDiscordUserId: interaction.user.id,
          country: interaction.values[0],
        });
        await interaction.editReply(buildMemberSelectionPayload(request));
        return;
      }

      if (interaction.isUserSelectMenu() && interaction.customId.startsWith(MEMBERS_PREFIX)) {
        const request = await clubService.setCreationMembers({
          requestId: customRequestId(interaction.customId, MEMBERS_PREFIX),
          actorDiscordUserId: interaction.user.id,
          memberDiscordUserIds: interaction.values,
        });
        await interaction.editReply(buildDirectorSelectionPayload(request));
        return;
      }

      if (interaction.isStringSelectMenu() && interaction.customId.startsWith(DIRECTORS_PREFIX)) {
        const request = await clubService.openCreationConsent({
          requestId: customRequestId(interaction.customId, DIRECTORS_PREFIX),
          actorDiscordUserId: interaction.user.id,
          directorDiscordUserIds: interaction.values,
        });
        await deliverPendingInvitations(request);
        await interaction.editReply({
          content: trilingualBlock(
            "✅ Invitations sent. The request will move to Administration once all four acceptances are in.",
            "✅ Convites enviados. A solicitação seguirá para a Administração após os quatro aceites.",
            "✅ Invitaciones enviadas. La solicitud seguirá a la Administración después de las cuatro aceptaciones.",
          ),
          embeds: [],
          components: [],
        });
        return;
      }

      if (
        interaction.isButton() &&
        (interaction.customId.startsWith(ACCEPT_PREFIX) ||
          interaction.customId.startsWith(DECLINE_PREFIX))
      ) {
        const accepted = interaction.customId.startsWith(ACCEPT_PREFIX);
        const request = await clubService.respondToCreation({
          requestId: customRequestId(
            interaction.customId,
            accepted ? ACCEPT_PREFIX : DECLINE_PREFIX,
          ),
          discordUserId: interaction.user.id,
          accepted,
        });
        if (request.status === "PENDING_ADMIN") {
          await publishAdminRequest(request);
        }
        if (["CANCELLED", "EXPIRED"].includes(request.status)) {
          await notifyFounderAndThread(
            request,
            trilingualTitle("❌ Creation cancelled", "❌ Criação cancelada", "❌ Creación cancelada"),
            trilingualBlock(
              request.cancellationReason ?? "The lineup wasn't confirmed.",
              request.cancellationReason ?? "A formação não foi confirmada.",
              request.cancellationReason ?? "La formación no fue confirmada.",
            ),
            0xfa5252,
          );
          scheduleThreadDeletion(request.threadId, 15_000);
        }
        await interaction.editReply({
          content: accepted
            ? trilingualBlock(
                "✅ Your acceptance was recorded.",
                "✅ Seu aceite foi registrado.",
                "✅ Tu aceptación fue registrada.",
              )
            : trilingualBlock(
                "Your decline was recorded.",
                "Sua recusa foi registrada.",
                "Tu rechazo fue registrado.",
              ),
          components: [],
        });
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(APPROVE_PREFIX)) {
        assertAdmin(interaction);
        const pendingRequestId = customRequestId(interaction.customId, APPROVE_PREFIX);
        const pendingRequest = await clubService.getCreationRequest(pendingRequestId);
        const founderDiscordUserId = pendingRequest?.founderProfile?.discordUserId ?? null;
        const founderMember = founderDiscordUserId
          ? await guild.members.fetch(founderDiscordUserId).catch(() => null)
          : null;
        const originLanguage = resolveClubOriginLanguage({
          hasEnglish: Boolean(
            config.englishRoleId && founderMember?.roles.cache.has(config.englishRoleId),
          ),
          hasPortuguese: Boolean(
            config.portugueseRoleId && founderMember?.roles.cache.has(config.portugueseRoleId),
          ),
          hasSpanish: Boolean(
            config.spanishRoleId && founderMember?.roles.cache.has(config.spanishRoleId),
          ),
        });
        const request = await clubService.approveCreation({
          requestId: pendingRequestId,
          adminDiscordUserId: interaction.user.id,
          originLanguage,
        });
        await updateAdminRequest(request, "provisioning");
        await interaction.editReply({
          content: "✅ Approval recorded. Creating the club's role and channels...",
          components: [],
        });
        if (!request.club) throw new Error("A aprovação não criou o registro do clube.");
        await enqueueProvisioning(request.club);
        await interaction.editReply({
          content: "✅ Club approved, provisioned, and activated successfully.",
          components: [],
        });
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(REJECT_PREFIX)) {
        assertAdmin(interaction);
        const requestId = customRequestId(interaction.customId, REJECT_PREFIX);
        const modal = new ModalBuilder()
          .setCustomId(`${REJECT_MODAL_PREFIX}${requestId}`)
          .setTitle("Recusar criação do clube")
          .addComponents(
            /** @type {ActionRowBuilder<TextInputBuilder>} */ (
              new ActionRowBuilder()
            ).addComponents(
              new TextInputBuilder()
                .setCustomId("rejection-reason")
                .setLabel("Mandatory comment")
                .setPlaceholder("Explique por que o pedido foi recusado")
                .setMinLength(3)
                .setMaxLength(500)
                .setRequired(true)
                .setStyle(TextInputStyle.Paragraph),
            ),
          );
        await interaction.showModal(modal);
        return;
      }

      if (interaction.isModalSubmit() && interaction.customId.startsWith(REJECT_MODAL_PREFIX)) {
        assertAdmin(interaction);
        const request = await clubService.rejectCreation({
          requestId: customRequestId(interaction.customId, REJECT_MODAL_PREFIX),
          adminDiscordUserId: interaction.user.id,
          reason: interaction.fields.getTextInputValue("rejection-reason"),
        });
        await updateAdminRequest(request, "rejected");
        await notifyFounderAndThread(
          request,
          trilingualTitle("❌ Request rejected", "❌ Solicitação reprovada", "❌ Solicitud rechazada"),
          trilingualBlock(
            `**Reason:** ${escapeMarkdown(request.decisionReason ?? "Not informed")}`,
            `**Motivo:** ${escapeMarkdown(request.decisionReason ?? "Não informado")}`,
            `**Motivo:** ${escapeMarkdown(request.decisionReason ?? "No informado")}`,
          ),
          0xfa5252,
        );
        const thread = await fetchCreationThread(request.threadId);
        if (thread) {
          await thread.send({
            content: trilingualTitle(
              "Confirm that you read the decision",
              "Confirme que leu a decisão",
              "Confirma que leíste la decisión",
            ),
            components: [
              new ActionRowBuilder()
                .addComponents(
                  new ButtonBuilder()
                    .setCustomId(`${ACKNOWLEDGE_PREFIX}${request.id}`)
                    .setLabel("OK")
                    .setStyle(ButtonStyle.Secondary),
                )
                .toJSON(),
            ],
            allowedMentions: { parse: [] },
          });
        }
        await interaction.editReply({
          content: "Recusa registrada e comunicada.",
          components: [],
        });
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(ACKNOWLEDGE_PREFIX)) {
        const request = await clubService.getCreationRequest(
          customRequestId(interaction.customId, ACKNOWLEDGE_PREFIX),
        );
        if (!request || request.founderProfile.discordUserId !== interaction.user.id) {
          throw new ClubError(
            "CLUB_CREATION_FORBIDDEN",
            "Somente o autor pode confirmar esta decisão.",
            403,
          );
        }
        await replyPrivate(
          interaction,
          trilingualBlock(
            "Confirmation recorded. The post will be deleted in 1 minute.",
            "Confirmação registrada. O post será excluído em 1 minuto.",
            "Confirmación registrada. La publicación será eliminada en 1 minuto.",
          ),
        );
        scheduleThreadDeletion(request.threadId, 60_000);
        return;
      }

      if (interaction.isChatInputCommand() && interaction.commandName === CLUB_COMMAND_NAME) {
        const subcommand = interaction.options.getSubcommand(false);
        const club = await clubService.getClubByTextChannelId(interaction.channelId);
        if (!club) {
          // RF geral do projeto: `/clube` só funciona no canal de texto do próprio clube; fora
          // dele, em vez de um "não encontrado" genérico, aponta o canal certo — buscando o
          // clube ativo de quem chamou o comando pelo vínculo de associação, não pelo canal
          // (o inverso de `getClubByTextChannelId`).
          const ownClub = await clubService.getClubByMemberDiscordUserId(interaction.user.id);
          const channelMention = ownClub?.discordTextChannelId
            ? `<#${ownClub.discordTextChannelId}>`
            : null;
          const message = channelMention
            ? trilingualBlock(
                `This command only works in your club's own text channel: ${channelMention}.`,
                `Este comando só funciona no canal de texto do seu clube: ${channelMention}.`,
                `Este comando solo funciona en el canal de texto de tu club: ${channelMention}.`,
              )
            : trilingualBlock(
                "This command only works in your club's own text channel, and you don't currently belong to an active club.",
                "Este comando só funciona no canal de texto do seu clube, e você não pertence a nenhum clube ativo no momento.",
                "Este comando solo funciona en el canal de texto de tu club, y actualmente no perteneces a ningún club activo.",
              );
          throw new ClubError("CLUB_WRONG_CHANNEL", message, 404);
        }

        if (subcommand === "dissolver") {
          const founderMembership = club.memberships.find(
            (/** @type {any} */ membership) => membership.isFounder,
          );
          if (
            !founderMembership ||
            founderMembership.profile.discordUserId !== interaction.user.id
          ) {
            throw new ClubError(
              "CLUB_DISSOLUTION_FORBIDDEN",
              "Somente o fundador pode dissolver o clube.",
              403,
            );
          }
          await interaction.editReply(buildDissolveConfirmationPayload(club));
          return;
        }

        if (subcommand === "sair") {
          await interaction.editReply(buildLeaveConfirmationPayload(club));
          return;
        }

        if (subcommand === "remover") {
          const target = interaction.options.getUser("jogador", true);
          const reason = interaction.options.getString("motivo", true);
          const removalCase = await clubService.proposeBoardRemoval({
            clubId: club.id,
            proposerDiscordUserId: interaction.user.id,
            targetDiscordUserId: target.id,
            reason,
          });
          await interaction.editReply({
            content: trilingualBlock(
              "✅ Removal vote opened in the club channel.",
              "✅ Votação de remoção aberta no canal do clube.",
              "✅ Votación de remoción abierta en el canal del club.",
            ),
            embeds: [],
            components: [],
          });
          const { channel } = await fetchClubTextChannel(club.id);
          if (channel) {
            await channel
              .send(buildBoardRemovalPanelPayload(removalCase, `<@${target.id}>`))
              .catch(() => null);
          }
          return;
        }

        if (subcommand === "substituir-diretor") {
          const nominee = interaction.options.getUser("substituto", true);
          const currentDirector = interaction.options.getUser("diretor", false);
          const leadershipCase = currentDirector
            ? await clubService.proposeDirectorSubstitution({
                clubId: club.id,
                founderDiscordUserId: interaction.user.id,
                currentDirectorDiscordUserId: currentDirector.id,
                nomineeDiscordUserId: nominee.id,
              })
            : await (async () => {
                const pending = await clubService.findPendingLeadershipCase(
                  club.id,
                  "DIRECTOR_SUBSTITUTION",
                  { mandatory: true },
                );
                if (!pending) {
                  throw new ClubError(
                    "CLUB_LEADERSHIP_CASE_NOT_FOUND",
                    "Não há vaga aberta na Diretoria para preencher.",
                    404,
                  );
                }
                return clubService.nominateForDirectorVacancy({
                  caseId: pending.id,
                  founderDiscordUserId: interaction.user.id,
                  nomineeDiscordUserId: nominee.id,
                });
              })();
          await interaction.editReply({
            content: trilingualBlock(
              "✅ Invitation sent to the Board nominee.",
              "✅ Convite enviado ao indicado para a Diretoria.",
              "✅ Invitación enviada al nominado para la Directiva.",
            ),
            embeds: [],
            components: [],
          });
          await sendLeadershipInvite(leadershipCase, club, nominee.id);
          return;
        }

        if (subcommand === "indicar-sucessor") {
          const nominee = interaction.options.getUser("sucessor", true);
          const pending = await clubService.findPendingLeadershipCase(club.id, "FOUNDER_SUCCESSION");
          if (!pending) {
            throw new ClubError(
              "CLUB_LEADERSHIP_CASE_NOT_FOUND",
              "Não há sucessão de fundador pendente neste clube.",
              404,
            );
          }
          const updated = await clubService.proposeFounderSuccessionNominee({
            caseId: pending.id,
            directorDiscordUserId: interaction.user.id,
            nomineeDiscordUserId: nominee.id,
          });
          const reachedConsensusNow = !pending.nomineeProfileId && Boolean(updated.nomineeProfileId);
          await interaction.editReply({
            content: reachedConsensusNow
              ? trilingualBlock(
                  "✅ Nomination recorded. Both directors agreed — invitation sent to the nominee.",
                  "✅ Indicação registrada. Os dois diretores concordaram — convite enviado ao indicado.",
                  "✅ Nominación registrada. Los dos directores coincidieron — invitación enviada al nominado.",
                )
              : trilingualBlock(
                  "✅ Nomination recorded. Waiting for the other director's agreement.",
                  "✅ Indicação registrada. Aguardando a concordância do outro diretor.",
                  "✅ Nominación registrada. Esperando la coincidencia del otro director.",
                ),
            embeds: [],
            components: [],
          });
          if (reachedConsensusNow) {
            await sendLeadershipInvite(updated, club, nominee.id);
          }
          return;
        }

        if (subcommand === "transferir-fundacao") {
          const nominee = interaction.options.getUser("novo-fundador", true);
          const updatedClub = await clubService.transferFounder({
            clubId: club.id,
            actorDiscordUserId: interaction.user.id,
            nomineeDiscordUserId: nominee.id,
          });
          const actorMembership = /** @type {any[]} */ (updatedClub.memberships).find(
            (/** @type {any} */ membership) => membership.profile?.discordUserId === interaction.user.id,
          );
          const founderRoleIds = config.founderRoleId ? [config.founderRoleId] : [];
          const boardRoleIds = config.boardRoleId ? [config.boardRoleId] : [];
          const actorKeepsBoardSeat = actorMembership?.isDirector ?? true;
          await syncLeadershipRoles({
            grant: { discordUserId: nominee.id, roleIds: [...founderRoleIds, ...boardRoleIds] },
            revoke: {
              discordUserId: interaction.user.id,
              roleIds: actorKeepsBoardSeat ? founderRoleIds : [...founderRoleIds, ...boardRoleIds],
            },
          });
          await interaction.editReply({
            content: trilingualBlock(
              "✅ Foundation transferred successfully.",
              "✅ Fundação transferida com sucesso.",
              "✅ Fundación transferida con éxito.",
            ),
            embeds: [],
            components: [],
          });
          await announceLeadershipChange("founder", {
            clubId: club.id,
            nomineeDiscordUserId: nominee.id,
          });
          await notifyClubOfFounderTransfer(updatedClub, interaction.user.id, nominee.id);
          return;
        }

        await replyPrivate(
          interaction,
          trilingualBlock(
            "This command belongs to an earlier version. Wait a few seconds and use the latest command.",
            "Este comando pertence a uma versão anterior. Aguarde alguns segundos e use o comando mais recente.",
            "Este comando pertenece a una versión anterior. Espera unos segundos y usa el comando más reciente.",
          ),
        );
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(DISSOLVE_CONFIRM_PREFIX)) {
        const clubId = customRequestId(interaction.customId, DISSOLVE_CONFIRM_PREFIX);
        const club = await clubService.beginDissolution({
          clubId,
          actorDiscordUserId: interaction.user.id,
        });
        await interaction.editReply({
          content: trilingualBlock(
            "✅ Dissolution started. The club's resources will be removed shortly.",
            "✅ Dissolução iniciada. Os recursos do clube serão removidos em instantes.",
            "✅ Disolución iniciada. Los recursos del club se eliminarán en instantes.",
          ),
          embeds: [],
          components: [],
        });
        if (club.discordTextChannelId) {
          const channel = await client.channels.fetch(club.discordTextChannelId).catch(() => null);
          if (channel?.isTextBased() && "send" in channel) {
            await channel
              .send({
                embeds: trilingualEmbeds({
                  color: 0xfa5252,
                  title: [
                    "🗑️ Dissolution in progress",
                    "🗑️ Dissolução em andamento",
                    "🗑️ Disolución en curso",
                  ],
                  description: [
                    "The founder confirmed this club's dissolution. The role and channels will be removed shortly.",
                    "O fundador confirmou a dissolução deste clube. Cargos e canais serão removidos em instantes.",
                    "El fundador confirmó la disolución de este club. Roles y canales serán eliminados en instantes.",
                  ],
                  timestamp: new Date(),
                }),
                allowedMentions: { parse: [] },
              })
              .catch(() => null);
          }
        }
        await enqueueDissolution(club);
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(DISSOLVE_CANCEL_PREFIX)) {
        await interaction.editReply({
          content: trilingualBlock(
            "Operation cancelled. No changes were made.",
            "Operação cancelada. Nenhuma alteração foi feita.",
            "Operación cancelada. No se realizó ningún cambio.",
          ),
          embeds: [],
          components: [],
        });
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(LEAVE_CONFIRM_PREFIX)) {
        const clubId = customRequestId(interaction.customId, LEAVE_CONFIRM_PREFIX);
        const leftClub = await clubService.leaveClub({ clubId, actorDiscordUserId: interaction.user.id });
        // Só um membro comum consegue sair pelo botão (fundador/diretor são bloqueados no serviço),
        // então basta retirar o cargo colorido do clube de quem saiu.
        await stripClubRoles(interaction.user.id, leftClub?.discordRoleId);
        await interaction.editReply({
          content: trilingualBlock("✅ You left the club.", "✅ Você saiu do clube.", "✅ Saliste del club."),
          embeds: [],
          components: [],
        });
        const { channel } = await fetchClubTextChannel(clubId);
        if (channel) {
          await channel
            .send({
              embeds: trilingualEmbeds({
                color: 0xf08c00,
                title: ["🚪 A member left", "🚪 Um integrante saiu", "🚪 Un integrante salió"],
                description: [
                  `<@${interaction.user.id}> left the club.`,
                  `<@${interaction.user.id}> saiu do clube.`,
                  `<@${interaction.user.id}> salió del club.`,
                ],
                timestamp: new Date(),
              }),
              allowedMentions: { users: [interaction.user.id] },
            })
            .catch(() => null);
        }
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(LEAVE_CANCEL_PREFIX)) {
        await interaction.editReply({
          content: trilingualBlock(
            "Operation cancelled. No changes were made.",
            "Operação cancelada. Nenhuma alteração foi feita.",
            "Operación cancelada. No se realizó ningún cambio.",
          ),
          embeds: [],
          components: [],
        });
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(BOARD_VOTE_PREFIX)) {
        const remainder = customRequestId(interaction.customId, BOARD_VOTE_PREFIX);
        const separatorIndex = remainder.indexOf(":");
        if (separatorIndex === -1) {
          throw new ClubError("INVALID_CLUB_REQUEST", "Identificador da votação inválido.");
        }
        const decision = remainder.slice(0, separatorIndex);
        const caseId = remainder.slice(separatorIndex + 1);
        if (decision !== "REMOVE" && decision !== "KEEP") {
          throw new ClubError("INVALID_CLUB_REQUEST", "Identificador da votação inválido.");
        }
        const removalCase = await clubService.castBoardRemovalVote({
          caseId,
          voterDiscordUserId: interaction.user.id,
          decision,
        });
        await interaction.editReply({
          content: trilingualBlock(
            "✅ Your vote was recorded.",
            "✅ Seu voto foi registrado.",
            "✅ Tu voto fue registrado.",
          ),
          embeds: [],
          components: [],
        });
        if (removalCase.status !== "PENDING") {
          // Remoção aprovada: retira o cargo colorido do clube de quem foi removido (a Diretoria só
          // pode remover membro comum, então não há cargo de liderança a mexer aqui).
          if (removalCase.status === "APPROVED") {
            const removedDiscordUserId = removalCase.target?.profile?.discordUserId;
            const removedFromClub = await clubService.getClub(removalCase.clubId).catch(() => null);
            await stripClubRoles(removedDiscordUserId, removedFromClub?.discordRoleId);
          }
          await announceBoardVoteResult(removalCase);
          if (interaction.message) {
            await interaction.message.edit({ components: [] }).catch(() => null);
          }
        }
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(LEADERSHIP_ACCEPT_PREFIX)) {
        const caseId = customRequestId(interaction.customId, LEADERSHIP_ACCEPT_PREFIX);
        const pendingCase = await clubService.getLeadershipCase(caseId);
        if (!pendingCase) {
          throw new ClubError("CLUB_LEADERSHIP_CASE_NOT_FOUND", "Solicitação não encontrada.", 404);
        }
        if (pendingCase.type === "FOUNDER_SUCCESSION") {
          await clubService.acceptFounderSuccession({
            caseId,
            nomineeDiscordUserId: interaction.user.id,
          });
          // O antigo fundador já saiu do servidor (RF-DIS-008) — só há cargo a conceder, nada a
          // retirar (o Discord já removeu os cargos dele automaticamente ao sair).
          const founderRoleIds = [config.founderRoleId, config.boardRoleId].filter(
            /** @returns {value is string} */ (value) => Boolean(value),
          );
          await syncLeadershipRoles({
            grant: { discordUserId: interaction.user.id, roleIds: founderRoleIds },
          });
          await interaction.editReply({
            content: trilingualBlock(
              "✅ You're now the club's founder.",
              "✅ Você agora é o(a) fundador(a) do clube.",
              "✅ Ahora eres el/la fundador/a del club.",
            ),
            embeds: [],
            components: [],
          });
          await announceLeadershipChange("founder", {
            clubId: pendingCase.clubId,
            nomineeDiscordUserId: interaction.user.id,
          });
        } else {
          await clubService.acceptDirectorSubstitution({
            caseId,
            nomineeDiscordUserId: interaction.user.id,
          });
          const club = await clubService.getClub(pendingCase.clubId);
          const outgoing = club?.memberships.find(
            (/** @type {any} */ membership) => membership.profileId === pendingCase.outgoingProfileId,
          );
          const outgoingDiscordUserId = outgoing?.profile?.discordUserId ?? null;
          const boardRoleIds = config.boardRoleId ? [config.boardRoleId] : [];
          await syncLeadershipRoles({
            grant: { discordUserId: interaction.user.id, roleIds: boardRoleIds },
            revoke: outgoingDiscordUserId
              ? { discordUserId: outgoingDiscordUserId, roleIds: boardRoleIds }
              : undefined,
          });
          await interaction.editReply({
            content: trilingualBlock(
              "✅ You're now part of the Board.",
              "✅ Você agora faz parte da Diretoria.",
              "✅ Ahora formas parte de la Directiva.",
            ),
            embeds: [],
            components: [],
          });
          await announceLeadershipChange("director", {
            clubId: pendingCase.clubId,
            nomineeDiscordUserId: interaction.user.id,
            outgoingDiscordUserId,
          });
        }
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(LEADERSHIP_DECLINE_PREFIX)) {
        const caseId = customRequestId(interaction.customId, LEADERSHIP_DECLINE_PREFIX);
        const pendingCase = await clubService.getLeadershipCase(caseId);
        if (!pendingCase) {
          throw new ClubError("CLUB_LEADERSHIP_CASE_NOT_FOUND", "Solicitação não encontrada.", 404);
        }
        if (pendingCase.type === "FOUNDER_SUCCESSION") {
          await clubService.declineFounderSuccessionNominee({
            caseId,
            nomineeDiscordUserId: interaction.user.id,
          });
        } else {
          await clubService.declineDirectorSubstitution({
            caseId,
            nomineeDiscordUserId: interaction.user.id,
          });
        }
        await interaction.editReply({
          content: trilingualBlock(
            "Decline recorded. Whoever proposed it can nominate someone else.",
            "Recusa registrada. Quem propôs pode indicar outro nome.",
            "Rechazo registrado. Quien propuso puede nominar a otra persona.",
          ),
          embeds: [],
          components: [],
        });
        return;
      }

      await replyPrivate(
        interaction,
        trilingualBlock(
          "This button belongs to an earlier version. Start again with /criar-clube in the club-creation channel.",
          "Este botão pertence a uma versão anterior. Comece de novo com /criar-clube no canal club-creation.",
          "Este botón pertenece a una versión anterior. Empieza de nuevo con /criar-clube en el canal club-creation.",
        ),
      );
    } catch (error) {
      if (!(error instanceof ClubError)) {
        logger.error(
          { discordError: discordErrorDetails(error), interactionId: interaction.id },
          "Erro ao responder uma interação de clubes.",
        );
      }
      await respondToInteractionSafely({
        interaction,
        payload: { content: clubErrorMessage(error, { isAdminAction }), components: [] },
        logger,
        context: "clubes",
      });
    } finally {
      releaseInteraction?.();
    }
  }

  const onInteractionCreate = protectDiscordEvent(handleInteraction, {
    logger,
    eventName: "clubes:interactionCreate",
  });
  const onGuildMemberRemove = protectDiscordEvent(handleMemberRemove, {
    logger,
    eventName: "clubes:guildMemberRemove",
  });

  return Object.freeze({
    async start() {
      await assertDiscordSetup();
      await registerClubCommands(guild);
      await enqueueRecovery();
      client.on(Events.InteractionCreate, onInteractionCreate);
      client.on(Events.GuildMemberRemove, onGuildMemberRemove);
      const interval = setInterval(() => void enqueueRecovery(), 30_000);
      interval.unref();
      return () => {
        clearInterval(interval);
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
        interactionGate.clear();
        client.off(Events.InteractionCreate, onInteractionCreate);
        client.off(Events.GuildMemberRemove, onGuildMemberRemove);
      };
    },
  });
}
