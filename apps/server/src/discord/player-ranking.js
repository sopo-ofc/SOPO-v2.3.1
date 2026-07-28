import { PLAYER_POSITIONS, PlayerError } from "@sopo/core";
import { formatTrilingual, translate } from "@sopo/i18n";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  Events,
  escapeMarkdown,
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
import { localizedName, resolveLocaleFromRoleFlags } from "./locale.js";
import { renderProfileCard, renderRankingCard } from "./visuals.js";

/** @typedef {import("./locale.js").SopoLocale} SopoLocale */

const CREATE_PROFILE = "sopo:profile:create";
const CREATE_POSITION = "sopo:profile:create-position";
const CHANGE_POSITION = "sopo:profile:change-position";
const SHOW_CHANGE_POSITION = "sopo:profile:show-change-position";
const MY_SCORE = "sopo:profile:my-score";
const RANKING_PAGE_PREFIX = "sopo:ranking:page:";
export const SCORE_EPHEMERAL_TTL_MS = 60 * 1_000;

/**
 * @param {import("discord.js").RepliableInteraction} interaction
 * @param {{ delay?: number, onError?: (error: unknown) => void, onSettled?: (timer: NodeJS.Timeout) => void }} [options]
 */
export function scheduleInteractionReplyDeletion(
  interaction,
  { delay = SCORE_EPHEMERAL_TTL_MS, onError = () => {}, onSettled = () => {} } = {},
) {
  const timer = setTimeout(() => {
    void Promise.resolve()
      .then(() => interaction.deleteReply())
      .catch(onError)
      .finally(() => onSettled(timer));
  }, delay);
  timer.unref();
  return timer;
}

/**
 * Um clique de paginação na PRÓPRIA resposta privada anterior atualiza essa mesma mensagem
 * (`deferUpdate`), então reaproveitar a mensagem como chave reinicia o mesmo prazo corretamente.
 * Qualquer outra interação — comando, primeiro clique, ou paginação feita a partir do painel
 * público fixo — cria uma resposta efêmera NOVA e distinta da mensagem original. Chavear por
 * `interaction.message.id` nesse último caso fazia a resposta de uma pessoa cancelar, por engano,
 * o apagamento agendado da resposta de outra pessoa que também clicou nos botões do mesmo painel
 * fixo, deixando aquela mensagem privada sem exclusão.
 * @param {import("discord.js").RepliableInteraction} interaction
 */
export function resolveEphemeralReplyKey(interaction) {
  const updatesExistingEphemeralReply =
    interaction.isButton() &&
    interaction.customId.startsWith(RANKING_PAGE_PREFIX) &&
    interaction.message.flags.has(MessageFlags.Ephemeral);
  return updatesExistingEphemeralReply ? interaction.message.id : interaction.id;
}

/**
 * A ação mantém cada custom_id único mesmo quando todas apontam para a mesma página.
 * @param {"first" | "previous" | "refresh" | "next" | "last"} action
 * @param {number} page
 */
function rankingPageCustomId(action, page) {
  return `${RANKING_PAGE_PREFIX}${action}:${page}`;
}

/** @param {string} customId */
function rankingPageFromCustomId(customId) {
  const lastPart = customId.slice(RANKING_PAGE_PREFIX.length).split(":").at(-1);
  const page = Number(lastPart);
  if (!Number.isInteger(page) || page < 1) {
    throw new Error(`Página inválida no componente do ranking: ${customId}.`);
  }
  return page;
}

/** @typedef {ReturnType<typeof import("@sopo/core").createPlayerService>} PlayerService */
/** @typedef {Awaited<ReturnType<PlayerService["listRanking"]>>} RankingPage */
/** @typedef {Awaited<ReturnType<PlayerService["getProfile"]>>} PlayerView */
/** @typedef {ReturnType<typeof import("@sopo/config").loadConfig>["discord"]["playerRanking"]} RankingConfig */
/**
 * @typedef {{
 *   getRankingPanel(guildId: string): Promise<{ guildId: string, channelId: string, messageId: string } | null>,
 *   saveRankingPanel(input: { guildId: string, channelId: string, messageId: string, recovered: boolean, now: Date }): Promise<unknown>,
 * }} RankingPanelRepository
 */

/**
 * Prioridade estrita e fixa: inglês, depois português, depois espanhol, não importa quantos
 * cargos de idioma a pessoa tenha ao mesmo tempo. Sem nenhum dos três, cai para inglês. Veja
 * `resolveLocaleFromRoleFlags` em `./locale.js` para a regra completa.
 * @param {import("discord.js").GuildMember} member
 * @param {RankingConfig} config
 * @returns {SopoLocale}
 */
export function resolveMemberLocale(member, config) {
  return resolveLocaleFromRoleFlags({
    hasEnglish: Boolean(config.englishRoleId && member.roles.cache.has(config.englishRoleId)),
    hasPortuguese: Boolean(
      config.portugueseRoleId && member.roles.cache.has(config.portugueseRoleId),
    ),
    hasSpanish: Boolean(config.spanishRoleId && member.roles.cache.has(config.spanishRoleId)),
  });
}

/**
 * Resolve o idioma usando os cargos já incluídos na interação, sem esperar a API do Discord.
 * @param {import("discord.js").Interaction} interaction
 * @param {RankingConfig} config
 * @returns {SopoLocale}
 */
export function resolveInteractionLocale(interaction, config) {
  const roles = interaction.member?.roles;
  const hasRole = (/** @type {string | undefined} */ roleId) => {
    if (!roleId || !roles) return false;
    if (Array.isArray(roles)) return roles.includes(roleId);
    return roles.cache.has(roleId);
  };
  return resolveLocaleFromRoleFlags({
    hasEnglish: hasRole(config.englishRoleId),
    hasPortuguese: hasRole(config.portugueseRoleId),
    hasSpanish: hasRole(config.spanishRoleId),
  });
}

/**
 * @param {SopoLocale} locale
 * @param {string} customId
 */
function positionSelect(locale, customId) {
  const emojis = { GOALKEEPER: "🧤", DEFENDER: "🛡️", MIDFIELDER: "🎯", FORWARD: "⚡" };
  return new ActionRowBuilder()
    .addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(customId)
        .setPlaceholder(translate(locale, "profile.position"))
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(
          PLAYER_POSITIONS.map((position) => ({
            label: localizedName(position, locale),
            value: position.id,
            description: translate(locale, `profile.positionDetails.${position.id}`),
            emoji: emojis[position.id],
          })),
        ),
    )
    .toJSON();
}

/**
 * Rótulo dos botões de ação de perfil. A partir da 1.15.20 SEMPRE em inglês (pedido: todos os
 * botões em inglês), tanto no painel público fixo quanto na resposta privada — antes o painel
 * público juntava os 3 idiomas com " • ", o que poluía. A assinatura é mantida para não mexer nas
 * chamadas; `locale` é ignorado.
 * @param {SopoLocale | "trilingual"} _locale
 * @param {string} key
 */
function controlLabel(_locale, key) {
  return translate("en-US", key);
}

/**
 * @param {RankingPage} ranking
 * @param {boolean} includeProfileActions
 * @param {SopoLocale | "trilingual"} locale
 */
function rankingControls(ranking, includeProfileActions, locale) {
  const components = [];
  if (includeProfileActions) {
    components.push(
      new ActionRowBuilder()
        .addComponents(
          new ButtonBuilder()
            .setCustomId(CREATE_PROFILE)
            .setEmoji("➕")
            .setLabel(controlLabel(locale, "profile.create"))
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(MY_SCORE)
            .setEmoji("🔎")
            .setLabel(controlLabel(locale, "ranking.myScore"))
            .setStyle(ButtonStyle.Primary),
        )
        .toJSON(),
    );
  }

  components.push(
    new ActionRowBuilder()
      .addComponents(
        new ButtonBuilder()
          .setCustomId(rankingPageCustomId("first", 1))
          .setEmoji("⏮️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(ranking.page <= 1),
        new ButtonBuilder()
          .setCustomId(rankingPageCustomId("previous", Math.max(1, ranking.page - 1)))
          .setEmoji("◀️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(ranking.page <= 1),
        new ButtonBuilder()
          .setCustomId(rankingPageCustomId("refresh", ranking.page))
          .setEmoji("🔄")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(rankingPageCustomId("next", Math.min(ranking.totalPages, ranking.page + 1)))
          .setEmoji("▶️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(ranking.page >= ranking.totalPages),
        new ButtonBuilder()
          .setCustomId(rankingPageCustomId("last", ranking.totalPages))
          .setEmoji("⏭️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(ranking.page >= ranking.totalPages),
      )
      .toJSON(),
  );
  return components;
}

/**
 * @param {SopoLocale} locale
 * @param {string} customId
 * @param {boolean} changing
 */
function buildPositionPrompt(locale, customId, changing) {
  const embed = new EmbedBuilder()
    .setColor(changing ? 0x5c7cfa : 0x20c997)
    .setAuthor({ name: "SOPO • Sistema De Organização De Partidas Online" })
    .setTitle(translate(locale, changing ? "profile.changePositionTitle" : "profile.createTitle"))
    .setDescription(
      changing
        ? translate(locale, "profile.chooseNewPosition")
        : `${translate(locale, "profile.choosePosition")}\n\n${translate(locale, "profile.startingRank")}`,
    )
    .setFooter({ text: translate(locale, "profile.positionFooter") });
  return { embeds: [embed.toJSON()], components: [positionSelect(locale, customId)] };
}

/**
 * Painel público fixo: visto por todo mundo ao mesmo tempo, então continua trilíngue (inglês,
 * português, espanhol, nessa ordem) em vez de escolher um idioma por cargo.
 * @param {RankingPage} ranking
 */
export async function buildFixedRankingPayload(ranking) {
  const fileName = "sopo-score-mundial.png";
  const image = await renderRankingCard(ranking, "trilingual");

  const embed = new EmbedBuilder()
    .setColor(0x12b886)
    .setTitle(
      ["en-US", "pt-BR", "es-ES"].map((locale) => translate(locale, "ranking.title")).join(" / "),
    )
    .setDescription(formatTrilingual("ranking.publicDescription"))
    .setImage(`attachment://${fileName}`)
    .setFooter({
      text: ["en-US", "pt-BR", "es-ES"]
        .map((locale) => translate(locale, "ranking.publicFooter"))
        .join(" • "),
    })
    .setTimestamp(new Date(ranking.generatedAt));

  return {
    embeds: [embed.toJSON()],
    components: rankingControls(ranking, true, "trilingual"),
    files: [new AttachmentBuilder(image, { name: fileName })],
    allowedMentions: { parse: [] },
  };
}

/**
 * @param {RankingPage} ranking
 * @param {SopoLocale} locale
 */
export async function buildEphemeralRankingPayload(ranking, locale) {
  const fileName = `sopo-ranking-pagina-${ranking.page}.png`;
  const image = await renderRankingCard(ranking, locale);

  const embed = new EmbedBuilder()
    .setColor(0x228be6)
    .setTitle(translate(locale, "ranking.title"))
    .setDescription(translate(locale, "ranking.ephemeralDescription"))
    .setImage(`attachment://${fileName}`)
    .setFooter({
      text: translate(locale, "ranking.page", {
        page: ranking.page,
        totalPages: ranking.totalPages,
        totalItems: ranking.totalItems,
      }),
    })
    .setTimestamp(new Date(ranking.generatedAt));

  return {
    embeds: [embed.toJSON()],
    components: rankingControls(ranking, false, locale),
    files: [new AttachmentBuilder(image, { name: fileName })],
    allowedMentions: { parse: [] },
  };
}

/**
 * @param {PlayerView} profile
 * @param {SopoLocale} locale
 */
export async function buildProfilePayload(profile, locale) {
  const fileName = "sopo-perfil-jogador.png";
  const image = await renderProfileCard(profile, locale);
  const embed = new EmbedBuilder()
    .setColor(0x12b886)
    .setTitle(
      translate(locale, "profile.personalTitle", {
        name: escapeMarkdown(profile.displayName ?? translate(locale, "profile.fallbackName")),
      }),
    )
    .setDescription(translate(locale, "profile.summary"))
    .setImage(`attachment://${fileName}`);
  const controls = new ActionRowBuilder()
    .addComponents(
      new ButtonBuilder()
        .setCustomId(SHOW_CHANGE_POSITION)
        .setEmoji("🔁")
        .setLabel(translate(locale, "profile.changePosition"))
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(
          rankingPageCustomId(
            "refresh",
            Math.max(1, Math.ceil((profile.rankingPosition ?? 1) / 10)),
          ),
        )
        .setEmoji("🏆")
        .setLabel(translate(locale, "profile.viewRanking"))
        .setStyle(ButtonStyle.Primary),
    )
    .toJSON();
  return {
    embeds: [embed.toJSON()],
    components: [controls],
    files: [new AttachmentBuilder(image, { name: fileName })],
    allowedMentions: { parse: [] },
  };
}

/**
 * @param {import("discord.js").Guild} guild
 * @param {string} discordUserId
 * @param {string} position
 * @param {RankingConfig} config
 */
async function syncPositionRoles(guild, discordUserId, position, config) {
  const selectedPosition = PLAYER_POSITIONS.find((candidate) => candidate.id === position);
  if (!selectedPosition) throw new Error(`Posição inválida: ${position}.`);
  const selectedRoleId = config.positionRoleIds[selectedPosition.id];
  if (!selectedRoleId) throw new Error(`Cargo não configurado para a posição ${position}.`);

  const member = await guild.members.fetch(discordUserId);
  const allPositionRoleIds = Object.values(config.positionRoleIds).filter(
    /** @returns {roleId is string} */ (roleId) => Boolean(roleId),
  );
  const rolesToRemove = allPositionRoleIds.filter(
    (roleId) => roleId !== selectedRoleId && member.roles.cache.has(roleId),
  );
  if (rolesToRemove.length > 0) {
    await member.roles.remove(rolesToRemove, "SOPO: atualização da posição do jogador");
  }
  if (!member.roles.cache.has(selectedRoleId)) {
    await member.roles.add(selectedRoleId, "SOPO: atualização da posição do jogador");
  }
}

/**
 * @param {import("discord.js").Guild} guild
 */
async function registerPlayerCommand(guild) {
  const definition = new SlashCommandBuilder()
    .setName("jogador")
    .setNameLocalizations({ "en-US": "player", "pt-BR": "jogador", "es-ES": "jugador" })
    .setDescription("Consulta de jogadores do SOPO")
    .setDescriptionLocalizations({
      "en-US": "SOPO player lookup",
      "pt-BR": "Consulta de jogadores do SOPO",
      "es-ES": "Consulta de jugadores del SOPO",
    })
    .addSubcommand((subcommand) =>
      subcommand
        .setName("pesquisar")
        .setNameLocalizations({ "en-US": "search", "pt-BR": "pesquisar", "es-ES": "buscar" })
        .setDescription("Mostra o placar de um jogador")
        .setDescriptionLocalizations({
          "en-US": "Shows a player's score",
          "pt-BR": "Mostra o placar de um jogador",
          "es-ES": "Muestra el marcador de un jugador",
        })
        .addUserOption((option) =>
          option
            .setName("usuario")
            .setNameLocalizations({ "en-US": "user", "pt-BR": "usuario", "es-ES": "usuario" })
            .setDescription("Membro do servidor")
            .setDescriptionLocalizations({
              "en-US": "Server member",
              "pt-BR": "Membro do servidor",
              "es-ES": "Miembro del servidor",
            })
            .setRequired(true),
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

/**
 * @param {{
 *   client: import("discord.js").Client,
 *   guild: import("discord.js").Guild,
 *   config: RankingConfig,
 *   playerService: PlayerService,
 *   playerRepository: RankingPanelRepository,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} dependencies
 */
export function createPlayerRankingController({
  client,
  guild,
  config,
  playerService,
  playerRepository,
  steamService = null,
  logger,
}) {
  /** Atualiza o cache Steam do jogador (se vinculado e velho) antes de montar o cartão. Best-effort.
   * @param {string} discordUserId */
  async function refreshSteam(discordUserId) {
    if (steamService) await steamService.refreshIfStale(discordUserId).catch(() => undefined);
  }
  let refreshQueue = Promise.resolve();
  /** @type {NodeJS.Timeout | null} */
  let latestPanelTimer = null;
  /** @type {Map<string, NodeJS.Timeout>} */
  const ephemeralDeletionTimers = new Map();
  const interactionGate = createInteractionGate();

  /**
   * @param {import("discord.js").RepliableInteraction} interaction
   * @param {string} [overrideKey] usado para reagendar sob o id real da mensagem depois que ela
   *   é criada (veja o comentário no branch de paginação em `handleInteraction`).
   */
  function scheduleScoreEphemeralDeletion(interaction, overrideKey) {
    if (interaction.channelId !== config.channelId) return;
    const replyKey = overrideKey ?? resolveEphemeralReplyKey(interaction);
    const previousTimer = ephemeralDeletionTimers.get(replyKey);
    if (previousTimer) clearTimeout(previousTimer);
    const timer = scheduleInteractionReplyDeletion(interaction, {
      onSettled: (settledTimer) => {
        if (ephemeralDeletionTimers.get(replyKey) === settledTimer) {
          ephemeralDeletionTimers.delete(replyKey);
        }
      },
      onError: (error) => {
        const details = discordErrorDetails(error);
        if (![10_008, 10_015, 10_062].includes(Number(details.code ?? 0))) {
          logger.warn(
            { discordError: details, interactionId: interaction.id },
            "Não foi possível apagar uma resposta privada do Score Mundial.",
          );
        }
      },
    });
    ephemeralDeletionTimers.set(replyKey, timer);
  }

  async function fetchRankingChannel() {
    const channelId = config.channelId;
    if (!channelId) throw new Error("Canal do Score Mundial não configurado.");
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased() || !("send" in channel)) {
      throw new Error("O canal configurado para o Score Mundial não aceita mensagens.");
    }
    if ("permissionsFor" in channel) {
      const botMember = guild.members.me ?? (await guild.members.fetchMe());
      const permissions = channel.permissionsFor(botMember);
      const requiredPermissions = /** @type {Array<[bigint, string]>} */ ([
        [PermissionFlagsBits.ViewChannel, "View Channels / Ver canais"],
        [PermissionFlagsBits.SendMessages, "Send Messages / Enviar mensagens"],
        [PermissionFlagsBits.EmbedLinks, "Embed Links / Inserir links"],
        [PermissionFlagsBits.AttachFiles, "Attach Files / Anexar arquivos"],
        [PermissionFlagsBits.ReadMessageHistory, "Read Message History / Ver histórico"],
      ]);
      const missingPermissions = requiredPermissions
        .filter(([permission]) => !permissions?.has(permission))
        .map(([, name]) => name);
      if (missingPermissions.length > 0) {
        throw new Error(
          `Permissões ausentes no canal do Score Mundial: ${missingPermissions.join(", ")}.`,
        );
      }
    }
    return { channel, channelId };
  }

  async function renderFixedPanel() {
    const { channel, channelId } = await fetchRankingChannel();
    const ranking = await playerService.listRanking({ page: 1 });
    const payload = await buildFixedRankingPayload(ranking);
    const savedPanel = await playerRepository.getRankingPanel(guild.id);
    if (savedPanel?.channelId === channelId) {
      try {
        const existingMessage = await channel.messages.fetch(savedPanel.messageId);
        await existingMessage.edit({ ...payload, attachments: [] });
        return;
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error) },
          "O painel anterior não pôde ser atualizado; o SOPO irá recriá-lo.",
        );
      }
    }

    const message = await channel.send(payload);
    await playerRepository.saveRankingPanel({
      guildId: guild.id,
      channelId,
      messageId: message.id,
      recovered: Boolean(savedPanel),
      now: new Date(),
    });
  }

  async function publishFixedPanelAsLatest() {
    const { channel, channelId } = await fetchRankingChannel();
    const ranking = await playerService.listRanking({ page: 1 });
    const payload = await buildFixedRankingPayload(ranking);
    const previousPanel = await playerRepository.getRankingPanel(guild.id);
    const message = await channel.send(payload);
    await playerRepository.saveRankingPanel({
      guildId: guild.id,
      channelId,
      messageId: message.id,
      recovered: false,
      now: new Date(),
    });

    if (
      previousPanel?.channelId === channelId &&
      previousPanel.messageId !== message.id &&
      "messages" in channel
    ) {
      try {
        const previousMessage = await channel.messages.fetch(previousPanel.messageId);
        await previousMessage.delete();
      } catch (error) {
        const details = discordErrorDetails(error);
        if (details.code !== 10_008) {
          logger.warn(
            { discordError: details },
            "O novo painel foi publicado, mas o painel anterior não pôde ser removido.",
          );
        }
      }
    }
  }

  /** @param {() => Promise<void>} operation */
  function enqueuePanelOperation(operation) {
    const current = refreshQueue.then(operation);
    refreshQueue = current.catch((error) => {
      logger.error(
        { discordError: discordErrorDetails(error) },
        "Não foi possível atualizar o Score Mundial.",
      );
    });
    return current;
  }

  function refreshFixedPanel() {
    return enqueuePanelOperation(renderFixedPanel);
  }

  function moveFixedPanelToLatest() {
    return enqueuePanelOperation(publishFixedPanelAsLatest);
  }

  function scheduleLatestPanel() {
    if (latestPanelTimer) clearTimeout(latestPanelTimer);
    latestPanelTimer = setTimeout(() => {
      latestPanelTimer = null;
      void moveFixedPanelToLatest();
    }, 350);
    latestPanelTimer.unref();
  }

  /** @param {import("discord.js").Interaction} interaction */
  function isPlayerInteraction(interaction) {
    if (interaction.isChatInputCommand()) {
      return (
        interaction.commandName === "jogador" &&
        interaction.options.getSubcommand(false) === "pesquisar"
      );
    }
    if (!interaction.isButton() && !interaction.isStringSelectMenu()) return false;
    return (
      interaction.customId.startsWith("sopo:profile:") ||
      interaction.customId.startsWith("sopo:ranking:")
    );
  }

  /** @param {import("discord.js").RepliableInteraction} interaction */
  async function acknowledgePlayerInteraction(interaction) {
    const updatesPrivateMessage =
      interaction.isButton() &&
      interaction.customId.startsWith(RANKING_PAGE_PREFIX) &&
      interaction.message.flags.has(MessageFlags.Ephemeral);
    if (updatesPrivateMessage) {
      await interaction.deferUpdate();
    } else {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }
  }

  /** @param {import("discord.js").Interaction} interaction */
  /** Atualiza a foto do Discord do jogador que está interagindo (item 2.2.1). Idempotente e silencioso
   * — é assim que o `discordAvatarUrl` do placar/ranking/pódio se mantém preenchido e atualizado. O
   * método do serviço usa updateMany (não falha se ainda não houver perfil). */
  async function refreshDiscordAvatar(interaction) {
    try {
      await playerService.setDiscordAvatar({
        discordUserId: interaction.user.id,
        discordAvatarUrl: interaction.user.displayAvatarURL({ extension: "png", size: 128 }),
      });
    } catch (error) {
      logger?.warn?.({ err: error }, "jogadores:avatar-refresh");
    }
  }

  /** Backfill único no boot (item 2.2.1): busca no servidor a foto dos jogadores que ainda estão sem
   * `discordAvatarUrl` (perfis antigos ou de quem nunca interagiu depois da coluna existir) e preenche,
   * devagar e tolerante a falhas, para o ranking e o pódio mostrarem as fotos sem depender de cada um
   * interagir de novo. Roda em segundo plano; nunca derruba o boot. */
  async function backfillMissingAvatars() {
    try {
      const players = await playerService.listVisiblePlayers();
      const missing = players.filter((player) => !player.discordAvatarUrl);
      let filled = 0;
      for (const player of missing) {
        try {
          const member = await guild.members.fetch(player.discordUserId);
          await playerService.setDiscordAvatar({
            discordUserId: player.discordUserId,
            discordAvatarUrl: member.displayAvatarURL({ extension: "png", size: 128 }),
          });
          filled += 1;
        } catch {
          // O jogador pode ter saído do servidor, ou é uma falha transitória: ignora e segue.
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      if (filled > 0) {
        logger?.info?.({ filled, missing: missing.length }, "jogadores:avatar-backfill");
      }
    } catch (error) {
      logger?.warn?.({ err: error }, "jogadores:avatar-backfill-falhou");
    }
  }

  async function handleInteraction(interaction) {
    if (
      !interaction.isButton() &&
      !interaction.isStringSelectMenu() &&
      !interaction.isChatInputCommand()
    ) {
      return;
    }
    if (!interaction.inGuild() || interaction.guildId !== guild.id || !interaction.guild) return;

    const locale = resolveInteractionLocale(interaction, config);

    if (!isPlayerInteraction(interaction)) {
      // Um botão, seletor ou comando de barra estranho pode pertencer a outro módulo (ex.:
      // clubes) e será tratado por ele. Só respondemos aqui quando o comando é `/jogador`, mas
      // com uma subopção que este módulo não reconhece (cache desatualizado do cliente Discord);
      // sem esta resposta, esse caso específico fica sem confirmação e o Discord exibe "O
      // aplicativo não respondeu". Qualquer outro nome de comando pertence a outro módulo e deve
      // ser ignorado aqui, senão a resposta deste módulo impede o dono real de responder.
      if (interaction.isChatInputCommand() && interaction.commandName === "jogador") {
        await respondToInteractionSafely({
          interaction,
          payload: {
            content: translate(locale, "system.outdatedCommand"),
          },
          logger,
          context: "jogadores:comando-desconhecido",
        });
      }
      return;
    }

    /** @type {null | (() => void)} */
    let releaseInteraction = null;

    try {
      await acknowledgePlayerInteraction(interaction);
      // Mantém a foto do placar/ranking/pódio sempre atual: toda interação atualiza o avatar do
      // jogador (em segundo plano, sem travar a resposta).
      void refreshDiscordAvatar(interaction);
      scheduleScoreEphemeralDeletion(interaction);
      releaseInteraction = interactionGate.enter(interaction.user.id);
      if (!releaseInteraction) {
        await interaction.editReply({
          content: translate(locale, "system.operationInProgress"),
          embeds: [],
          components: [],
          attachments: [],
        });
        return;
      }

      if (interaction.isChatInputCommand()) {
        // RF geral do projeto: comandos só funcionam no canal designado. `/jogador pesquisar`
        // pertence ao Score Mundial (RF-JOG-003), então só responde a partir de lá — em qualquer
        // outro canal, aponta o canal certo em vez de silenciosamente processar em outro lugar.
        if (interaction.channelId !== config.channelId) {
          await interaction.editReply({
            content: translate(locale, "system.wrongChannel", {
              channelMention: `<#${config.channelId}>`,
            }),
          });
          return;
        }
        const user = interaction.options.getUser("usuario", true);
        await refreshSteam(user.id);
        const profile = await playerService.getProfile(user.id);
        await interaction.editReply(await buildProfilePayload(profile, locale));
        return;
      }

      if (interaction.isButton() && interaction.customId === CREATE_PROFILE) {
        const existing = await playerService
          .getProfile(interaction.user.id)
          .catch((error) =>
            error instanceof PlayerError && error.code === "PLAYER_NOT_FOUND"
              ? null
              : Promise.reject(error),
          );
        if (existing) {
          await interaction.editReply({
            content: translate(locale, "profile.alreadyExists"),
          });
          return;
        }
        await interaction.editReply(buildPositionPrompt(locale, CREATE_POSITION, false));
        return;
      }

      if (interaction.isButton() && interaction.customId === MY_SCORE) {
        await refreshSteam(interaction.user.id);
        const profile = await playerService.getProfile(interaction.user.id);
        await interaction.editReply(await buildProfilePayload(profile, locale));
        return;
      }

      if (interaction.isButton() && interaction.customId === SHOW_CHANGE_POSITION) {
        await interaction.editReply(buildPositionPrompt(locale, CHANGE_POSITION, true));
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(RANKING_PAGE_PREFIX)) {
        const page = rankingPageFromCustomId(interaction.customId);
        const ranking = await playerService.listRanking({ page });
        const payload = await buildEphemeralRankingPayload(ranking, locale);
        const sentMessage = await interaction.editReply({ ...payload, attachments: [] });
        // Um clique vindo do painel público fixo cria uma resposta efêmera nova, agendada acima
        // (linha do `scheduleScoreEphemeralDeletion` logo após o ack) por `interaction.id` só
        // como rede de segurança, pois o id real da mensagem ainda não existia naquele momento.
        // Agora que a mensagem existe, trocamos esse agendamento por um novo, chaveado pelo id
        // real dela — assim o PRÓXIMO clique nessa mesma mensagem (que já chega chaveado por
        // `interaction.message.id`) encontra e reinicia o mesmo prazo, em vez de deixar dois
        // cronômetros independentes apagando a mesma mensagem em momentos diferentes. Quando o
        // clique já era uma atualização da própria mensagem efêmera (página seguinte), o
        // agendamento já foi feito sob o id da mensagem e não há nada sob `interaction.id` para
        // mover.
        const pendingSelfTimer = ephemeralDeletionTimers.get(interaction.id);
        if (sentMessage?.id && pendingSelfTimer) {
          clearTimeout(pendingSelfTimer);
          ephemeralDeletionTimers.delete(interaction.id);
          scheduleScoreEphemeralDeletion(interaction, sentMessage.id);
        }
        return;
      }

      if (
        interaction.isStringSelectMenu() &&
        [CREATE_POSITION, CHANGE_POSITION].includes(interaction.customId)
      ) {
        const position = interaction.values[0];
        if (!position) throw new PlayerError("INVALID_PLAYER_POSITION", "Posição ausente.");
        const creating = interaction.customId === CREATE_POSITION;
        const member = creating ? await interaction.guild.members.fetch(interaction.user.id) : null;
        const profile = creating
          ? await playerService.createProfile({
              discordUserId: interaction.user.id,
              displayName: member?.displayName ?? interaction.user.displayName,
              discordAvatarUrl: interaction.user.displayAvatarURL({ extension: "png", size: 128 }),
              position,
              idempotencyKey: `discord:${interaction.id}:create-profile`,
            })
          : await playerService.changePosition({
              discordUserId: interaction.user.id,
              position,
              idempotencyKey: `discord:${interaction.id}:change-position`,
            });
        const selectedPosition = PLAYER_POSITIONS.find(
          (candidate) => candidate.id === profile.position,
        );
        let roleSynchronized = true;
        try {
          await syncPositionRoles(interaction.guild, interaction.user.id, profile.position, config);
        } catch (error) {
          roleSynchronized = false;
          logger.error(
            { discordError: discordErrorDetails(error), playerId: profile.id },
            "Falha ao sincronizar o cargo de posição.",
          );
        }
        const positionName = selectedPosition ? localizedName(selectedPosition, locale) : undefined;
        const translationKey = creating
          ? roleSynchronized
            ? "profile.created"
            : "profile.createdRolePending"
          : roleSynchronized
            ? "profile.changed"
            : "profile.changedRolePending";
        const playerView = await playerService.getProfile(interaction.user.id);
        const profilePayload = await buildProfilePayload(playerView, locale);
        await interaction.editReply({
          ...profilePayload,
          content: translate(locale, translationKey, { position: positionName ?? position }),
          attachments: [],
        });
        await refreshFixedPanel();
        return;
      }

      await interaction.editReply({
        content: translate(locale, "system.outdatedButton"),
        embeds: [],
        components: [],
        attachments: [],
      });
    } catch (error) {
      const key =
        error instanceof PlayerError && error.code === "PLAYER_NOT_FOUND"
          ? "profile.notFound"
          : error instanceof PlayerError && error.code === "PLAYER_ALREADY_EXISTS"
            ? "profile.alreadyExists"
            : error instanceof PlayerError && error.code === "PLAYER_POSITION_LOCKED"
              ? "profile.positionLocked"
              : "system.unexpectedError";
      if (!(error instanceof PlayerError)) {
        logger.error(
          { discordError: discordErrorDetails(error) },
          "Erro ao responder uma interação de jogadores.",
        );
      }
      await respondToInteractionSafely({
        interaction,
        payload: {
          content: translate(locale, key),
          embeds: [],
          components: [],
          attachments: [],
        },
        logger,
        context: "jogadores",
      });
    } finally {
      releaseInteraction?.();
    }
  }

  /** @param {import("discord.js").GuildMember | import("discord.js").PartialGuildMember} member */
  async function handleMemberRemove(member) {
    if (member.guild.id !== guild.id) return;
    try {
      const anonymized = await playerService.anonymizeProfile({
        discordUserId: member.id,
        idempotencyKey: `discord:member-remove:${guild.id}:${member.id}:${member.joinedTimestamp ?? Date.now()}`,
      });
      if (anonymized) await refreshFixedPanel();
    } catch (error) {
      logger.error(
        { discordError: discordErrorDetails(error), discordUserId: member.id },
        "Falha ao anonimizar jogador removido.",
      );
    }
  }

  /** @param {import("discord.js").Message | import("discord.js").PartialMessage} message */
  async function handleMessageDelete(message) {
    if (message.guildId !== guild.id || message.channelId !== config.channelId) return;
    const panel = await playerRepository.getRankingPanel(guild.id);
    if (panel?.messageId === message.id) await refreshFixedPanel();
  }

  /** @param {import("discord.js").Message} message */
  function handleMessageCreate(message) {
    if (message.guildId !== guild.id || message.channelId !== config.channelId) return;
    if (message.author.id === client.user?.id) return;
    scheduleLatestPanel();
  }

  const onInteractionCreate = protectDiscordEvent(handleInteraction, {
    logger,
    eventName: "jogadores:interactionCreate",
  });
  const onGuildMemberRemove = protectDiscordEvent(handleMemberRemove, {
    logger,
    eventName: "jogadores:guildMemberRemove",
  });
  const onMessageDelete = protectDiscordEvent(handleMessageDelete, {
    logger,
    eventName: "jogadores:messageDelete",
  });

  return Object.freeze({
    async start() {
      await registerPlayerCommand(guild);
      await moveFixedPanelToLatest();
      client.on(Events.InteractionCreate, onInteractionCreate);
      client.on(Events.GuildMemberRemove, onGuildMemberRemove);
      client.on(Events.MessageCreate, handleMessageCreate);
      client.on(Events.MessageDelete, onMessageDelete);
      const interval = setInterval(() => void refreshFixedPanel(), 5 * 60 * 1_000);
      interval.unref();
      // Preenche as fotos que faltam (perfis antigos) em segundo plano, sem bloquear o boot.
      void backfillMissingAvatars();

      return () => {
        clearInterval(interval);
        if (latestPanelTimer) clearTimeout(latestPanelTimer);
        for (const timer of ephemeralDeletionTimers.values()) clearTimeout(timer);
        ephemeralDeletionTimers.clear();
        interactionGate.clear();
        client.off(Events.InteractionCreate, onInteractionCreate);
        client.off(Events.GuildMemberRemove, onGuildMemberRemove);
        client.off(Events.MessageCreate, handleMessageCreate);
        client.off(Events.MessageDelete, onMessageDelete);
      };
    },
  });
}
