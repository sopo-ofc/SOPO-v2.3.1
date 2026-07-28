import { ClubError } from "@sopo/core";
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
  StringSelectMenuBuilder,
} from "discord.js";
import { discordErrorDetails } from "./error-details.js";
import {
  createInteractionGate,
  protectDiscordEvent,
  respondToInteractionSafely,
} from "./interaction-safety.js";
import { trilingualEmbeds } from "./trilingual-embeds.js";

const HIRING_PREFIX = "sopo:hiring:";
const CLUB_SELECT_PREFIX = `${HIRING_PREFIX}club:`;
const POSITION_SELECT_PREFIX = `${HIRING_PREFIX}position:`;
const VOTE_APPROVE_PREFIX = `${HIRING_PREFIX}vote-approve:`;
const VOTE_REJECT_PREFIX = `${HIRING_PREFIX}vote-reject:`;
const SIGN_PREFIX = `${HIRING_PREFIX}sign:`;
const CANCEL_PREFIX = `${HIRING_PREFIX}cancel:`;
// Item 4 (2.0.0): cancelar a candidatura AINDA no passo de escolher clube/posição, apagando o
// tópico. É diferente do CANCEL_PREFIX, que cancela um CONTRATO já emitido por um clube.
const ABORT_PREFIX = `${HIRING_PREFIX}abort:`;
// Comando de barra dedicado à candidatura de contratação (1.15.19). Antes a candidatura começava
// por um post no fórum de contratação; agora o jogador usa `/entrar-clube` no canal de texto e o
// bot abre um tópico privado para conduzir a escolha de clube e posição. O fórum segue como reserva.
const JOIN_CLUB_COMMAND_NAME = "entrar-clube";

/** @param {import("discord.js").Guild} guild */
async function registerHiringCommands(guild) {
  const definition = new SlashCommandBuilder()
    .setName(JOIN_CLUB_COMMAND_NAME)
    .setNameLocalizations({ "en-US": "join-club", "pt-BR": "entrar-clube", "es-ES": "unirse-club" })
    .setDescription("Candidata-se para entrar em um clube (abre um tópico guiado)")
    .setDescriptionLocalizations({
      "en-US": "Apply to join a club (opens a guided thread)",
      "pt-BR": "Candidata-se para entrar em um clube (abre um tópico guiado)",
      "es-ES": "Postúlate para unirte a un club (abre un hilo guiado)",
    })
    .toJSON();
  const existingCommands = await guild.commands.fetch();
  const existing = existingCommands.find((command) => command.name === definition.name);
  if (existing) {
    await guild.commands.edit(existing.id, definition);
  } else {
    await guild.commands.create(definition);
  }
}

const POSITION_LABELS = /** @type {const} */ ({
  GOALKEEPER: { en: "Goalkeeper", pt: "Goleiro", es: "Portero" },
  DEFENDER: { en: "Defender", pt: "Defensor", es: "Defensor" },
  MIDFIELDER: { en: "Midfielder", pt: "Meio-campista", es: "Mediocampista" },
  FORWARD: { en: "Forward", pt: "Atacante", es: "Delantero" },
});

/**
 * Um post no fórum `ENTRE PARA UM CLUBE` só inicia uma candidatura com um destes títulos exatos
 * (aparado e sem diferenciar maiúsculas/minúsculas). Segue o mesmo precedente já usado na criação
 * de clube: a especificação só lista os gatilhos em português e espanhol, e o próprio projeto já
 * havia acrescentado um gatilho extra em inglês (`/create-club`) além do que a RF-CRI original
 * exigia — por isso `/join-club` é aceito aqui também, além de `/entrar-clube` e `/unirse-club`.
 * @param {string} title
 */
export function isHiringCandidacyTitle(title) {
  const normalized = title.trim().toLocaleLowerCase("pt-BR");
  return ["/entrar-clube", "/join-club", "/unirse-club"].includes(normalized);
}

// Só em inglês a partir da 1.15.20 (chrome de uma linha: placeholder, título de embed); o texto
// instrutivo segue trilíngue empilhado via `trilingualBlock`. Assinatura mantida.
function trilingualTitle(english, _portuguese, _spanish) {
  return english;
}

function trilingualBlock(english, portuguese, spanish) {
  return `🇺🇸 ${english}\n\n🇧🇷 ${portuguese}\n\n🇪🇸 ${spanish}`;
}

/**
 * Traduz um erro de contratação para exibição trilíngue. Diferente do painel administrativo de
 * aprovação de CLUBES (a única tela sempre em inglês do projeto), o painel de diretores de
 * contratação é um espaço de jogadores/liderança de clube — não uma tela de administração do
 * servidor — então continua trilíngue como o restante do módulo.
 * @param {unknown} error
 */
function hiringErrorMessage(error) {
  if (!(error instanceof ClubError)) {
    return trilingualBlock(
      "Unable to complete the operation. Please try again.",
      "Não foi possível concluir a operação. Tente novamente.",
      "No fue posible completar la operación. Inténtalo de nuevo.",
    );
  }
  const spanishByCode = /** @type {Record<string, string>} */ ({
    PLAYER_PROFILE_REQUIRED: "Crea tu perfil de jugador antes de postularte a un club.",
    HIRING_CANDIDACY_ALREADY_ACTIVE: "Ya tienes una candidatura en curso.",
    HIRING_CANDIDACY_NOT_FOUND: "Candidatura no encontrada.",
    INVALID_HIRING_CANDIDACY_STATE: "Esta etapa ya terminó o todavía no está disponible.",
    CLUB_NOT_FOUND: "Club no encontrado o inactivo.",
    HIRING_SAME_CLUB: "Ya perteneces a este club.",
    HIRING_VOTE_FORBIDDEN: "Solo los directores del club de destino pueden votar.",
    HIRING_ALREADY_VOTED: "Este director ya votó.",
    HIRING_SIGNATURE_EXPIRED: "El plazo de 24 horas para firmar el contrato expiró.",
    HIRING_FOUNDER_SUCCESSION_PENDING:
      "Indica un sucesor en el club de origen (/clube indicar-sucessor) antes de firmar.",
    HIRING_DIRECTOR_SUBSTITUTION_PENDING:
      "Pide al fundador del club de origen que te sustituya (/clube substituir-diretor) antes de firmar.",
    HIRING_CLUB_REQUIRED: "Ningún club de destino fue seleccionado.",
    CLUB_FULL: "El club alcanzó el límite de 15 miembros.",
    INVALID_INPUT: "Entrada inválida.",
  });
  const englishByCode = /** @type {Record<string, string>} */ ({
    PLAYER_PROFILE_REQUIRED: "Create your player profile before applying to a club.",
    HIRING_CANDIDACY_ALREADY_ACTIVE: "You already have a candidacy in progress.",
    HIRING_CANDIDACY_NOT_FOUND: "Candidacy not found.",
    INVALID_HIRING_CANDIDACY_STATE: "This step has already ended or isn't available yet.",
    CLUB_NOT_FOUND: "Club not found or inactive.",
    HIRING_SAME_CLUB: "You already belong to this club.",
    HIRING_VOTE_FORBIDDEN: "Only directors of the destination club can vote.",
    HIRING_ALREADY_VOTED: "This director has already voted.",
    HIRING_SIGNATURE_EXPIRED: "The 24-hour window to sign the contract expired.",
    HIRING_FOUNDER_SUCCESSION_PENDING:
      "Nominate a successor at the origin club (/clube indicar-sucessor) before signing.",
    HIRING_DIRECTOR_SUBSTITUTION_PENDING:
      "Ask the origin club's founder to replace you (/clube substituir-diretor) before signing.",
    HIRING_CLUB_REQUIRED: "No destination club was selected.",
    CLUB_FULL: "The club reached the 15-member limit.",
    INVALID_INPUT: "Invalid input.",
  });
  const english = englishByCode[error.code] ?? error.message;
  const spanish = spanishByCode[error.code] ?? error.message;
  return trilingualBlock(english, error.message, spanish);
}

/** @param {string} customId @param {string} prefix */
function customCandidacyId(customId, prefix) {
  const value = customId.slice(prefix.length);
  if (!value || value.length > 64) {
    throw new ClubError("INVALID_INPUT", "Identificador de candidatura inválido.");
  }
  return value;
}

/**
 * @param {Array<{ id: string, name: string | null }>} clubs
 * @param {string} candidacyId
 */
export function buildClubSelectPayload(clubs, candidacyId) {
  const options = clubs.slice(0, 25).map((club) => ({
    label: club.name ?? club.id,
    value: club.id,
  }));
  return {
    embeds: trilingualEmbeds({
      color: 0x2986cc,
      title: ["Choose your club", "Escolha seu clube", "Elige tu club"],
      description: [
        "Select the club you'd like to join.",
        "Selecione o clube que você deseja integrar.",
        "Selecciona el club al que deseas unirte.",
      ],
    }),
    components: [
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`${CLUB_SELECT_PREFIX}${candidacyId}`)
          .setPlaceholder(trilingualTitle("Club", "Clube", "Club"))
          .addOptions(options),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${ABORT_PREFIX}${candidacyId}`)
          .setLabel(trilingualCompactLabel("Cancel", "Cancelar", "Cancelar"))
          .setStyle(ButtonStyle.Danger),
      ),
    ],
  };
}

/** @param {string} candidacyId */
export function buildPositionSelectPayload(candidacyId) {
  const options = Object.entries(POSITION_LABELS).map(([value, label]) => ({
    label: `${label.en} / ${label.pt} / ${label.es}`,
    value,
  }));
  return {
    embeds: trilingualEmbeds({
      color: 0x2986cc,
      title: ["Choose your position", "Escolha sua posição", "Elige tu posición"],
      description: [
        "Select the position you want to play in this club.",
        "Selecione a posição que você deseja jogar neste clube.",
        "Selecciona la posición en la que quieres jugar en este club.",
      ],
    }),
    components: [
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`${POSITION_SELECT_PREFIX}${candidacyId}`)
          .setPlaceholder(trilingualTitle("Position", "Posição", "Posición"))
          .addOptions(options),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${ABORT_PREFIX}${candidacyId}`)
          .setLabel(trilingualCompactLabel("Cancel", "Cancelar", "Cancelar"))
          .setStyle(ButtonStyle.Danger),
      ),
    ],
  };
}

/**
 * @param {any} candidacy
 * @param {{ threadUrl: string }} options
 */
export function buildDirectorPanelPayload(candidacy, { threadUrl }) {
  const approveCount = candidacy.votes?.filter((vote) => vote.decision === "APPROVE").length ?? 0;
  const rejectCount = candidacy.votes?.filter((vote) => vote.decision === "REJECT").length ?? 0;
  const positionLabel = candidacy.position ? POSITION_LABELS[candidacy.position] : null;
  return {
    embeds: trilingualEmbeds({
      color: 0xffa94d,
      title: ["Hiring candidacy", "Candidatura de contratação", "Candidatura de contratación"],
      description: [
        `Candidate: <@${candidacy.candidateProfile?.discordUserId}>\nPosition: ${
          positionLabel?.en ?? "-"
        }\nOriginal post: ${threadUrl}\nVotes: ✅ ${approveCount} • ❌ ${rejectCount}`,
        `Candidato: <@${candidacy.candidateProfile?.discordUserId}>\nPosição: ${
          positionLabel?.pt ?? "-"
        }\nPost original: ${threadUrl}\nVotos: ✅ ${approveCount} • ❌ ${rejectCount}`,
        `Candidato: <@${candidacy.candidateProfile?.discordUserId}>\nPosición: ${
          positionLabel?.es ?? "-"
        }\nPost original: ${threadUrl}\nVotos: ✅ ${approveCount} • ❌ ${rejectCount}`,
      ],
    }),
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${VOTE_APPROVE_PREFIX}${candidacy.id}`)
          .setLabel(trilingualCompactLabel("Approve", "Aprovar", "Aprobar"))
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`${VOTE_REJECT_PREFIX}${candidacy.id}`)
          .setLabel(trilingualCompactLabel("Reject", "Reprovar", "Reprobar"))
          .setStyle(ButtonStyle.Danger),
      ),
    ],
  };
}

function trilingualCompactLabel(english, _portuguese, _spanish) {
  // Botões só em inglês a partir da 1.15.20 (pedido: todos os botões em inglês). Assinatura mantida.
  return english.slice(0, 80);
}

/** @param {string} candidacyId */
export function buildSignContractPayload(candidacyId) {
  return {
    embeds: trilingualEmbeds({
      color: 0x40c057,
      title: ["Candidacy approved", "Candidatura aprovada", "Candidatura aprobada"],
      description: [
        "You have 24 hours to sign or cancel this contract.",
        "Você tem 24 horas para assinar ou cancelar este contrato.",
        "Tienes 24 horas para firmar o cancelar este contrato.",
      ],
    }),
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${SIGN_PREFIX}${candidacyId}`)
          .setLabel(trilingualCompactLabel("Sign", "Assinar", "Firmar"))
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`${CANCEL_PREFIX}${candidacyId}`)
          .setLabel(trilingualCompactLabel("Cancel", "Cancelar", "Cancelar"))
          .setStyle(ButtonStyle.Danger),
      ),
    ],
  };
}

/**
 * Controlador do fluxo de contratação/transferência (RF-CON). Segue a mesma estrutura de
 * `createClubController` em `clubs.js`: `start()` registra os ouvintes e devolve a função de
 * parada; `ThreadCreate` no fórum de candidatura, e um único ouvinte de `InteractionCreate` para
 * os selects e botões, cada interação isolada por `createInteractionGate`.
 * @param {{
 *   client: import("discord.js").Client,
 *   guild: import("discord.js").Guild,
 *   config: { candidacyForumIds?: string[], hiringChannelId?: string, boardRoleId?: string },
 *   clubService: ReturnType<typeof import("@sopo/core").createClubService>,
 *   hiringService: ReturnType<typeof import("@sopo/core").createHiringService>,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} dependencies
 */
export function createHiringController({ client, guild, config, clubService, hiringService, logger }) {
  const interactionGate = createInteractionGate();
  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const timers = new Set();
  // Conjunto dos fóruns de candidatura vigiados (um por idioma, RF-CON-001). Uma candidatura só
  // começa quando um post é aberto em algum destes fóruns.
  const candidacyForumIds = new Set(config.candidacyForumIds ?? []);

  async function assertDiscordSetup() {
    // O canal CONTRATAÇÃO (club-signings) é onde `/entrar-clube` abre o tópico da candidatura e
    // onde nascem as threads privadas de votação dos diretores — é o único recurso obrigatório.
    if (!config.hiringChannelId) {
      throw new Error("Canal de contratação (CONTRATAÇÃO) não configurado.");
    }
    // Fóruns de candidatura por idioma são só RESERVA de entrada (o fluxo oficial é `/entrar-clube`).
    // Configurado mas apagado / inválido = só um AVISO, nunca derruba o bot (2.0.0).
    for (const forumId of candidacyForumIds) {
      const forum = await client.channels.fetch(forumId).catch(() => null);
      if (!forum || forum.type !== ChannelType.GuildForum) {
        logger.warn(
          { forumId },
          "Fórum de candidatura (reserva) ausente ou inválido — ignorando. Se você o apagou, pode remover DISCORD_CLUB_CANDIDACY_FORUM_EN_ID / DISCORD_CLUB_CANDIDACY_FORUM_ES_BR_ID do ambiente.",
        );
      }
    }
    const hiringChannel = await client.channels.fetch(config.hiringChannelId).catch(() => null);
    if (!hiringChannel || hiringChannel.type !== ChannelType.GuildText) {
      throw new Error("DISCORD_CLUB_SIGNINGS_CHANNEL_ID precisa apontar para um canal de texto.");
    }
    const botMember = guild.members.me ?? (await guild.members.fetchMe());
    const hiringPermissions = hiringChannel.permissionsFor(botMember);
    if (
      !hiringPermissions?.has(PermissionFlagsBits.ViewChannel) ||
      !hiringPermissions.has(PermissionFlagsBits.CreatePrivateThreads) ||
      !hiringPermissions.has(PermissionFlagsBits.SendMessagesInThreads) ||
      !hiringPermissions.has(PermissionFlagsBits.ManageThreads)
    ) {
      throw new Error(
        "O bot precisa de View Channel, Create Private Threads, Send Messages in Threads e " +
          "Manage Threads no canal CONTRATAÇÃO.",
      );
    }
    if (!config.boardRoleId) {
      throw new Error("Cargo DIRETORIA não configurado para o módulo de contratação.");
    }
    const boardRole = await guild.roles.fetch(config.boardRoleId).catch(() => null);
    if (!boardRole) throw new Error("O cargo DIRETORIA não foi encontrado.");
  }

  /** @param {string} threadId @param {number} delayMs */
  function scheduleThreadDeletion(threadId, delayMs) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      void (async () => {
        const thread = await client.channels.fetch(threadId).catch(() => null);
        if (thread && "delete" in thread) await thread.delete().catch(() => undefined);
      })();
    }, delayMs);
    timers.add(timer);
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

  /**
   * Cria a thread privada dentro do canal CONTRATAÇÃO e adiciona SOMENTE quem possuir os dois
   * cargos SIMULTANEAMENTE: o cargo global DIRETORIA e o cargo específico do clube de destino
   * (RF-CON-003). A checagem é feita cargo a cargo no membro do Discord no momento da criação —
   * não basta o registro do banco marcar `isDirector`, o cargo do Discord tem que estar
   * realmente presente nos dois casos ao mesmo tempo.
   * @param {any} candidacy
   */
  async function createPrivatePanelThread(candidacy) {
    if (!config.hiringChannelId) throw new Error("Canal de contratação não configurado.");
    const channel = await client.channels.fetch(config.hiringChannelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildText) {
      throw new Error("DISCORD_CLUB_SIGNINGS_CHANNEL_ID precisa apontar para um canal de texto.");
    }
    const destinationClub = candidacy.destinationClub;
    const thread = await channel.threads.create({
      name: `contratacao-${candidacy.id.slice(0, 8)}`,
      type: ChannelType.PrivateThread,
      invitable: false,
      reason: "SOPO: painel privado de contratação (RF-CON-003)",
    });

    const eligibleDirectorIds = [];
    if (config.boardRoleId && destinationClub?.discordRoleId) {
      const directorProfiles =
        destinationClub.memberships?.filter((membership) => membership.isDirector) ?? [];
      for (const membership of directorProfiles) {
        const discordUserId = membership.profile?.discordUserId;
        if (!discordUserId) continue;
        const member = await guild.members.fetch(discordUserId).catch(() => null);
        const hasBoardRole = Boolean(member?.roles.cache.has(config.boardRoleId));
        const hasClubRole = Boolean(member?.roles.cache.has(destinationClub.discordRoleId));
        if (hasBoardRole && hasClubRole) eligibleDirectorIds.push(discordUserId);
      }
    }
    for (const discordUserId of eligibleDirectorIds) {
      await thread.members.add(discordUserId).catch((error) => {
        logger.warn(
          { discordError: discordErrorDetails(error), discordUserId },
          "Falha ao adicionar um diretor à thread privada de contratação.",
        );
      });
    }
    return thread;
  }

  /** @param {import("discord.js").ThreadChannel} thread */
  async function handleThreadCreate(thread) {
    if (thread.guildId !== guild.id || !candidacyForumIds.has(thread.parentId ?? "")) return;
    try {
      if (!isHiringCandidacyTitle(thread.name)) {
        await thread.send({
          embeds: trilingualEmbeds({
            color: 0xfa5252,
            title: ["Invalid title", "Título inválido", "Título inválido"],
            description: [
              "Use exactly `/join-club`, `/entrar-clube`, or `/unirse-club` in the post title.",
              "Use exatamente `/join-club`, `/entrar-clube` ou `/unirse-club` no título do post.",
              "Usa exactamente `/join-club`, `/entrar-clube` o `/unirse-club` en el título del post.",
            ],
          }),
        });
        scheduleThreadDeletion(thread.id, 15_000);
        return;
      }

      const candidacy = await hiringService.beginCandidacy({
        guildId: guild.id,
        threadId: thread.id,
        candidateDiscordUserId: thread.ownerId,
        idempotencyKey: thread.id,
      });

      const clubs = await clubService.listClubs();
      const eligibleClubs = clubs.filter((club) => club.id !== candidacy.originClubId);
      await thread.send(
        buildClubSelectPayload(
          eligibleClubs.map((club) => ({ id: club.id, name: club.name })),
          candidacy.id,
        ),
      );
    } catch (error) {
      logger.warn(
        { discordError: discordErrorDetails(error), threadId: thread.id },
        "Falha ao iniciar uma candidatura de contratação.",
      );
      await thread
        .send({ content: hiringErrorMessage(error) })
        .catch(() => undefined);
      scheduleThreadDeletion(thread.id, 15_000);
    }
  }

  /** @param {import("discord.js").Interaction} interaction */
  async function handleInteraction(interaction) {
    const isHiringCommand =
      interaction.isChatInputCommand() && interaction.commandName === JOIN_CLUB_COMMAND_NAME;
    const isHiringComponent =
      (interaction.isButton() || interaction.isStringSelectMenu()) &&
      "customId" in interaction &&
      interaction.customId.startsWith(HIRING_PREFIX);
    if (!isHiringCommand && !isHiringComponent) return;
    if (interaction.inGuild() && interaction.guildId !== guild.id) return;

    let releaseInteraction = null;
    try {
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

      if (interaction.isChatInputCommand() && interaction.commandName === JOIN_CLUB_COMMAND_NAME) {
        if (!config.hiringChannelId) {
          await replyPrivate(
            interaction,
            trilingualBlock(
              "Applying by command isn't available yet. Please try again shortly.",
              "A candidatura por comando ainda não está disponível. Tente novamente em instantes.",
              "La candidatura por comando aún no está disponible. Inténtalo de nuevo en breve.",
            ),
          );
          return;
        }
        if (interaction.channelId !== config.hiringChannelId) {
          await replyPrivate(
            interaction,
            trilingualBlock(
              `Use this command in <#${config.hiringChannelId}>.`,
              `Use este comando no canal <#${config.hiringChannelId}>.`,
              `Usa este comando en el canal <#${config.hiringChannelId}>.`,
            ),
          );
          return;
        }
        const channel = await client.channels.fetch(config.hiringChannelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildText) {
          throw new Error("O canal de contratação não está disponível.");
        }
        // Um tópico privado por candidatura: o candidato é adicionado e escolhe clube e posição ali.
        const thread = await channel.threads.create({
          name: `entrar-clube-${interaction.user.username}`.slice(0, 100),
          type: ChannelType.PrivateThread,
          invitable: false,
          reason: "SOPO: candidatura de contratação por comando (1.15.19)",
        });
        try {
          // Sem o catch aqui: se não der para inserir o candidato no tópico privado, ele ficaria
          // sem acesso a um tópico que existe — melhor remover o tópico e avisar (catch abaixo).
          await thread.members.add(interaction.user.id);
          const candidacy = await hiringService.beginCandidacy({
            guildId: guild.id,
            threadId: thread.id,
            candidateDiscordUserId: interaction.user.id,
            idempotencyKey: `discord:hiring-cmd:${thread.id}`,
          });
          const clubs = await clubService.listClubs();
          const eligibleClubs = clubs.filter((club) => club.id !== candidacy.originClubId);
          await thread.send(
            buildClubSelectPayload(
              eligibleClubs.map((club) => ({ id: club.id, name: club.name })),
              candidacy.id,
            ),
          );
        } catch (error) {
          await thread.delete("SOPO: candidatura não iniciada").catch(() => undefined);
          throw error;
        }
        await interaction.editReply({
          content: trilingualBlock(
            `✅ Your application started here: ${thread.url}`,
            `✅ Sua candidatura começou aqui: ${thread.url}`,
            `✅ Tu candidatura empezó aquí: ${thread.url}`,
          ),
          components: [],
        });
        return;
      }

      if (interaction.isStringSelectMenu() && interaction.customId.startsWith(CLUB_SELECT_PREFIX)) {
        const candidacyId = customCandidacyId(interaction.customId, CLUB_SELECT_PREFIX);
        await hiringService.selectClub({
          candidacyId,
          destinationClubId: interaction.values[0],
        });
        await interaction.editReply({
          content: trilingualBlock("Club selected.", "Clube selecionado.", "Club seleccionado."),
          components: [],
        });
        const payload = buildPositionSelectPayload(candidacyId);
        await interaction.channel?.send(payload).catch(() => undefined);
        return;
      }

      if (
        interaction.isStringSelectMenu() &&
        interaction.customId.startsWith(POSITION_SELECT_PREFIX)
      ) {
        const candidacyId = customCandidacyId(interaction.customId, POSITION_SELECT_PREFIX);
        const candidacy = await hiringService.selectPosition({
          candidacyId,
          position: interaction.values[0],
        });
        await interaction.editReply({
          content: trilingualBlock(
            "Position selected. Directors were notified.",
            "Posição selecionada. Os diretores foram avisados.",
            "Posición seleccionada. Los directores fueron avisados.",
          ),
          components: [],
        });
        const thread = await createPrivatePanelThread(candidacy);
        await hiringService.attachPrivatePanelThread({
          candidacyId,
          privatePanelThreadId: thread.id,
        });
        const sourceThread = await client.channels.fetch(candidacy.threadId).catch(() => null);
        const threadUrl =
          sourceThread && "url" in sourceThread ? sourceThread.url : `<#${candidacy.threadId}>`;
        await thread.send(buildDirectorPanelPayload(candidacy, { threadUrl }));
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(VOTE_APPROVE_PREFIX)) {
        await castVote(interaction, VOTE_APPROVE_PREFIX, "APPROVE");
        return;
      }
      if (interaction.isButton() && interaction.customId.startsWith(VOTE_REJECT_PREFIX)) {
        await castVote(interaction, VOTE_REJECT_PREFIX, "REJECT");
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(SIGN_PREFIX)) {
        const candidacyId = customCandidacyId(interaction.customId, SIGN_PREFIX);
        await hiringService.signContract({ candidacyId });
        await interaction.editReply({
          content: trilingualBlock(
            "✅ Contract signed. Welcome to the club!",
            "✅ Contrato assinado. Bem-vindo(a) ao clube!",
            "✅ Contrato firmado. ¡Bienvenido(a) al club!",
          ),
          components: [],
        });
        if (interaction.channelId) scheduleThreadDeletion(interaction.channelId, 2 * 60_000);
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(CANCEL_PREFIX)) {
        const candidacyId = customCandidacyId(interaction.customId, CANCEL_PREFIX);
        await hiringService.cancelCandidacy({
          candidacyId,
          reason: "Cancelado pelo candidato.",
        });
        await interaction.editReply({
          content: trilingualBlock("Contract cancelled.", "Contrato cancelado.", "Contrato cancelado."),
          components: [],
        });
        if (interaction.channelId) scheduleThreadDeletion(interaction.channelId, 2 * 60_000);
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(ABORT_PREFIX)) {
        const candidacyId = customCandidacyId(interaction.customId, ABORT_PREFIX);
        // Item 4: o candidato desistiu enquanto escolhia clube/posição. Cancela a candidatura (se já
        // houver estado) e remove o tópico guiado. O cancelamento é best-effort: mesmo que ainda não
        // haja candidatura persistida, o tópico é apagado do mesmo jeito.
        await hiringService
          .cancelCandidacy({ candidacyId, reason: "Cancelado pelo candidato na escolha do clube." })
          .catch(() => undefined);
        await interaction.editReply({
          content: trilingualBlock(
            "Application cancelled. This thread will be removed.",
            "Candidatura cancelada. Este tópico será removido.",
            "Candidatura cancelada. Este hilo será eliminado.",
          ),
          components: [],
        });
        if (interaction.channelId) scheduleThreadDeletion(interaction.channelId, 5_000);
        return;
      }

      await replyPrivate(
        interaction,
        trilingualBlock(
          "This button belongs to an earlier version. Start again from the join-club forum.",
          "Este botão pertence a uma versão anterior. Inicie novamente pelo fórum de entrada em clube.",
          "Este botón pertenece a una versión anterior. Empieza de nuevo desde el foro de ingreso a un club.",
        ),
      );
    } catch (error) {
      if (!(error instanceof ClubError)) {
        logger.error(
          { discordError: discordErrorDetails(error), interactionId: interaction.id },
          "Erro ao responder uma interação de contratação.",
        );
      }
      await respondToInteractionSafely({
        interaction,
        payload: { content: hiringErrorMessage(error), components: [] },
        logger,
        context: "contratacao",
      });
    } finally {
      releaseInteraction?.();
    }
  }

  /**
   * @param {import("discord.js").ButtonInteraction} interaction
   * @param {string} prefix
   * @param {"APPROVE" | "REJECT"} decision
   */
  async function castVote(interaction, prefix, decision) {
    const candidacyId = customCandidacyId(interaction.customId, prefix);
    const candidacyBefore = await hiringService.getCandidacy(candidacyId);
    if (!candidacyBefore) throw new ClubError("HIRING_CANDIDACY_NOT_FOUND", "Candidatura não encontrada.", 404);
    const directorMembership = candidacyBefore.destinationClub?.memberships?.find(
      (membership) => membership.profile?.discordUserId === interaction.user.id,
    );
    if (!directorMembership) {
      throw new ClubError(
        "HIRING_VOTE_FORBIDDEN",
        "Somente diretores do clube de destino podem votar.",
        403,
      );
    }
    const candidacy = await hiringService.castVote({
      candidacyId,
      directorProfileId: directorMembership.profileId,
      decision,
    });
    await interaction.editReply({
      content: trilingualBlock("Vote recorded.", "Voto registrado.", "Voto registrado."),
    });

    if (candidacy.status === "AWAITING_DECISION") {
      const sourceThread = await client.channels.fetch(candidacy.threadId).catch(() => null);
      const threadUrl =
        sourceThread && "url" in sourceThread ? sourceThread.url : `<#${candidacy.threadId}>`;
      await interaction.message?.edit(buildDirectorPanelPayload(candidacy, { threadUrl })).catch(
        () => undefined,
      );
      return;
    }

    await interaction.message
      ?.edit({
        embeds: interaction.message.embeds,
        components: [],
      })
      .catch(() => undefined);

    // A "Candidatura de contratação" (a thread privada do painel de diretores) cumpriu seu papel assim
    // que a votação é decidida (aprovada/reprovada). Excluímos APENAS o tópico — a contratação em si
    // segue seu fluxo normal (o candidato assina no post de origem). Deixamos alguns minutos para os
    // diretores verem o resultado antes de o tópico ser removido.
    const panelThreadId = candidacy.privatePanelThreadId ?? interaction.channelId;
    if (panelThreadId) scheduleThreadDeletion(panelThreadId, 2 * 60_000);

    const sourceThread = await client.channels.fetch(candidacy.threadId).catch(() => null);
    if (!sourceThread || !("send" in sourceThread)) return;

    if (candidacy.status === "APPROVED") {
      await sourceThread.send({
        content: `<@${candidacy.candidateProfile?.discordUserId}>`,
        ...buildSignContractPayload(candidacy.id),
      });
    } else if (candidacy.status === "REJECTED") {
      await sourceThread.send({
        content: `<@${candidacy.candidateProfile?.discordUserId}>`,
        embeds: trilingualEmbeds({
          color: 0xfa5252,
          title: ["Candidacy rejected", "Candidatura reprovada", "Candidatura reprobada"],
        }),
      });
      scheduleThreadDeletion(sourceThread.id, 2 * 60_000);
    }
  }

  /** @param {{ now: Date }} [input] */
  async function sweepExpiredSignatures() {
    try {
      const expired = await hiringService.expireSignatureWindows();
      for (const candidacy of expired) {
        const sourceThread = await client.channels.fetch(candidacy.threadId).catch(() => null);
        if (sourceThread && "send" in sourceThread) {
          await sourceThread
            .send({
              content: `<@${candidacy.candidateProfile?.discordUserId}>`,
              embeds: trilingualEmbeds({
                color: 0xfa5252,
                title: [
                  "Signature window expired",
                  "Prazo de assinatura expirado",
                  "Plazo de firma expirado",
                ],
              }),
            })
            .catch(() => undefined);
          scheduleThreadDeletion(sourceThread.id, 2 * 60_000);
        }
      }
    } catch (error) {
      logger.error(
        { discordError: discordErrorDetails(error) },
        "Falha ao expirar prazos de assinatura de contratação.",
      );
    }
  }

  const onThreadCreate = protectDiscordEvent(handleThreadCreate, {
    logger,
    eventName: "contratacao:threadCreate",
  });
  const onInteractionCreate = protectDiscordEvent(handleInteraction, {
    logger,
    eventName: "contratacao:interactionCreate",
  });

  // Cria o painel privado de votação dos diretores para candidaturas que já escolheram clube e posição
  // mas ainda não têm painel — o caso das candidaturas abertas pelo SITE (sem tópico do Discord), e
  // também recupera as do Discord cuja criação de painel tenha falhado. Reusa exatamente o mesmo
  // caminho do fluxo por interação. Best-effort e isolado por candidatura.
  async function sweepPendingPanels() {
    try {
      const pending = await hiringService.listCandidaciesAwaitingPanel();
      for (const candidacy of pending) {
        try {
          const thread = await createPrivatePanelThread(candidacy);
          await hiringService.attachPrivatePanelThread({
            candidacyId: candidacy.id,
            privatePanelThreadId: thread.id,
          });
          const sourceThread = await client.channels.fetch(candidacy.threadId).catch(() => null);
          const threadUrl =
            sourceThread && "url" in sourceThread ? sourceThread.url : "(pedido feito pelo site)";
          await thread.send(buildDirectorPanelPayload(candidacy, { threadUrl }));
        } catch (error) {
          logger.warn(
            { discordError: discordErrorDetails(error), candidacyId: candidacy.id },
            "Falha ao criar o painel de votação de uma candidatura pendente.",
          );
        }
      }
    } catch (error) {
      logger.error(
        { discordError: discordErrorDetails(error) },
        "Falha ao varrer candidaturas aguardando painel de votação.",
      );
    }
  }

  return Object.freeze({
    async start() {
      await assertDiscordSetup();
      await registerHiringCommands(guild);
      client.on(Events.ThreadCreate, onThreadCreate);
      client.on(Events.InteractionCreate, onInteractionCreate);
      const interval = setInterval(() => {
        void sweepExpiredSignatures();
        void sweepPendingPanels();
      }, 60_000);
      interval.unref();
      // Cria de imediato os painéis das candidaturas abertas pelo site que estejam pendentes.
      void sweepPendingPanels();
      return () => {
        clearInterval(interval);
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
        interactionGate.clear();
        client.off(Events.ThreadCreate, onThreadCreate);
        client.off(Events.InteractionCreate, onInteractionCreate);
      };
    },
  });
}
