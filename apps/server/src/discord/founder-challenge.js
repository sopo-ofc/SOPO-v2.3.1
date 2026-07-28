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

// Desafios amistosos entre clubes (RF-DES, 2.0.0): no canal exclusivo dos fundadores, um fundador
// abre um desafio — mirando um clube ou aberto a uma liga — outro clube aceita, jogam e o placar é
// confirmado pelos dois lados. O resultado entra no histórico de partidas dos dois clubes (site).
// Painéis e botões em INGLÊS (mesmo padrão dos outros painéis do Discord). Estado no banco: os botões
// carregam o id do desafio, então funcionam mesmo depois de reiniciar o bot (sem timers em memória).

const CHALLENGE_COMMAND_NAME = "desafio";
const CHALLENGE_PREFIX = "sopo:challenge:";
const CH_ACCEPT = `${CHALLENGE_PREFIX}accept:`;
const CH_DECLINE = `${CHALLENGE_PREFIX}decline:`;
const CH_CANCEL = `${CHALLENGE_PREFIX}cancel:`;
const CH_REPORT = `${CHALLENGE_PREFIX}report:`;
const CH_REPORT_MODAL = `${CHALLENGE_PREFIX}report-modal:`;
const CH_CONFIRM = `${CHALLENGE_PREFIX}confirm:`;
const CH_LINEUP = `${CHALLENGE_PREFIX}lineup:`;
const CH_CONTEST = `${CHALLENGE_PREFIX}contest:`;

const OPEN_COLOR = 0x5c7cfa;
const ACCEPTED_COLOR = 0xf59f00;
const PLAYED_COLOR = 0x12b886;
const CLOSED_COLOR = 0x868e96;

const LEAGUE_LABEL = /** @type {Record<string, string>} */ ({
  LEAGUE_A: "League A",
  LEAGUE_B: "League B",
  LEAGUE_C: "League C",
  LEAGUE_D: "League D",
  WAITING_LEAGUE_D: "Waiting List D",
});
const LEAGUE_CHOICES = [
  { name: "Liga A", value: "LEAGUE_A" },
  { name: "Liga B", value: "LEAGUE_B" },
  { name: "Liga C", value: "LEAGUE_C" },
  { name: "Liga D", value: "LEAGUE_D" },
];

/** @param {import("discord.js").Guild} guild */
async function registerChallengeCommand(guild) {
  const definition = new SlashCommandBuilder()
    .setName(CHALLENGE_COMMAND_NAME)
    .setNameLocalizations({ "en-US": "challenge", "pt-BR": "desafio", "es-ES": "desafio" })
    .setDescription("Desafiar outro clube para um amistoso")
    .setDescriptionLocalizations({
      "en-US": "Challenge another club to a friendly match",
      "pt-BR": "Desafie outro clube para um amistoso",
      "es-ES": "Desafía a otro club a un amistoso",
    })
    .addStringOption((option) =>
      option
        .setName("club")
        .setNameLocalizations({ "en-US": "club", "pt-BR": "clube", "es-ES": "club" })
        .setDescription("Clube a desafiar (deixe vazio para abrir a uma liga inteira)")
        .setRequired(false)
        .setAutocomplete(true),
    )
    .addStringOption((option) =>
      option
        .setName("league")
        .setNameLocalizations({ "en-US": "league", "pt-BR": "liga", "es-ES": "liga" })
        .setDescription("Abrir o desafio a todos os clubes de uma liga")
        .setRequired(false)
        .addChoices(...LEAGUE_CHOICES),
    )
    .addStringOption((option) =>
      option
        .setName("note")
        .setNameLocalizations({ "en-US": "note", "pt-BR": "observacao", "es-ES": "nota" })
        .setDescription("Observação opcional (horário proposto, sala, etc.)")
        .setRequired(false)
        .setMaxLength(300),
    )
    .addStringOption((option) =>
      option
        .setName("horario")
        .setNameLocalizations({ "en-US": "time", "pt-BR": "horario", "es-ES": "horario" })
        .setDescription("Data e hora do amistoso, ex.: 25/12 20:00 (UTC) — opcional")
        .setRequired(false)
        .setMaxLength(40),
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

/**
 * @param {{
 *   client: import("discord.js").Client,
 *   guild: import("discord.js").Guild,
 *   config: { foundersChannelId?: string, founderRoleId?: string },
 *   clubService: ReturnType<typeof import("@sopo/core").createClubService>,
 *   challengeService: ReturnType<typeof import("@sopo/core").createChallengeService>,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} deps
 */
export function createFounderChallengeController({
  client,
  guild,
  config,
  clubService,
  challengeService,
  logger,
}) {
  const interactionGate = createInteractionGate();

  /** Verifica que o canal dos fundadores existe e é de texto. Warn+skip se inválido (2.0.0). */
  async function resolveFoundersChannel() {
    if (!config.foundersChannelId) return null;
    const channel = await client.channels.fetch(config.foundersChannelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildText) {
      logger.warn(
        { foundersChannelId: config.foundersChannelId },
        "Canal dos fundadores ausente ou inválido — desafios entre clubes ficam indisponíveis.",
      );
      return null;
    }
    return channel;
  }

  /**
   * Encontra o clube ATIVO em que o usuário é o FUNDADOR atual. Só o fundador abre/aceita/reporta
   * desafios em nome do clube. @param {string} discordUserId
   * @returns {Promise<any | null>}
   */
  async function resolveFounderClub(discordUserId) {
    const club = await clubService.getClubByMemberDiscordUserId(discordUserId).catch(() => null);
    if (!club) return null;
    const founder = (club.memberships ?? []).find(
      (membership) =>
        membership.isFounder &&
        !membership.leftAt &&
        membership.profile?.discordUserId === discordUserId,
    );
    return founder ? club : null;
  }

  /** @param {string} customId @param {string} prefix */
  function challengeId(customId, prefix) {
    const id = customId.slice(prefix.length);
    return id && id.length <= 64 ? id : null;
  }

  /**
   * Monta o painel do desafio a partir do registro + um mapa de clubes (id → {name,colorHex,...}).
   * @param {any} challenge @param {Map<string, any>} clubs
   */
  function buildChallengePanel(challenge, clubs) {
    const challenger = clubs.get(challenge.challengerClubId);
    const opponent = challenge.opponentClubId ? clubs.get(challenge.opponentClubId) : null;
    const challengerName = escapeMarkdown(challenger?.name ?? "Unknown club");
    const opponentName = opponent
      ? escapeMarkdown(opponent.name ?? "Unknown club")
      : challenge.targetLeague
        ? `Open to ${LEAGUE_LABEL[challenge.targetLeague] ?? challenge.targetLeague}`
        : "Any club";

    const color =
      challenge.status === "PLAYED"
        ? PLAYED_COLOR
        : challenge.status === "ACCEPTED"
          ? ACCEPTED_COLOR
          : challenge.status === "OPEN"
            ? OPEN_COLOR
            : CLOSED_COLOR;

    const statusText = {
      OPEN: "🟦 Open — waiting for an opponent",
      ACCEPTED: "🟨 Accepted — play it, then report the score",
      PLAYED: "🟩 Played",
      DECLINED: "⬜ Declined",
      CANCELLED: "⬜ Cancelled",
    }[challenge.status];

    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle("⚔️ Club Challenge")
      .addFields(
        { name: "Desafiante", value: challengerName, inline: true },
        { name: "Adversário", value: opponentName, inline: true },
        { name: "Status", value: statusText ?? challenge.status, inline: false },
      );

    if (challenge.note) {
      embed.addFields({ name: "Observação", value: escapeMarkdown(String(challenge.note)).slice(0, 300) });
    }

    if (challenge.scheduledAt) {
      const unix = Math.floor(new Date(challenge.scheduledAt).getTime() / 1000);
      embed.addFields({ name: "Horário", value: `<t:${unix}:F> (<t:${unix}:R>)`, inline: false });
    }

    if (challenge.status === "PLAYED") {
      const winner =
        challenge.winnerClubId === null
          ? "Draw"
          : challenge.winnerClubId === challenge.challengerClubId
            ? `${challengerName} won`
            : `${opponentName} won`;
      embed.addFields({
        name: "Resultado",
        value: `**${challengerName} ${challenge.challengerScore} × ${challenge.opponentScore} ${opponentName}**\n${winner}`,
      });
    } else if (
      challenge.status === "ACCEPTED" &&
      challenge.reportChallengerScore !== null &&
      challenge.reportChallengerScore !== undefined
    ) {
      embed.addFields({
        name: "Placar informado (aguardando confirmação)",
        value: `${challengerName} ${challenge.reportChallengerScore} × ${challenge.reportOpponentScore} ${opponentName}`,
      });
    }

    /** @type {any[]} */
    const rows = [];
    if (challenge.status === "OPEN") {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${CH_ACCEPT}${challenge.id}`)
          .setLabel("Aceitar")
          .setStyle(ButtonStyle.Success),
      );
      if (challenge.opponentClubId) {
        row.addComponents(
          new ButtonBuilder()
            .setCustomId(`${CH_DECLINE}${challenge.id}`)
            .setLabel("Recusar")
            .setStyle(ButtonStyle.Secondary),
        );
      }
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`${CH_CANCEL}${challenge.id}`)
          .setLabel("Cancelar")
          .setStyle(ButtonStyle.Danger),
      );
      rows.push(row.toJSON());
    } else if (challenge.status === "ACCEPTED") {
      const reported =
        challenge.reportChallengerScore !== null && challenge.reportChallengerScore !== undefined;
      // Item 4a (2.2.1): menu de escalação — cada fundador seleciona quem jogou pelo SEU clube; o
      // MMR é aplicado a esses jogadores quando o placar é confirmado. Fica disponível durante todo
      // o estado ACEITO (antes da confirmação).
      rows.push(
        new ActionRowBuilder()
          .addComponents(
            new UserSelectMenuBuilder()
              .setCustomId(`${CH_LINEUP}${challenge.id}`)
              .setPlaceholder("Escalação: quem jogou pelo seu clube (só o seu lado)")
              .setMinValues(1)
              .setMaxValues(11),
          )
          .toJSON(),
      );
      if (reported) {
        rows.push(
          new ActionRowBuilder()
            .addComponents(
              new ButtonBuilder()
                .setCustomId(`${CH_CONFIRM}${challenge.id}`)
                .setLabel("Confirmar resultado")
                .setStyle(ButtonStyle.Success),
              new ButtonBuilder()
                .setCustomId(`${CH_CONTEST}${challenge.id}`)
                .setLabel("Contest")
                .setStyle(ButtonStyle.Danger),
            )
            .toJSON(),
        );
      } else {
        rows.push(
          new ActionRowBuilder()
            .addComponents(
              new ButtonBuilder()
                .setCustomId(`${CH_REPORT}${challenge.id}`)
                .setLabel("Lançar resultado")
                .setStyle(ButtonStyle.Primary),
              new ButtonBuilder()
                .setCustomId(`${CH_CANCEL}${challenge.id}`)
                .setLabel("Cancelar")
                .setStyle(ButtonStyle.Danger),
            )
            .toJSON(),
        );
      }
    }

    return { embeds: [embed], components: rows, allowedMentions: { parse: [] } };
  }

  /** Recarrega o desafio + clubes e reconstrói o painel. @param {string} id */
  async function panelForChallenge(id) {
    const challenge = await challengeService.getChallenge(id);
    if (!challenge) return null;
    const clubs = await challengeService.resolveClubs([
      challenge.challengerClubId,
      challenge.opponentClubId,
    ]);
    return { challenge, payload: buildChallengePanel(challenge, clubs) };
  }

  /** Edita a mensagem do painel no canal (usado após o modal de reporte, que não tem message). */
  async function editPanelMessage(challenge) {
    if (!challenge?.channelId || !challenge?.messageId) return;
    const channel = await client.channels.fetch(challenge.channelId).catch(() => null);
    if (!channel || !("messages" in channel)) return;
    const message = await channel.messages.fetch(challenge.messageId).catch(() => null);
    if (!message) return;
    const clubs = await challengeService.resolveClubs([
      challenge.challengerClubId,
      challenge.opponentClubId,
    ]);
    await message.edit(buildChallengePanel(challenge, clubs)).catch((error) =>
      logger.warn(
        { discordError: discordErrorDetails(error), challengeId: challenge.id },
        "Não foi possível atualizar o painel de um desafio.",
      ),
    );
  }

  /** @param {import("discord.js").RepliableInteraction} interaction @param {string} content */
  async function replyEphemeral(interaction, content) {
    await respondToInteractionSafely({
      interaction,
      payload: { content, embeds: [], components: [] },
      logger,
      context: "founder-challenge",
    });
  }

  /** @param {import("discord.js").AutocompleteInteraction} interaction */
  async function handleAutocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "club") {
      await interaction.respond([]).catch(() => undefined);
      return;
    }
    const query = String(focused.value ?? "").toLowerCase();
    const clubs = await clubService.listClubs().catch(() => []);
    const own = await resolveFounderClub(interaction.user.id).catch(() => null);
    const choices = clubs
      .filter((club) => club.id !== own?.id && (club.name ?? "").toLowerCase().includes(query))
      .slice(0, 25)
      .map((club) => ({ name: (club.name ?? "Club").slice(0, 100), value: club.id }));
    await interaction.respond(choices).catch(() => undefined);
  }

  /** @param {import("discord.js").ChatInputCommandInteraction} interaction */
  async function handleCommand(interaction) {
    const channel = await resolveFoundersChannel();
    if (!channel || interaction.channelId !== channel.id) {
      await replyEphemeral(
        interaction,
        config.foundersChannelId
          ? `Use this command in <#${config.foundersChannelId}>.`
          : "Club challenges aren't available yet.",
      );
      return;
    }
    const founderClub = await resolveFounderClub(interaction.user.id);
    if (!founderClub) {
      await replyEphemeral(interaction, "Only a club founder can open a challenge.");
      return;
    }
    const clubOption = interaction.options.getString("club");
    const leagueOption = interaction.options.getString("league");
    const note = interaction.options.getString("note");
    const scheduledAt = parseSchedule(interaction.options.getString("horario"));
    if (!clubOption && !leagueOption) {
      await replyEphemeral(interaction, "Pick a club to challenge or a league to open it to.");
      return;
    }

    /** @type {string | null} */
    let opponentClubId = null;
    if (clubOption) {
      // O autocomplete manda o id; se a pessoa digitou o nome, resolvemos pelo nome.
      const clubs = await clubService.listClubs().catch(() => []);
      const byId = clubs.find((club) => club.id === clubOption);
      const byName = byId
        ? null
        : clubs.find((club) => (club.name ?? "").toLowerCase() === clubOption.toLowerCase());
      const target = byId ?? byName;
      if (!target) {
        await replyEphemeral(interaction, "Club not found. Choose one from the suggestions.");
        return;
      }
      if (target.id === founderClub.id) {
        await replyEphemeral(interaction, "A club can't challenge itself.");
        return;
      }
      opponentClubId = target.id;
    }

    const challenge = await challengeService.createChallenge({
      guildId: guild.id,
      challengerClubId: founderClub.id,
      opponentClubId,
      targetLeague: opponentClubId ? null : leagueOption,
      note,
      scheduledAt,
      createdByDiscordUserId: interaction.user.id,
      channelId: channel.id,
    });

    const clubs = await challengeService.resolveClubs([
      challenge.challengerClubId,
      challenge.opponentClubId,
    ]);
    const message = await channel.send(buildChallengePanel(challenge, clubs));
    await challengeService.setMessageId({ id: challenge.id, messageId: message.id }).catch(() => undefined);
    await replyEphemeral(interaction, "✅ Challenge posted in this channel.");
  }

  /** Botões que EDITAM o painel (accept/decline/cancel/confirm/contest). */
  async function handlePanelButton(interaction, prefix) {
    const id = challengeId(interaction.customId, prefix);
    if (!id) {
      await replyEphemeral(interaction, "Invalid challenge.");
      return;
    }
    await interaction.deferUpdate().catch(() => undefined);
    try {
      if (prefix === CH_ACCEPT) {
        const club = await resolveFounderClub(interaction.user.id);
        if (!club) {
          await interaction.followUp({ content: "Apenas o fundador de um clube pode aceitar.", flags: MessageFlags.Ephemeral });
          return;
        }
        await challengeService.acceptChallenge({
          id,
          acceptingClubId: club.id,
          acceptedByDiscordUserId: interaction.user.id,
        });
      } else if (prefix === CH_DECLINE) {
        const challenge = await challengeService.getChallenge(id);
        const club = await resolveFounderClub(interaction.user.id);
        if (!challenge || !club || challenge.opponentClubId !== club.id) {
          await interaction.followUp({ content: "Apenas o fundador do clube desafiado pode recusar.", flags: MessageFlags.Ephemeral });
          return;
        }
        await challengeService.declineChallenge({ id });
      } else if (prefix === CH_CANCEL) {
        const challenge = await challengeService.getChallenge(id);
        const club = await resolveFounderClub(interaction.user.id);
        if (!challenge || !club || challenge.challengerClubId !== club.id) {
          await interaction.followUp({ content: "Apenas o clube que abriu o desafio pode cancelá-lo.", flags: MessageFlags.Ephemeral });
          return;
        }
        await challengeService.cancelChallenge({ id });
      } else if (prefix === CH_CONFIRM) {
        const guardMessage = await ensureOpposingFounder(interaction, id, { forConfirm: true });
        if (guardMessage) {
          await interaction.followUp({ content: guardMessage, flags: MessageFlags.Ephemeral });
          return;
        }
        await challengeService.confirmResult({ id });
      } else if (prefix === CH_CONTEST) {
        const guardMessage = await ensureOpposingFounder(interaction, id, { forConfirm: true });
        if (guardMessage) {
          await interaction.followUp({ content: guardMessage, flags: MessageFlags.Ephemeral });
          return;
        }
        await challengeService.contestResult({ id });
      }
      const refreshed = await panelForChallenge(id);
      if (refreshed) await interaction.editReply(refreshed.payload);
    } catch (error) {
      const message =
        error && typeof error === "object" && "code" in error && "message" in error
          ? String(error.message)
          : "Something went wrong.";
      await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral }).catch(() => undefined);
    }
  }

  /**
   * Garante que quem clica é fundador de um clube ENVOLVIDO no desafio e — para confirmar/contestar —
   * que é o clube do OUTRO lado (não o que reportou). A checagem é por CLUBE (reportedByClubId), não
   * por usuário, para não falhar se a fundação do clube trocar entre o reporte e a confirmação.
   * @param {any} interaction @param {string} id @param {{ forConfirm?: boolean }} options
   */
  async function ensureOpposingFounder(interaction, id, options) {
    const challenge = await challengeService.getChallenge(id);
    if (!challenge) return "Challenge not found.";
    const club = await resolveFounderClub(interaction.user.id);
    if (!club) return "Only a club founder can do this.";
    const involved =
      club.id === challenge.challengerClubId || club.id === challenge.opponentClubId;
    if (!involved) return "Only a founder of a club in this challenge can do this.";
    if (options.forConfirm && challenge.reportedByClubId && club.id === challenge.reportedByClubId) {
      return "The other club must confirm or contest the score you reported.";
    }
    return null;
  }

  /** Menu de escalação (item 4a, 2.2.1): o fundador declara quem jogou pelo SEU clube. O MMR desses
   * jogadores é aplicado quando o placar é confirmado. @param {any} interaction */
  async function handleLineupSelect(interaction) {
    const id = challengeId(interaction.customId, CH_LINEUP);
    if (!id) return;
    const challenge = await challengeService.getChallenge(id);
    if (!challenge) {
      await replyEphemeral(interaction, "Challenge not found.");
      return;
    }
    const club = await resolveFounderClub(interaction.user.id);
    const side =
      club && club.id === challenge.challengerClubId
        ? "challenger"
        : club && club.id === challenge.opponentClubId
          ? "opponent"
          : null;
    if (!side) {
      await replyEphemeral(
        interaction,
        "Only a founder of a club in this challenge can declare a lineup.",
      );
      return;
    }
    // A escalação só pode conter MEMBROS ATIVOS do próprio clube (não vale escalar quem não é do time).
    const memberIds = new Set(
      (club.memberships ?? [])
        .filter((membership) => !membership.leftAt)
        .map((membership) => membership.profile?.discordUserId)
        .filter(Boolean),
    );
    const selected = interaction.values ?? [];
    const invalid = selected.filter((discordUserId) => !memberIds.has(discordUserId));
    if (invalid.length > 0) {
      await replyEphemeral(
        interaction,
        "❌ A escalação só pode conter membros do seu clube. Remova quem não é do clube e tente de novo.",
      );
      return;
    }
    await challengeService.setLineup({ id, side, discordUserIds: selected });
    await replyEphemeral(
      interaction,
      `✅ Escalação registrada (${(interaction.values ?? []).length} jogador(es)). ` +
        "O MMR é aplicado a eles quando o placar for confirmado.",
    );
  }

  /** Botão "Report result": abre o modal de placar (não pode deferir antes de showModal). */
  async function handleReportButton(interaction) {
    const id = challengeId(interaction.customId, CH_REPORT);
    if (!id) {
      await replyEphemeral(interaction, "Invalid challenge.");
      return;
    }
    const challenge = await challengeService.getChallenge(id);
    const club = await resolveFounderClub(interaction.user.id);
    if (!challenge || challenge.status !== "ACCEPTED") {
      await replyEphemeral(interaction, "This challenge isn't ready for a result.");
      return;
    }
    if (!club || (club.id !== challenge.challengerClubId && club.id !== challenge.opponentClubId)) {
      await replyEphemeral(interaction, "Only a founder of a club in this challenge can report.");
      return;
    }
    // Rótulos genéricos de propósito: um modal precisa ser a PRIMEIRA resposta (não dá para deferir),
    // então evitamos uma consulta extra de nomes de clube antes do showModal (risco de estourar os 3s
    // de confirmação do Discord). O painel mostra os nomes; aqui só pedimos os gols de cada lado.
    const modal = new ModalBuilder()
      .setCustomId(`${CH_REPORT_MODAL}${id}`)
      .setTitle("Lançar resultado")
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("challenger-score")
            .setLabel("Challenger goals")
            .setStyle(TextInputStyle.Short)
            .setMinLength(1)
            .setMaxLength(2)
            .setRequired(true)
            .setPlaceholder("0"),
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("opponent-score")
            .setLabel("Opponent goals")
            .setStyle(TextInputStyle.Short)
            .setMinLength(1)
            .setMaxLength(2)
            .setRequired(true)
            .setPlaceholder("0"),
        ),
      );
    await interaction.showModal(modal);
  }

  /** Submissão do modal de placar. */
  async function handleReportModal(interaction) {
    const id = challengeId(interaction.customId, CH_REPORT_MODAL);
    if (!id) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => undefined);
    try {
      const club = await resolveFounderClub(interaction.user.id);
      const current = await challengeService.getChallenge(id);
      if (!current || current.status !== "ACCEPTED") {
        await interaction.editReply({ content: "Este desafio ainda não está pronto para um resultado." });
        return;
      }
      if (!club || (club.id !== current.challengerClubId && club.id !== current.opponentClubId)) {
        await interaction.editReply({ content: "Apenas um fundador de um clube deste desafio pode lançar o resultado." });
        return;
      }
      const challengerScore = Number.parseInt(interaction.fields.getTextInputValue("challenger-score"), 10);
      const opponentScore = Number.parseInt(interaction.fields.getTextInputValue("opponent-score"), 10);
      await challengeService.reportResult({
        id,
        reportedByDiscordUserId: interaction.user.id,
        reportedByClubId: club.id,
        challengerScore,
        opponentScore,
      });
      const updated = await challengeService.getChallenge(id);
      // O painel precisa repintar para mostrar Confirmar/Contestar. Como o modal não vem preso à
      // mensagem, editamos pela messageId guardada; se ela se perdeu (setMessageId falhou na criação),
      // republicamos o painel neste canal e regravamos a messageId, para não travar a confirmação.
      if (updated?.messageId) {
        await editPanelMessage(updated);
      } else if (updated?.channelId) {
        const channel = await client.channels.fetch(updated.channelId).catch(() => null);
        if (channel && "send" in channel) {
          const clubs = await challengeService.resolveClubs([
            updated.challengerClubId,
            updated.opponentClubId,
          ]);
          const message = await channel.send(buildChallengePanel(updated, clubs)).catch(() => null);
          if (message) {
            await challengeService.setMessageId({ id: updated.id, messageId: message.id }).catch(() => undefined);
          }
        }
      }
      await interaction.editReply({ content: "✅ Score reported. The other club now confirms or contests it." });
    } catch (error) {
      const message =
        error && typeof error === "object" && "code" in error && "message" in error
          ? String(error.message)
          : "The score is invalid (use whole numbers 0–99).";
      await interaction.editReply({ content: message }).catch(() => undefined);
    }
  }

  /** @param {import("discord.js").Interaction} interaction */
  async function handleInteraction(interaction) {
    if (interaction.isAutocomplete()) {
      if (interaction.commandName === CHALLENGE_COMMAND_NAME) await handleAutocomplete(interaction);
      return;
    }
    const isCommand =
      interaction.isChatInputCommand() && interaction.commandName === CHALLENGE_COMMAND_NAME;
    const isComponent =
      (interaction.isButton() || interaction.isModalSubmit() || interaction.isUserSelectMenu()) &&
      "customId" in interaction &&
      interaction.customId.startsWith(CHALLENGE_PREFIX);
    if (!isCommand && !isComponent) return;
    if (interaction.inGuild() && interaction.guildId !== guild.id) return;

    // Trava por usuário: evita cliques repetidos abrindo transações concorrentes. O botão "Report"
    // abre um modal (não pode deferir/gate antes de showModal), então fica fora da trava.
    const opensModal = interaction.isButton() && interaction.customId.startsWith(CH_REPORT);
    /** @type {null | (() => void)} */
    let release = null;
    if (!opensModal) {
      release = interactionGate.enter(interaction.user.id);
      if (!release) {
        await replyEphemeral(
          interaction,
          "⏳ Your previous action is still processing. Try again in a moment.",
        );
        return;
      }
    }
    try {
      if (isCommand) {
        await handleCommand(/** @type {any} */ (interaction));
      } else if (interaction.isButton() && interaction.customId.startsWith(CH_REPORT)) {
        await handleReportButton(interaction);
      } else if (interaction.isButton() && interaction.customId.startsWith(CH_ACCEPT)) {
        await handlePanelButton(interaction, CH_ACCEPT);
      } else if (interaction.isButton() && interaction.customId.startsWith(CH_DECLINE)) {
        await handlePanelButton(interaction, CH_DECLINE);
      } else if (interaction.isButton() && interaction.customId.startsWith(CH_CANCEL)) {
        await handlePanelButton(interaction, CH_CANCEL);
      } else if (interaction.isButton() && interaction.customId.startsWith(CH_CONFIRM)) {
        await handlePanelButton(interaction, CH_CONFIRM);
      } else if (interaction.isButton() && interaction.customId.startsWith(CH_CONTEST)) {
        await handlePanelButton(interaction, CH_CONTEST);
      } else if (interaction.isModalSubmit() && interaction.customId.startsWith(CH_REPORT_MODAL)) {
        await handleReportModal(interaction);
      } else if (interaction.isUserSelectMenu() && interaction.customId.startsWith(CH_LINEUP)) {
        await handleLineupSelect(interaction);
      }
    } catch (error) {
      logger.error(
        { discordError: discordErrorDetails(error) },
        "Falha ao processar uma interação de desafio entre clubes.",
      );
      await replyEphemeral(interaction, "Something went wrong. Please try again.").catch(
        () => undefined,
      );
    } finally {
      if (release) release();
    }
  }

  const onInteractionCreate = protectDiscordEvent(handleInteraction, {
    logger,
    eventName: "desafios:interactionCreate",
  });

  return Object.freeze({
    async start() {
      const channel = await resolveFoundersChannel();
      if (!channel) {
        logger.warn(
          "Desafios entre clubes desligados: configure DISCORD_FOUNDERS_CHANNEL_ID com o canal dos fundadores.",
        );
        return () => {};
      }
      await registerChallengeCommand(guild);
      client.on(Events.InteractionCreate, onInteractionCreate);
      logger.info("Desafios entre clubes prontos no canal dos fundadores.");
      return () => {
        interactionGate.clear();
        client.off(Events.InteractionCreate, onInteractionCreate);
      };
    },
  });
}

/**
 * Interpreta o horário do amistoso digitado pelo organizador (item 4, 2.2.1). Aceita ISO
 * (2026-12-25T20:00) ou "DD/MM[/AAAA] HH:MM". Os números são lidos como UTC e depois exibidos como
 * timestamp do Discord (<t:...:F>), que converte para o fuso de cada pessoa. Retorna null quando não
 * entende (o amistoso segue sem horário marcado).
 * @param {string | null | undefined} raw
 * @returns {Date | null}
 */
function parseSchedule(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  if (/\d{4}-\d{2}-\d{2}/.test(text)) {
    const iso = new Date(text);
    if (!Number.isNaN(iso.getTime())) return iso;
  }
  const match = text.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const [, dd, mm, yy, hh, min] = match;
  let year = yy ? Number(yy) : new Date().getUTCFullYear();
  if (year < 100) year += 2000;
  const date = new Date(Date.UTC(year, Number(mm) - 1, Number(dd), Number(hh), Number(min)));
  return Number.isNaN(date.getTime()) ? null : date;
}
