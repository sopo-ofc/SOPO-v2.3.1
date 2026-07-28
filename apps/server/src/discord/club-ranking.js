import { formatClubCountry, LEAGUE_ORDER } from "@sopo/core";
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
  StringSelectMenuBuilder,
} from "discord.js";
import { discordErrorDetails } from "./error-details.js";
import {
  createInteractionGate,
  protectDiscordEvent,
  respondToInteractionSafely,
} from "./interaction-safety.js";
import { renderClubRankingCard } from "./visuals.js";

const CLUB_RANKING_PAGE_PREFIX = "sopo:club-ranking:page:";
const CLUB_LOOKUP_CUSTOM_ID = "sopo:club-ranking:lookup";
const WAITLIST_PAGE_SIZE = 10;
export const CLUB_RANKING_EPHEMERAL_TTL_MS = 60 * 1_000;

/** @typedef {ReturnType<typeof import("@sopo/core").createLeagueService>} LeagueService */
/** @typedef {Awaited<ReturnType<LeagueService["listActiveClubsForRanking"]>>[number]} ClubForRanking */
/** @typedef {Awaited<ReturnType<LeagueService["listMonthlyClosingsForClub"]>>} MonthlyClosings */
/** @typedef {{ channelId: string }} ClubRankingConfig */

/**
 * Painel público fixo do Ranking de Clubes: visto por todo mundo ao mesmo tempo, então é sempre
 * trilíngue (inglês, português, espanhol, nessa ordem) — diferente do Score Mundial de jogadores,
 * aqui não existe resolução de um único idioma por cargo em nenhum ponto do módulo.
 * @param {import("discord.js").RepliableInteraction} interaction
 * @param {{ delay?: number, onError?: (error: unknown) => void, onSettled?: (timer: NodeJS.Timeout) => void }} [options]
 */
export function scheduleInteractionReplyDeletion(
  interaction,
  { delay = CLUB_RANKING_EPHEMERAL_TTL_MS, onError = () => {}, onSettled = () => {} } = {},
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
 * Mesma lógica de `resolveEphemeralReplyKey` do painel de jogadores (veja o comentário lá): um
 * clique de paginação na PRÓPRIA resposta privada anterior reaproveita essa mensagem como chave;
 * qualquer outro clique (inclusive o primeiro, a partir do painel público fixo) usa o id da
 * interação, para não cancelar por engano o apagamento agendado da resposta de outra pessoa.
 * @param {import("discord.js").RepliableInteraction} interaction
 */
export function resolveClubRankingEphemeralReplyKey(interaction) {
  const updatesExistingEphemeralReply =
    interaction.isButton() &&
    interaction.customId.startsWith(CLUB_RANKING_PAGE_PREFIX) &&
    interaction.message.flags.has(MessageFlags.Ephemeral);
  return updatesExistingEphemeralReply ? interaction.message.id : interaction.id;
}

/**
 * @param {"first" | "previous" | "refresh" | "next" | "last"} action
 * @param {number} page
 */
function clubRankingPageCustomId(action, page) {
  return `${CLUB_RANKING_PAGE_PREFIX}${action}:${page}`;
}

/** @param {string} customId */
function clubRankingPageFromCustomId(customId) {
  const lastPart = customId.slice(CLUB_RANKING_PAGE_PREFIX.length).split(":").at(-1);
  const page = Number(lastPart);
  if (!Number.isInteger(page) || page < 1) {
    throw new Error(`Página inválida no componente do Ranking de Clubes: ${customId}.`);
  }
  return page;
}

/**
 * Junta um bloco de texto (descrição, corpo de mensagem) nas 3 línguas, na ordem inglês →
 * português → espanhol, cada um envolto pela bandeira do país correspondente. Mesmo formato de
 * `trilingualBlock` em `clubs.js`.
 * @param {string} english @param {string} portuguese @param {string} spanish
 */
function trilingualBlock(english, portuguese, spanish) {
  return `🇺🇸 ${english}\n\n🇧🇷 ${portuguese}\n\n🇪🇸 ${spanish}`;
}

/**
 * Versão compacta (sem bandeira duplicada no fim de cada idioma) para lugares com limite de
 * caracteres curto (ex.: placeholder de menu de seleção). Mesmo formato de `trilingualCompact`
 * em `clubs.js`.
 * @param {string} english @param {string} portuguese @param {string} spanish
 */
function trilingualCompact(english, portuguese, spanish) {
  return `🇺🇸${english} 🇧🇷${portuguese} 🇪🇸${spanish}`;
}

// Rótulos do painel/detalhe de clube em inglês (1.15.20): chrome de painel, mesma regra do resto.
const LABELS = Object.freeze({
  league: "League",
  founder: "Founder",
  directors: "Directors",
  points: "Points",
  titles: "Titles (all-time)",
  history: "Monthly History",
});

// Nomes das ligas SEMPRE em inglês no painel do Discord (pedido do projeto); o site mostra
// traduzido pelas chaves `league.*`. Os valores do enum (LEAGUE_A…) continuam os mesmos — só a
// exibição mudou.
const LEAGUE_LABELS = Object.freeze({
  LEAGUE_A: "Supreme League (1st Division)",
  LEAGUE_B: "Elite League (2nd Division)",
  LEAGUE_C: "Access League (3rd Division)",
  LEAGUE_D: "Base League (4th Division)",
  // Bacia dos excedentes: clubes que não cabem nas quatro ligas. O enum segue `WAITING_LEAGUE_D`.
  WAITING_LEAGUE_D: "No league",
});

/**
 * Agrupa os clubes ativos (já ordenados por `clubPoints` desc, `name` asc pelo repositório) pela
 * liga a que pertencem. Qualquer clube com uma liga desconhecida cai na lista de espera, como
 * rede de segurança (nunca deve acontecer com os dados reais).
 * @param {ClubForRanking[] | null | undefined} clubs
 */
export function groupClubsByLeague(clubs) {
  const grouped = {
    LEAGUE_A: /** @type {ClubForRanking[]} */ ([]),
    LEAGUE_B: /** @type {ClubForRanking[]} */ ([]),
    LEAGUE_C: /** @type {ClubForRanking[]} */ ([]),
    LEAGUE_D: /** @type {ClubForRanking[]} */ ([]),
    WAITING_LEAGUE_D: /** @type {ClubForRanking[]} */ ([]),
  };
  for (const club of clubs ?? []) {
    const bucket = /** @type {Record<string, ClubForRanking[]>} */ (grouped)[club.league];
    if (bucket) bucket.push(club);
    else grouped.WAITING_LEAGUE_D.push(club);
  }
  return grouped;
}

/** @param {number} waitlistCount */
export function countWaitlistPages(waitlistCount) {
  return Math.max(1, Math.ceil(waitlistCount / WAITLIST_PAGE_SIZE));
}

/** @param {number} waitlistCount */
export function countClubRankingPages(waitlistCount) {
  return LEAGUE_ORDER.length + countWaitlistPages(waitlistCount);
}

/**
 * Monta os dados de UMA página do painel (4 páginas fixas de liga, cada uma cabendo inteira numa
 * única página já que uma liga tem no máximo 8 clubes, seguidas das páginas da lista de espera,
 * em grupos de 10).
 * @param {ClubForRanking[] | null | undefined} clubs
 * @param {number} page
 * @param {{ now?: Date }} [options]
 */
export function buildClubRankingPage(clubs, page, { now = new Date() } = {}) {
  const grouped = groupClubsByLeague(clubs);
  const waitlist = grouped.WAITING_LEAGUE_D;
  const totalPages = countClubRankingPages(waitlist.length);
  const requestedPage = Number.isInteger(page) && page > 0 ? page : 1;
  const safePage = Math.min(Math.max(1, requestedPage), totalPages);
  const generatedAt = now.toISOString();

  if (safePage <= LEAGUE_ORDER.length) {
    const league = /** @type {"LEAGUE_A" | "LEAGUE_B" | "LEAGUE_C" | "LEAGUE_D"} */ (
      LEAGUE_ORDER[safePage - 1]
    );
    return {
      page: safePage,
      totalPages,
      kind: /** @type {const} */ ("league"),
      league,
      items: grouped[league],
      generatedAt,
    };
  }

  const waitlistPage = safePage - LEAGUE_ORDER.length;
  const start = (waitlistPage - 1) * WAITLIST_PAGE_SIZE;
  return {
    page: safePage,
    totalPages,
    kind: /** @type {const} */ ("waitlist"),
    waitlistPage,
    waitlistTotalPages: totalPages - LEAGUE_ORDER.length,
    waitlistStartRank: start + 1,
    totalWaitlistItems: waitlist.length,
    items: waitlist.slice(start, start + WAITLIST_PAGE_SIZE),
    generatedAt,
  };
}

/** @param {{ isFounder: boolean, isDirector: boolean, profile: { displayName: string | null, discordUserId: string | null } | null } | undefined} membership */
function formatMember(membership) {
  const profile = membership?.profile;
  if (profile?.discordUserId) return `<@${profile.discordUserId}>`;
  if (profile?.displayName) return escapeMarkdown(profile.displayName);
  return "—";
}

/** @param {ClubForRanking["memberships"] | null | undefined} memberships */
function resolveFounder(memberships) {
  return formatMember((memberships ?? []).find((membership) => membership.isFounder));
}

/** @param {ClubForRanking["memberships"] | null | undefined} memberships */
function resolveDirectors(memberships) {
  return (memberships ?? [])
    .filter((membership) => membership.isDirector)
    .slice(0, 2)
    .map(formatMember);
}

/**
 * Versão em texto puro (sem menção `<@id>`) de {@link formatMember}, usada só no cartão de
 * imagem do painel: o Canvas desenha texto literal e não resolve menções do Discord.
 * @param {{ profile: { displayName: string | null } | null } | undefined} membership
 */
function visualMemberName(membership) {
  return membership?.profile?.displayName?.trim() || "—";
}

/** @param {ClubForRanking["memberships"] | null | undefined} memberships */
function resolveFounderVisualName(memberships) {
  return visualMemberName((memberships ?? []).find((membership) => membership.isFounder));
}

/** @param {ClubForRanking["memberships"] | null | undefined} memberships */
function resolveDirectorVisualNames(memberships) {
  return (memberships ?? [])
    .filter((membership) => membership.isDirector)
    .slice(0, 2)
    .map(visualMemberName);
}

/** @param {ClubForRanking} club */
function clubDisplayName(club) {
  return club.name
    ? escapeMarkdown(club.name)
    : trilingualCompact("Unnamed club", "Clube sem nome", "Club sin nombre");
}

/** @param {ReturnType<typeof buildClubRankingPage>} pageData */
function clubRankingControls(pageData) {
  const components = [
    new ActionRowBuilder()
      .addComponents(
        new ButtonBuilder()
          .setCustomId(clubRankingPageCustomId("first", 1))
          .setEmoji("⏮️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(pageData.page <= 1),
        new ButtonBuilder()
          .setCustomId(clubRankingPageCustomId("previous", Math.max(1, pageData.page - 1)))
          .setEmoji("◀️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(pageData.page <= 1),
        new ButtonBuilder()
          .setCustomId(clubRankingPageCustomId("refresh", pageData.page))
          .setEmoji("🔄")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(
            clubRankingPageCustomId("next", Math.min(pageData.totalPages, pageData.page + 1)),
          )
          .setEmoji("▶️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(pageData.page >= pageData.totalPages),
        new ButtonBuilder()
          .setCustomId(clubRankingPageCustomId("last", pageData.totalPages))
          .setEmoji("⏭️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(pageData.page >= pageData.totalPages),
      )
      .toJSON(),
  ];

  if (pageData.items.length > 0) {
    components.push(
      new ActionRowBuilder()
        .addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(CLUB_LOOKUP_CUSTOM_ID)
            .setPlaceholder(trilingualCompact("View club", "Ver clube", "Ver club"))
            .setMinValues(1)
            .setMaxValues(1)
            .addOptions(
              pageData.items.slice(0, 25).map((club) => ({
                label: (club.name ?? "—").slice(0, 100),
                value: club.id,
                description: `${club.clubPoints} pts`.slice(0, 100),
              })),
            ),
        )
        .toJSON(),
    );
  }

  return components;
}

/**
 * Constrói o embed + componentes de UMA página do painel (compartilhado tanto pelo painel público
 * fixo quanto pelas respostas privadas de paginação — os dois são idênticos aqui, já que não há
 * resolução de idioma único para diferenciar). O placar em si é uma imagem gerada, no mesmo
 * formato do Score Mundial de jogadores (`renderRankingCard`/`buildFixedRankingPayload` em
 * `player-ranking.js`), em vez de campos de texto no embed — pedido explicitamente para as duas
 * ligas usarem a mesma apresentação.
 * @param {ReturnType<typeof buildClubRankingPage>} pageData
 */
export async function buildClubRankingPagePayload(pageData) {
  const isWaitlist = pageData.kind === "waitlist";
  const sectionLabel = isWaitlist
    ? LEAGUE_LABELS.WAITING_LEAGUE_D
    : LEAGUE_LABELS[/** @type {"LEAGUE_A" | "LEAGUE_B" | "LEAGUE_C" | "LEAGUE_D"} */ (pageData.league)];

  const items = pageData.items.map((club, index) => ({
    rank: isWaitlist ? (pageData.waitlistStartRank ?? 1) + index : index + 1,
    // Nome cru (sem `escapeMarkdown` de `clubDisplayName`, que é só para texto de embed): o
    // Canvas desenha caracteres literalmente, então uma barra invertida de escape apareceria
    // riscada na imagem. `renderClubRankingCard`/`visualDisplayName` já cuidam do nome vazio.
    name: club.name ?? "",
    crestUrl: club.crestUrl ?? null,
    founderName: resolveFounderVisualName(club.memberships),
    directorNames: resolveDirectorVisualNames(club.memberships),
    points: club.clubPoints,
    titles: club.championshipTitles ?? 0,
  }));

  // Rodapé em inglês (1.15.20): rodapé de embed não quebra linha, então em vez dos três idiomas na
  // mesma linha fica só o inglês, como o restante do chrome do painel.
  const footerText = isWaitlist
    ? `No league page ${pageData.waitlistPage}/${pageData.waitlistTotalPages}`
    : `Page ${pageData.page}/${pageData.totalPages}`;

  const fileName = `sopo-ranking-clubes-pagina-${pageData.page}.png`;
  const image = await renderClubRankingCard({
    items,
    page: pageData.page,
    totalPages: pageData.totalPages,
    sectionLabel,
    generatedAt: pageData.generatedAt,
  });

  const embed = new EmbedBuilder()
    .setColor(0x12b886)
    .setTitle("🏆 Club Ranking")
    .setImage(`attachment://${fileName}`)
    .setFooter({ text: footerText })
    .setTimestamp(new Date(pageData.generatedAt));

  return {
    embeds: [embed.toJSON()],
    components: clubRankingControls(pageData),
    files: [new AttachmentBuilder(image, { name: fileName })],
    allowedMentions: { parse: [] },
  };
}

/** @param {{ closingMonth: string, leagueBefore: string, leagueAfter: string, movement: string, pointsFinal: number, positionInLeague: number, titles: number, matchWins: number, goalsFor: number, goalsAgainst: number, tieBreakNote: string | null }} closing */
function formatClosingRow(closing) {
  const tieBreak = closing.tieBreakNote ? ` • ${closing.tieBreakNote}` : "";
  return (
    `**${closing.closingMonth}** — ${LEAGUE_LABELS[closing.leagueBefore] ?? closing.leagueBefore ?? "—"} → ${LEAGUE_LABELS[closing.leagueAfter] ?? closing.leagueAfter ?? "—"} ` +
    `(${closing.movement ?? "—"}) • ${closing.pointsFinal ?? 0} pts • #${closing.positionInLeague ?? "—"} ` +
    `• 🏆${closing.titles ?? 0} • ✅${closing.matchWins ?? 0} • ⚽${closing.goalsFor ?? 0}-${closing.goalsAgainst ?? 0}${tieBreak}`
  );
}

/**
 * Visão de detalhe (consulta de clube) mostrada de forma privada: nome, fundador, diretores,
 * pontos mensais, liga e o histórico de fechamentos mensais (ou o aviso trilíngue de que ainda
 * não há histórico, já que os torneios ainda não existem).
 * @param {ClubForRanking} club
 * @param {MonthlyClosings} closings
 */
export function buildClubDetailPayload(club, closings) {
  const founder = resolveFounder(club.memberships);
  const directors = resolveDirectors(club.memberships);
  const leagueLabel =
    /** @type {Record<string, string>} */ (LEAGUE_LABELS)[club.league] ??
    LEAGUE_LABELS.WAITING_LEAGUE_D;

  const countryLabel = formatClubCountry(club.country)?.label ?? null;

  const embed = new EmbedBuilder()
    .setColor(0x228be6)
    .setTitle(clubDisplayName(club))
    .setDescription(
      [
        `${LABELS.league}\n${leagueLabel}`,
        ...(countryLabel ? [`🌎 Country\n${countryLabel}`] : []),
        `${LABELS.founder}\n${founder}`,
        `${LABELS.directors}\n${directors.length > 0 ? directors.join(", ") : "—"}`,
        `${LABELS.points}\n${club.clubPoints}`,
        `${LABELS.titles}\n🏆 ${club.championshipTitles ?? 0}`,
      ].join("\n\n"),
    )
    .setTimestamp(new Date());

  const list = closings ?? [];
  const historyBody =
    list.length === 0
      ? trilingualBlock(
          "No history yet.",
          "Ainda não há histórico.",
          "Todavía no hay historial.",
        )
      : list
          .slice(0, 10)
          .map((closing) => formatClosingRow(closing))
          .join("\n")
          .slice(0, 1_024);
  embed.addFields({ name: LABELS.history, value: historyBody });

  return { embeds: [embed.toJSON()], components: [], allowedMentions: { parse: [] } };
}

/**
 * @param {{
 *   client: import("discord.js").Client,
 *   guild: import("discord.js").Guild,
 *   config: ClubRankingConfig,
 *   leagueService: LeagueService,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} dependencies
 */
export function createClubRankingController({ client, guild, config, leagueService, logger }) {
  let refreshQueue = Promise.resolve();
  /** @type {NodeJS.Timeout | null} */
  let latestPanelTimer = null;
  /** @type {Map<string, NodeJS.Timeout>} */
  const ephemeralDeletionTimers = new Map();
  const interactionGate = createInteractionGate();

  /**
   * @param {import("discord.js").RepliableInteraction} interaction
   * @param {string} [overrideKey]
   */
  function scheduleClubRankingEphemeralDeletion(interaction, overrideKey) {
    if (interaction.channelId !== config.channelId) return;
    const replyKey = overrideKey ?? resolveClubRankingEphemeralReplyKey(interaction);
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
            "Não foi possível apagar uma resposta privada do Ranking de Clubes.",
          );
        }
      },
    });
    ephemeralDeletionTimers.set(replyKey, timer);
  }

  async function fetchClubRankingChannel() {
    const channelId = config.channelId;
    if (!channelId) throw new Error("Canal do Ranking de Clubes não configurado.");
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased() || !("send" in channel)) {
      throw new Error("O canal configurado para o Ranking de Clubes não aceita mensagens.");
    }
    if ("permissionsFor" in channel) {
      const botMember = guild.members.me ?? (await guild.members.fetchMe());
      const permissions = channel.permissionsFor(botMember);
      const requiredPermissions = /** @type {Array<[bigint, string]>} */ ([
        [PermissionFlagsBits.ViewChannel, "View Channels / Ver canais"],
        [PermissionFlagsBits.SendMessages, "Send Messages / Enviar mensagens"],
        [PermissionFlagsBits.EmbedLinks, "Embed Links / Inserir links"],
        [PermissionFlagsBits.ReadMessageHistory, "Read Message History / Ver histórico"],
      ]);
      const missingPermissions = requiredPermissions
        .filter(([permission]) => !permissions?.has(permission))
        .map(([, name]) => name);
      if (missingPermissions.length > 0) {
        throw new Error(
          `Permissões ausentes no canal do Ranking de Clubes: ${missingPermissions.join(", ")}.`,
        );
      }
    }
    return { channel, channelId };
  }

  /** @param {number} page */
  async function loadPage(page) {
    const clubs = await leagueService.listActiveClubsForRanking(guild.id);
    return buildClubRankingPage(clubs, page);
  }

  async function renderFixedPanel() {
    const { channel, channelId } = await fetchClubRankingChannel();
    const pageData = await loadPage(1);
    const payload = await buildClubRankingPagePayload(pageData);
    const savedPanel = await leagueService.getRankingPanel(guild.id);
    if (savedPanel?.channelId === channelId) {
      try {
        const existingMessage = await channel.messages.fetch(savedPanel.messageId);
        await existingMessage.edit({ ...payload, attachments: [] });
        return;
      } catch (error) {
        logger.warn(
          { discordError: discordErrorDetails(error) },
          "O painel anterior do Ranking de Clubes não pôde ser atualizado; o SOPO irá recriá-lo.",
        );
      }
    }

    const message = await channel.send(payload);
    await leagueService.saveRankingPanel({
      guildId: guild.id,
      channelId,
      messageId: message.id,
      recovered: Boolean(savedPanel),
    });
  }

  async function publishFixedPanelAsLatest() {
    const { channel, channelId } = await fetchClubRankingChannel();
    const pageData = await loadPage(1);
    const payload = await buildClubRankingPagePayload(pageData);
    const previousPanel = await leagueService.getRankingPanel(guild.id);
    const message = await channel.send(payload);
    await leagueService.saveRankingPanel({
      guildId: guild.id,
      channelId,
      messageId: message.id,
      recovered: false,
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
            "O novo painel do Ranking de Clubes foi publicado, mas o painel anterior não pôde ser removido.",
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
        "Não foi possível atualizar o Ranking de Clubes.",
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
  function isClubRankingInteraction(interaction) {
    if (!interaction.isButton() && !interaction.isStringSelectMenu()) return false;
    return (
      interaction.customId.startsWith(CLUB_RANKING_PAGE_PREFIX) ||
      interaction.customId === CLUB_LOOKUP_CUSTOM_ID
    );
  }

  /** @param {import("discord.js").RepliableInteraction} interaction */
  async function acknowledgeClubRankingInteraction(interaction) {
    const updatesPrivateMessage =
      interaction.isButton() &&
      interaction.customId.startsWith(CLUB_RANKING_PAGE_PREFIX) &&
      interaction.message.flags.has(MessageFlags.Ephemeral);
    if (updatesPrivateMessage) {
      await interaction.deferUpdate();
    } else {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }
  }

  /** @param {import("discord.js").Interaction} interaction */
  async function handleInteraction(interaction) {
    if (!interaction.isButton() && !interaction.isStringSelectMenu()) return;
    if (!interaction.inGuild() || interaction.guildId !== guild.id || !interaction.guild) return;
    if (!isClubRankingInteraction(interaction)) return;

    /** @type {null | (() => void)} */
    let releaseInteraction = null;

    try {
      await acknowledgeClubRankingInteraction(interaction);
      scheduleClubRankingEphemeralDeletion(interaction);
      releaseInteraction = interactionGate.enter(interaction.user.id);
      if (!releaseInteraction) {
        await interaction.editReply({
          content: trilingualBlock(
            "There is already an operation in progress for you. Please wait.",
            "Já existe uma operação em andamento para você. Aguarde.",
            "Ya hay una operación en curso para usted. Espere.",
          ),
          embeds: [],
          components: [],
          attachments: [],
        });
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(CLUB_RANKING_PAGE_PREFIX)) {
        const page = clubRankingPageFromCustomId(interaction.customId);
        const pageData = await loadPage(page);
        const payload = await buildClubRankingPagePayload(pageData);
        const sentMessage = await interaction.editReply({ ...payload, attachments: [] });
        // Mesmo reagendamento pelo id real da mensagem usado no painel de jogadores: o primeiro
        // clique (a partir do painel público fixo) agenda sob `interaction.id` como rede de
        // segurança; assim que a mensagem privada existe, movemos o agendamento para o id dela,
        // para que o PRÓXIMO clique (já chaveado por `interaction.message.id`) reinicie o mesmo
        // prazo em vez de deixar dois cronômetros independentes.
        const pendingSelfTimer = ephemeralDeletionTimers.get(interaction.id);
        if (sentMessage?.id && pendingSelfTimer) {
          clearTimeout(pendingSelfTimer);
          ephemeralDeletionTimers.delete(interaction.id);
          scheduleClubRankingEphemeralDeletion(interaction, sentMessage.id);
        }
        return;
      }

      if (interaction.isStringSelectMenu() && interaction.customId === CLUB_LOOKUP_CUSTOM_ID) {
        const clubId = interaction.values[0];
        const clubs = await leagueService.listActiveClubsForRanking(guild.id);
        const club = clubs.find((candidate) => candidate.id === clubId);
        if (!club) {
          await interaction.editReply({
            content: trilingualBlock(
              "This club is no longer available.",
              "Este clube não está mais disponível.",
              "Este club ya no está disponible.",
            ),
            embeds: [],
            components: [],
            attachments: [],
          });
          return;
        }
        const closings = await leagueService.listMonthlyClosingsForClub(club.id);
        await interaction.editReply({ ...buildClubDetailPayload(club, closings), attachments: [] });
        return;
      }

      await interaction.editReply({
        content: trilingualBlock(
          "This button belongs to an earlier version of the panel. Please use the current one.",
          "Este botão pertence a uma versão anterior do painel. Use o painel atual.",
          "Este botón pertenece a una versión anterior del panel. Use el panel actual.",
        ),
        embeds: [],
        components: [],
        attachments: [],
      });
    } catch (error) {
      logger.error(
        { discordError: discordErrorDetails(error) },
        "Erro ao responder uma interação do Ranking de Clubes.",
      );
      await respondToInteractionSafely({
        interaction,
        payload: {
          content: trilingualBlock(
            "Something went wrong. Please try again.",
            "Algo deu errado. Tente novamente.",
            "Algo salió mal. Inténtalo de nuevo.",
          ),
          embeds: [],
          components: [],
          attachments: [],
        },
        logger,
        context: "ranking-clubes",
      });
    } finally {
      releaseInteraction?.();
    }
  }

  /** @param {import("discord.js").Message | import("discord.js").PartialMessage} message */
  async function handleMessageDelete(message) {
    if (message.guildId !== guild.id || message.channelId !== config.channelId) return;
    const panel = await leagueService.getRankingPanel(guild.id);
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
    eventName: "ranking-clubes:interactionCreate",
  });
  const onMessageDelete = protectDiscordEvent(handleMessageDelete, {
    logger,
    eventName: "ranking-clubes:messageDelete",
  });

  return Object.freeze({
    async start() {
      await moveFixedPanelToLatest();
      client.on(Events.InteractionCreate, onInteractionCreate);
      client.on(Events.MessageCreate, handleMessageCreate);
      client.on(Events.MessageDelete, onMessageDelete);
      // Mesmo intervalo de segurança usado pelo painel de jogadores (`player-ranking.js`): a
      // recriação imediata acontece via `handleMessageDelete`; este laço periódico é só a rede de
      // segurança para os casos em que o evento de exclusão não chega (ex.: bot offline na hora).
      const interval = setInterval(() => void refreshFixedPanel(), 5 * 60 * 1_000);
      interval.unref();

      return () => {
        clearInterval(interval);
        if (latestPanelTimer) clearTimeout(latestPanelTimer);
        for (const timer of ephemeralDeletionTimers.values()) clearTimeout(timer);
        ephemeralDeletionTimers.clear();
        interactionGate.clear();
        client.off(Events.InteractionCreate, onInteractionCreate);
        client.off(Events.MessageCreate, handleMessageCreate);
        client.off(Events.MessageDelete, onMessageDelete);
      };
    },
  });
}
