import {
  assertEnrollmentEligible,
  assertLineup,
  CHAMPIONSHIP_MAX_RESERVES,
  CHAMPIONSHIP_ROOM_NAME,
  ChampionshipError,
  championshipMaxClubs,
  championshipMinMembers,
  championshipStarterCount,
  computeLeagueStandings,
  generateChampionshipRoomPassword,
  isTerminalChampionshipState,
  legSlotsForTie,
  resolveTieWinner,
  shouldFreezeEnrollmentsForFormat,
  tieOfSlot,
  topClubIdsFromStandings,
  validateChampionshipSchedule,
} from "@sopo/core";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  Events,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  roleMention,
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
import { trilingualEmbeds } from "./trilingual-embeds.js";

const PREFIX = "sopo:champ:";
const CHAMP_COLOR = 0xf1c40f;
const SLOT_ORDER = ["A1", "A2", "AF", "B1", "B2", "BF", "GF"];
/** Rótulo humano de cada posição da chave. */
const SLOT_LABELS = {
  A1: "Lado A — Jogo 1",
  A2: "Lado A — Jogo 2",
  AF: "Lado A — Final",
  B1: "Lado B — Jogo 1",
  B2: "Lado B — Jogo 2",
  BF: "Lado B — Final",
  GF: "Grande Final",
};
const FORMAT_LABELS = {
  KNOCKOUT: "Mata-Mata",
  ROUND_ROBIN: "Ida e Volta",
  HYBRID: "Ida e Volta + Mata-Mata",
};
/** Slot de uma rodada de liga: RxxMy (rodada e número do jogo). */
const LEAGUE_SLOT = /^R(\d+)M(\d+)$/;

/**
 * Rótulo de um jogo, cobrindo os três tipos de chave (2.0.0): a liga (`RxxMy` → rodada e jogo), o
 * mata-mata de ida e volta (a volta ganha o sufixo "(volta)") e o de jogo único legado (inalterado).
 * @param {string} slot
 */
function slotLabel(slot) {
  const league = LEAGUE_SLOT.exec(slot);
  if (league) return `Rodada ${Number(league[1])} — Jogo ${Number(league[2])}`;
  const tie = tieOfSlot(slot);
  const base = SLOT_LABELS[tie] ?? tie;
  return slot === tie ? base : `${base} (volta)`;
}

/**
 * Ordem estável de exibição: a chave segue a ordem do plano (com a ida antes da volta de cada
 * confronto) e a liga segue rodada e número do jogo. @param {string} slot @returns {[number, number, number]}
 */
function slotSortKey(slot) {
  const league = LEAGUE_SLOT.exec(slot);
  if (league) return [1, Number(league[1]), Number(league[2])];
  const tie = tieOfSlot(slot);
  const index = SLOT_ORDER.indexOf(tie);
  return [0, index < 0 ? 99 : index, slot === tie ? 0 : 1];
}

/** @param {{ slot: string }} a @param {{ slot: string }} b */
function bySlotOrder(a, b) {
  const left = slotSortKey(a.slot);
  const right = slotSortKey(b.slot);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/** Interpreta o formato digitado no modal de criação. @param {string} raw */
function parseFormatInput(raw) {
  const value = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-_]/g, "");
  if (!value) return "KNOCKOUT";
  if (["LIGA", "ROUNDROBIN", "RR", "L", "PONTOSCORRIDOS", "LEAGUE", "IDAEVOLTA"].includes(value))
    return "ROUND_ROBIN";
  if (["MATAMATA", "KNOCKOUT", "MM", "K", "COPA"].includes(value)) return "KNOCKOUT";
  if (
    ["HIBRIDO", "HYBRID", "HIBRIDA", "H", "MISTO", "IDAEVOLTAMATAMATA", "LIGAMATAMATA"].includes(
      value,
    )
  )
    return "HYBRID";
  throw new ChampionshipError(
    "INVALID_FORMAT",
    "Formato inválido: escreva MATA-MATA, IDA E VOLTA ou HÍBRIDO.",
  );
}

/** Um campeonato usa a chave de ida e volta quando existe algum slot de volta. @param {any} championship */
function isTwoLeggedBracket(championship) {
  return championship.matches.some(
    /** @param {any} match */ (match) => match.slot !== tieOfSlot(match.slot),
  );
}
const LANGUAGE_LABELS = { EN: "🇺🇸 English", ES_BR: "🇧🇷🇪🇸 ES - BR", EU: "🇪🇺 EU" };
const DECISION_LABELS = {
  REGULATION: "tempo normal",
  GOLDEN_GOAL: "gol de ouro",
  PENALTIES: "pênaltis",
  WALKOVER: "W.O.",
};

/** @param {string} english @param {string} portuguese @param {string} spanish */
function trilingualBlock(english, portuguese, spanish) {
  return `🇺🇸 ${english}\n\n🇧🇷 ${portuguese}\n\n🇪🇸 ${spanish}`;
}

/** Mensagem de erro trilíngue para respostas pessoais. @param {unknown} error */
function championshipErrorMessage(error) {
  const portuguese =
    error instanceof ChampionshipError ? error.message : "Algo deu errado. Tente novamente.";
  return trilingualBlock(
    "The action could not be completed. Check the details and try again.",
    portuguese,
    "No se pudo completar la acción. Revisa los detalles e inténtalo de nuevo.",
  );
}

/** @param {any} club */
function clubName(club) {
  return club?.name ?? "Clube";
}

/**
 * Converte um horário digitado no Horário de Brasília (`AAAA-MM-DD HH:MM`) para um instante UTC. O
 * Brasil não observa horário de verão desde 2019, então o deslocamento é fixo de −03:00.
 * @param {string} raw @returns {Date}
 */
function parseBrasiliaTime(raw) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(raw.trim());
  if (!match) {
    throw new ChampionshipError(
      "INVALID_INPUT",
      "Use o formato AAAA-MM-DD HH:MM (Horário de Brasília).",
    );
  }
  const [, y, mo, d, h, mi] = match.map(Number);
  const utcMs = Date.UTC(y, mo - 1, d, h + 3, mi);
  const date = new Date(utcMs);
  if (Number.isNaN(date.getTime())) {
    throw new ChampionshipError("INVALID_INPUT", "Data ou hora inválida.");
  }
  return date;
}

/** @param {Date | string | null | undefined} value */
function discordTimestamp(value) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  return `<t:${Math.floor(date.getTime() / 1000)}:F>`;
}

/**
 * Controlador do campeonato (RF-CAM). Um único painel de organizador vive no canal `campeonato`;
 * ali os organizadores criam e gerem o campeonato e os fundadores inscrevem seus clubes. As duas
 * interfaces (este painel e o app web) operam sobre o mesmo backend. Placar ao vivo é uma mensagem
 * editada no canal de campeonato, marcando `@CAMP` (nunca `@everyone`) nas atualizações importantes.
 * @param {{
 *   client: import("discord.js").Client,
 *   guild: import("discord.js").Guild,
 *   config: {
 *     organizerRoleId: string, champRoleId: string, championshipChannelId: string,
 *     foundersChannelId: string | null, matchesCategoryId: string | null,
 *     founderRoleId: string | null, boardRoleId: string | null, adminRoleId: string | null,
 *   },
 *   championshipService: ReturnType<typeof import("@sopo/core").createChampionshipService>,
 *   clubService: ReturnType<typeof import("@sopo/core").createClubService>,
 *   logger: import("fastify").FastifyBaseLogger,
 * }} deps
 */
export function createChampionshipController({
  client,
  guild,
  config,
  championshipService,
  clubService,
  bridge = {},
  logger,
}) {
  const gate = createInteractionGate();
  /** @type {Map<string, string>} Mensagem de placar ao vivo por campeonato (em memória). */
  const liveMessages = new Map();
  /** @type {Map<string, { starters: string[], reserves: string[] }>} Rascunho de escalação por (matchId:clubId:userId). */
  const lineupDrafts = new Map();
  /** @type {string | null} Id da mensagem do painel âncora (em memória): recriamos o painel só quando
   * ELE é apagado, comparando por id — nunca por uma exclusão qualquer no canal (evita duplicá-lo). */
  let anchorMessageId = null;

  /** @param {import("discord.js").GuildMember | null} member */
  function isOrganizer(member) {
    return Boolean(
      member && config.organizerRoleId && member.roles.cache.has(config.organizerRoleId),
    );
  }

  // ───────────────────────────────── Builders ─────────────────────────────────

  function buildAnchorPanel() {
    const embed = new EmbedBuilder()
      .setColor(CHAMP_COLOR)
      .setTitle("🏆 Campeonatos SOPO")
      .setDescription(
        trilingualBlock(
          "Organisers run championships here. Founders enrol their own club, and anyone can subscribe to championship pings.",
          "Os organizadores conduzem os campeonatos aqui. Os fundadores inscrevem o próprio clube, e qualquer pessoa pode receber os avisos de campeonato.",
          "Los organizadores dirigen los campeonatos aquí. Los fundadores inscriben su propio club, y cualquiera puede recibir los avisos de campeonato.",
        ),
      );
    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}create`)
        .setLabel("Criar campeonato")
        .setStyle(ButtonStyle.Success)
        .setEmoji("🏆"),
      new ButtonBuilder()
        .setCustomId(`${PREFIX}enroll`)
        .setLabel("Inscrever meu clube")
        .setStyle(ButtonStyle.Primary)
        .setEmoji("📝"),
      new ButtonBuilder()
        .setCustomId(`${PREFIX}lineup-menu`)
        .setLabel("Set my lineup")
        .setStyle(ButtonStyle.Primary)
        .setEmoji("👥"),
    );
    // 1.15.20: o resultado do campeonato é definido SÓ pelo organizador (pelo "Organizer panel"),
    // então o botão de registro por fundador/diretor saiu do painel público.
    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}panel`)
        .setLabel("Organizer panel")
        .setStyle(ButtonStyle.Secondary)
        .setEmoji("🎛️"),
      new ButtonBuilder()
        .setCustomId(`${PREFIX}camp`)
        .setLabel("Get alerts (CAMP)")
        .setStyle(ButtonStyle.Secondary)
        .setEmoji("🔔"),
    );
    return { embeds: [embed], components: [row1, row2] };
  }

  /** Uma linha de jogo (placar, situação e horário). @param {any} match @param {Map<string, any>} clubs @param {string} label */
  function renderMatchLine(match, clubs, label) {
    const home = match.homeClubId ? clubName(clubs.get(match.homeClubId)) : "—";
    const away = match.awayClubId ? clubName(clubs.get(match.awayClubId)) : "—";
    let line = `**${label}**: ${home} × ${away}`;
    if (match.scheduledAt) line += ` · ${discordTimestamp(match.scheduledAt)}`;
    if (match.state === "COMPLETED" || match.state === "WALKOVER") {
      const winner = match.winnerClubId ? clubName(clubs.get(match.winnerClubId)) : "sem vencedor";
      const score =
        match.homeScore != null && match.awayScore != null
          ? ` (${match.homeScore}–${match.awayScore})`
          : "";
      const how = match.decisionType ? ` · ${DECISION_LABELS[match.decisionType] ?? ""}` : "";
      line += ` → 🏅 ${winner}${score}${how}`;
    } else if (match.state === "RESULT_DISPUTED") {
      line += " → ⚠️ resultado divergente";
    } else if (match.state === "IN_PROGRESS") {
      line += " → 🎮 em andamento";
    }
    return line;
  }

  /**
   * Chave de IDA E VOLTA (2.0.0): agrupa os dois jogos de cada confronto e mostra o AGREGADO, que é o
   * que decide quem avança (empate no agregado → vencedor do 2º jogo).
   * @param {any} championship @param {Map<string, any>} clubs
   */
  function renderTwoLeggedLines(championship, clubs) {
    const bySlot = new Map(championship.matches.map(/** @param {any} m */ (m) => [m.slot, m]));
    const lines = [];
    for (const tie of SLOT_ORDER) {
      const [firstSlot, secondSlot] = legSlotsForTie(tie);
      const firstLeg = bySlot.get(firstSlot);
      const secondLeg = bySlot.get(secondSlot);
      if (!firstLeg && !secondLeg) continue;
      lines.push(`__${SLOT_LABELS[tie] ?? tie}__`);
      if (firstLeg) lines.push(`• ${renderMatchLine(firstLeg, clubs, "Ida")}`);
      if (secondLeg) lines.push(`• ${renderMatchLine(secondLeg, clubs, "Volta")}`);
      if (firstLeg?.winnerClubId && secondLeg?.winnerClubId) {
        const outcome = resolveTieWinner(firstLeg, secondLeg);
        const aggregate = outcome.aggregate
          ? ` (${clubName(clubs.get(firstLeg.homeClubId))} ${outcome.aggregate[firstLeg.homeClubId] ?? 0}–${outcome.aggregate[firstLeg.awayClubId] ?? 0} ${clubName(clubs.get(firstLeg.awayClubId))})`
          : "";
        const how =
          outcome.tiebreak === "AGGREGATE"
            ? "agregado"
            : outcome.tiebreak === "SECOND_LEG"
              ? "empate no agregado → 2º jogo"
              : "W.O.";
        lines.push(
          `➡️ **Avança: ${clubName(clubs.get(outcome.winnerClubId))}**${aggregate} · ${how}`,
        );
      }
    }
    return lines.join("\n");
  }

  /**
   * Tabela de classificação da LIGA (ROUND_ROBIN, 2.0.0): pontos → saldo → gols pró → vitórias, com o
   * líder no topo (campeão ao fim de todas as rodadas).
   * @param {any} championship @param {Map<string, any>} clubs
   */
  function renderLeagueStandings(championship, clubs) {
    const clubIds = championship.entries
      .filter(/** @param {any} e */ (e) => e.status === "APPROVED")
      .map(/** @param {any} e */ (e) => e.clubId);
    const rows = computeLeagueStandings(clubIds, championship.matches);
    if (rows.length === 0) return "Sem clubes confirmados.";
    const header = "`  # CLUBE                P  V  D  SG PTS`";
    const body = rows.map((row, index) => {
      const name = clubName(clubs.get(row.clubId)).slice(0, 20).padEnd(20, " ");
      const cell = /** @param {number} value @param {number} width */ (value, width) =>
        String(value).padStart(width, " ");
      const diff = `${row.goalDiff > 0 ? "+" : ""}${row.goalDiff}`;
      return `\`${cell(index + 1, 3)} ${name}${cell(row.played, 2)} ${cell(row.wins, 2)} ${cell(row.losses, 2)} ${diff.padStart(3, " ")} ${cell(row.points, 3)}\``;
    });
    return [header, ...body].join("\n");
  }

  /** @param {any} championship @param {Map<string, any>} clubs */
  function renderBracketLines(championship, clubs) {
    if ((championship.format ?? "KNOCKOUT") === "ROUND_ROBIN") {
      return renderLeagueStandings(championship, clubs);
    }
    if (isTwoLeggedBracket(championship)) return renderTwoLeggedLines(championship, clubs);
    // Chave legada de jogo único: exatamente a mesma leitura de antes.
    const bySlot = new Map(championship.matches.map(/** @param {any} m */ (m) => [m.slot, m]));
    return SLOT_ORDER.map((slot) => {
      const match = bySlot.get(slot);
      if (!match) return `**${SLOT_LABELS[slot]}**: a definir`;
      return renderMatchLine(match, clubs, SLOT_LABELS[slot]);
    }).join("\n");
  }

  /** @param {any} championship @param {Map<string, any>} clubs */
  function buildLiveEmbed(championship, clubs) {
    const stateLabel = {
      ENROLLING: "Inscrições abertas",
      SCHEDULING: "Montando a chave",
      IN_PROGRESS: "Em andamento",
      COMPLETED: "Encerrado",
      CANCELLED: "Cancelado",
    }[championship.state];
    const approved = championship.entries.filter((e) => e.status === "APPROVED");
    const format = championship.format ?? "KNOCKOUT";
    const embed = new EmbedBuilder()
      .setColor(CHAMP_COLOR)
      .setTitle(
        `🏆 ${championship.name ? championship.name : "Campeonato"} · ${LANGUAGE_LABELS[championship.language]} · ${championship.teamSize}v${championship.teamSize}`,
      )
      .setDescription(
        `Formato: **${FORMAT_LABELS[format]}**\nEstado: **${stateLabel}** · ${approved.length}/${championshipMaxClubs(format)} clubes`,
      );
    if (championship.matches.length > 0) {
      embed.addFields({
        name: format === "ROUND_ROBIN" ? "Classificação" : "Chave",
        value: renderBracketLines(championship, clubs).slice(0, 1024),
      });
    } else if (approved.length > 0) {
      embed.addFields({
        name: "Clubes confirmados",
        value: approved
          .map((e) => `• ${clubName(clubs.get(e.clubId))}`)
          .join("\n")
          .slice(0, 1024),
      });
    }
    if (championship.championClubId) {
      embed.addFields({
        name: "🏆 Campeão",
        value: clubName(clubs.get(championship.championClubId)),
      });
    }
    return embed;
  }

  /** Carrega o mapa de clubes referenciados por um campeonato. @param {any} championship */
  async function clubsFor(championship) {
    const ids = new Set();
    for (const entry of championship.entries) ids.add(entry.clubId);
    for (const match of championship.matches) {
      if (match.homeClubId) ids.add(match.homeClubId);
      if (match.awayClubId) ids.add(match.awayClubId);
      if (match.winnerClubId) ids.add(match.winnerClubId);
    }
    if (championship.championClubId) ids.add(championship.championClubId);
    return championshipService.getClubsByIds([...ids]);
  }

  /**
   * Publica ou atualiza o placar ao vivo no canal de campeonato (RF-CAM-004). `ping` marca `@CAMP`.
   * @param {any} championship @param {{ ping?: boolean, note?: string }} [options]
   */
  async function refreshLiveBoard(championship, options = {}) {
    const channel = await client.channels.fetch(config.championshipChannelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return;
    const clubs = await clubsFor(championship);
    const embed = buildLiveEmbed(championship, clubs);
    const existingId = liveMessages.get(championship.id);
    const content =
      options.ping && config.champRoleId
        ? `${roleMention(config.champRoleId)}${options.note ? ` — ${options.note}` : ""}`
        : (options.note ?? "");
    const allowedMentions =
      options.ping && config.champRoleId ? { roles: [config.champRoleId] } : { parse: [] };
    if (existingId && !options.ping) {
      const message = await channel.messages.fetch(existingId).catch(() => null);
      if (message) {
        await message.edit({ embeds: [embed], allowedMentions: { parse: [] } });
        return;
      }
    }
    const sent = await channel.send({
      content: content || undefined,
      embeds: [embed],
      allowedMentions,
    });
    liveMessages.set(championship.id, sent.id);
  }

  // ───────────────────────────── Organizer panel ─────────────────────────────

  /**
   * Clubes que o organizador pode inscrever diretamente pelo painel: ativos, com membros suficientes
   * para a modalidade e que ainda não têm inscrição pendente/aprovada nem desistência (a desistência
   * não pode ser reinscrita). Só faz sentido enquanto as inscrições estão abertas e há vaga.
   * @param {any} championship
   */
  async function availableClubsForEnroll(championship) {
    if (championship.state !== "ENROLLING") return [];
    const approved = championship.entries.filter((e) => e.status === "APPROVED").length;
    // Teto por formato (2.0.0): 8 no mata-mata, 16 na liga.
    if (shouldFreezeEnrollmentsForFormat(championship.format ?? "KNOCKOUT", approved)) return [];
    const statusByClub = new Map(championship.entries.map((e) => [e.clubId, e.status]));
    const minMembers = championshipMinMembers(championship.teamSize);
    const clubs = await clubService.listClubs();
    return clubs.filter((club) => {
      const status = statusByClub.get(club.id);
      if (status === "PENDING" || status === "APPROVED" || status === "WITHDRAWN") return false;
      // Mesmos requisitos que o `enrollClub` reconfirma: clube ativo, fora de regularização e com o
      // mínimo de membros da modalidade — para não oferecer um clube que o serviço vai recusar.
      if (club.memberRegularizationDueAt || club.leadershipRegularizationDueAt) return false;
      const activeMembers = club.memberships.filter((m) => !m.leftAt).length;
      return club.status === "ACTIVE" && activeMembers >= minMembers;
    });
  }

  /** @param {any} championship @param {Map<string, any>} clubs @param {any[]} [availableClubs] */
  function buildManageComponents(championship, clubs, availableClubs = [], matchPage = 0) {
    /** @type {import("discord.js").ActionRowBuilder[]} */
    const rows = [];
    const pending = championship.entries.filter((e) => e.status === "PENDING");
    if (championship.state === "ENROLLING" && pending.length > 0) {
      const select = new StringSelectMenuBuilder()
        .setCustomId(`${PREFIX}entry:${championship.id}`)
        .setPlaceholder("Decidir uma inscrição pendente")
        .addOptions(
          pending.slice(0, 25).map((entry) => ({
            label: clubName(clubs.get(entry.clubId)).slice(0, 100),
            value: entry.id,
            description: "Aprovar ou reprovar",
          })),
        );
      rows.push(new ActionRowBuilder().addComponents(select));
    }
    // Organizador inscreve um clube diretamente (inscreve + confirma), enquanto há vaga.
    if (championship.state === "ENROLLING" && availableClubs.length > 0) {
      const select = new StringSelectMenuBuilder()
        .setCustomId(`${PREFIX}admin-enroll:${championship.id}`)
        .setPlaceholder("Inscrever um clube (organizador)")
        .addOptions(
          availableClubs.slice(0, 25).map((club) => ({
            label: clubName(club).slice(0, 100),
            value: club.id,
            description: "Inscreve e confirma o clube",
          })),
        );
      rows.push(new ActionRowBuilder().addComponents(select));
    }
    // Organizador remove um clube já confirmado — só antes de a chave ser montada; depois disso a saída
    // é resolvida por W.O. no confronto (ou cancelando o campeonato).
    const canRemove =
      championship.matches.length === 0 && !isTerminalChampionshipState(championship.state);
    const approvedEntries = championship.entries.filter((e) => e.status === "APPROVED");
    if (canRemove && approvedEntries.length > 0) {
      const select = new StringSelectMenuBuilder()
        .setCustomId(`${PREFIX}remove:${championship.id}`)
        .setPlaceholder("Remover um clube inscrito")
        .addOptions(
          approvedEntries.slice(0, 25).map((entry) => ({
            label: clubName(clubs.get(entry.clubId)).slice(0, 100),
            value: entry.clubId,
            description: "Retira o clube do campeonato",
          })),
        );
      rows.push(new ActionRowBuilder().addComponents(select));
    }
    if (championship.state === "SCHEDULING") {
      const hasBracket = championship.matches.length > 0;
      const actionRow = new ActionRowBuilder();
      if (!hasBracket) {
        actionRow.addComponents(
          new ButtonBuilder()
            .setCustomId(`${PREFIX}bracket:${championship.id}`)
            .setLabel("Sortear a chave")
            .setStyle(ButtonStyle.Success),
        );
      } else {
        actionRow.addComponents(
          new ButtonBuilder()
            .setCustomId(`${PREFIX}sched:${championship.id}`)
            .setLabel("Definir horários")
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId(`${PREFIX}publish:${championship.id}`)
            .setLabel("Publicar a chave")
            .setStyle(ButtonStyle.Success),
        );
      }
      rows.push(actionRow);
    }
    if (championship.state === "IN_PROGRESS" && championship.matches.length > 0) {
      // O organizador escolhe LIVREMENTE qual confronto jogar em seguida (a liga/ida-e-volta não tem
      // ordem fixa de rodadas). Como o Discord limita o menu a 25 opções, ligas grandes são paginadas
      // com os botões ◀ ▶ — assim dá para alcançar QUALQUER jogo, em qualquer ordem.
      const playableAll = championship.matches.filter(
        (m) => m.state !== "COMPLETED" && m.state !== "WALKOVER",
      );
      const pageSize = 25;
      const pageCount = Math.max(1, Math.ceil(playableAll.length / pageSize));
      const page = Math.min(Math.max(0, matchPage), pageCount - 1);
      const playable = playableAll.slice(page * pageSize, page * pageSize + pageSize);
      if (playable.length > 0) {
        const select = new StringSelectMenuBuilder()
          .setCustomId(`${PREFIX}match:${championship.id}`)
          .setPlaceholder(
            pageCount > 1
              ? `Escolher o próximo confronto (pág. ${page + 1}/${pageCount})`
              : "Escolher o próximo confronto",
          )
          .addOptions(
            playable.map((m) => ({
              label: `${slotLabel(m.slot)}`.slice(0, 100),
              value: m.id,
              description:
                `${m.homeClubId ? clubName(clubs.get(m.homeClubId)) : "—"} × ${m.awayClubId ? clubName(clubs.get(m.awayClubId)) : "—"}`.slice(
                  0,
                  100,
                ),
            })),
          );
        rows.push(new ActionRowBuilder().addComponents(select));
        if (pageCount > 1) {
          rows.push(
            new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId(
                  `${PREFIX}match-page:${championship.id}:${(page - 1 + pageCount) % pageCount}`,
                )
                .setLabel("◀ Anteriores")
                .setStyle(ButtonStyle.Secondary),
              new ButtonBuilder()
                .setCustomId(`${PREFIX}match-page:${championship.id}:${(page + 1) % pageCount}`)
                .setLabel("Próximos ▶")
                .setStyle(ButtonStyle.Secondary),
            ),
          );
        }
      }
    }
    // Item 7 (2.2.1): no HÍBRIDO, quando TODA a fase de liga terminou e o mata-mata ainda não foi
    // montado, o organizador avança os 8 primeiros da classificação para as quartas de final.
    if (
      championship.state === "IN_PROGRESS" &&
      (championship.format ?? "KNOCKOUT") === "HYBRID" &&
      championship.matches.length > 0 &&
      championship.matches.every((m) => /^R\d+M\d+$/.test(m.slot)) &&
      championship.matches.every((m) => m.state === "COMPLETED" || m.state === "WALKOVER")
    ) {
      rows.push(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`${PREFIX}advance:${championship.id}`)
            .setLabel("Avançar os 8 primeiros para as quartas")
            .setStyle(ButtonStyle.Success),
        ),
      );
    }
    const controlRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}refresh:${championship.id}`)
        .setLabel("Atualizar placar")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${PREFIX}cancel:${championship.id}`)
        .setLabel("Cancelar campeonato")
        .setStyle(ButtonStyle.Danger),
    );
    rows.push(controlRow);
    return rows.slice(0, 5);
  }

  /** @param {any} match @param {Map<string, any>} clubs */
  function buildMatchComponents(match, clubs) {
    /** @type {import("discord.js").ActionRowBuilder[]} */
    const rows = [];
    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}room:${match.id}`)
        .setLabel("Gerar sala")
        .setStyle(ButtonStyle.Secondary)
        .setEmoji("🔐"),
    );
    if (match.state === "SCHEDULED") {
      row1.addComponents(
        new ButtonBuilder()
          .setCustomId(`${PREFIX}checkin:${match.id}`)
          .setLabel("Abrir check-in")
          .setStyle(ButtonStyle.Primary),
      );
    }
    row1.addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}result:${match.id}`)
        .setLabel("Lançar resultado")
        .setStyle(ButtonStyle.Success),
    );
    rows.push(row1);
    const row2 = new ActionRowBuilder();
    if (match.homeClubId) {
      row2.addComponents(
        new ButtonBuilder()
          .setCustomId(`${PREFIX}wo:${match.id}:${match.homeClubId}`)
          .setLabel(`W.O. → ${clubName(clubs.get(match.homeClubId))}`.slice(0, 80))
          .setStyle(ButtonStyle.Danger),
      );
    }
    if (match.awayClubId) {
      row2.addComponents(
        new ButtonBuilder()
          .setCustomId(`${PREFIX}wo:${match.id}:${match.awayClubId}`)
          .setLabel(`W.O. → ${clubName(clubs.get(match.awayClubId))}`.slice(0, 80))
          .setStyle(ButtonStyle.Danger),
      );
    }
    if (row2.components.length > 0) rows.push(row2);
    return rows;
  }

  // ───────────────────────────── Founders channel ─────────────────────────────

  /**
   * Cria (ou recria) o canal só-de-fundadores dos 8 clubes escolhidos (RF-CAM-009). @param {any} championship @param {Map<string, any>} clubs
   */
  async function ensureFoundersChannel(championship, clubs) {
    if (championship.foundersChannelId) {
      const existing = await client.channels
        .fetch(championship.foundersChannelId)
        .catch(() => null);
      if (existing) return championship.foundersChannelId;
    }
    // Reúne os fundadores dos clubes participantes.
    /** @type {Set<string>} */
    const founderUserIds = new Set();
    for (const entry of championship.entries.filter((e) => e.status === "APPROVED")) {
      const club = await clubService.getClub(entry.clubId).catch(() => null);
      const founder = club?.memberships?.find((m) => m.isFounder);
      if (founder?.profile?.discordUserId) founderUserIds.add(founder.profile.discordUserId);
    }
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: client.user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ManageChannels,
        ],
      },
    ];
    if (config.organizerRoleId) {
      overwrites.push({
        id: config.organizerRoleId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
      });
    }
    for (const userId of founderUserIds) {
      overwrites.push({
        id: userId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
      });
    }
    const channel = await guild.channels.create({
      name: `camp-fundadores-${championship.language.toLowerCase()}`,
      type: ChannelType.GuildText,
      parent: config.matchesCategoryId ?? undefined,
      permissionOverwrites: overwrites,
      topic: "RF-CAM-009 — combine aqui os horários das partidas do campeonato.",
    });
    await championshipService.setFoundersChannel({
      championshipId: championship.id,
      foundersChannelId: channel.id,
    });
    await channel
      .send({
        embeds: trilingualEmbeds({
          color: CHAMP_COLOR,
          title: ["🤝 Canal dos fundadores", "🤝 Canal dos fundadores", "🤝 Canal dos fundadores"],
          description: [
            "Founders of the 8 clubs: agree here on the match times. Each match lasts 30+ minutes, so you don't all need to play at once.",
            "Fundadores dos 8 clubes: combinem aqui os horários das partidas. Cada partida dura 30+ minutos, então nem todos precisam jogar ao mesmo tempo.",
            "Fundadores de los 8 clubes: acuerden aquí los horarios de los partidos. Cada partido dura 30+ minutos, así que no todos deben jugar a la vez.",
          ],
        }),
      })
      .catch(() => {});
    return channel.id;
  }

  // ───────────────────────────── Interaction handlers ─────────────────────────────

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handleCreate(interaction) {
    if (!isOrganizer(interaction.member)) {
      await interaction.reply({
        content: championshipErrorMessage(
          new ChampionshipError("X", "Apenas o cargo ORGANIZADOR pode criar campeonatos."),
        ),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const modal = new ModalBuilder()
      .setCustomId(`${PREFIX}create-modal`)
      .setTitle("Criar campeonato");
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("language")
          .setLabel("Idioma: EN, ES_BR ou EU")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(5),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("teamSize")
          .setLabel("Modalidade: 5 ou 6")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(1),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("name")
          .setLabel("Nome do campeonato (opcional)")
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setMaxLength(60),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("prize")
          .setLabel("Prêmio (opcional)")
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setMaxLength(120),
      ),
      // Formato (2.0.0): MATA-MATA é a eliminatória de 8 clubes com ida e volta (14 partidas); LIGA é
      // pontos corridos com até 16 clubes, todos contra todos, ida e volta.
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("format")
          .setLabel("Formato: MATA-MATA ou LIGA")
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder("MATA-MATA (padrão) ou LIGA")
          .setMaxLength(12),
      ),
    );
    await interaction.showModal(modal);
  }

  /** @param {import("discord.js").ModalSubmitInteraction} interaction */
  async function handleCreateModal(interaction) {
    if (!isOrganizer(interaction.member)) {
      throw new ChampionshipError(
        "CHAMPIONSHIP_NOT_ORGANIZER",
        "Apenas o cargo ORGANIZADOR pode criar campeonatos.",
        403,
      );
    }
    const language = interaction.fields.getTextInputValue("language").trim().toUpperCase();
    const teamSizeRaw = interaction.fields.getTextInputValue("teamSize").trim();
    const teamSize = Number(teamSizeRaw);
    const name = interaction.fields.getTextInputValue("name").trim();
    const prize = interaction.fields.getTextInputValue("prize").trim();
    const format = parseFormatInput(interaction.fields.getTextInputValue("format"));
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const championship = await championshipService.createChampionship({
      guildId: guild.id,
      language: language === "ES-BR" || language === "ESBR" ? "ES_BR" : language,
      teamSize,
      name: name || null,
      prize: prize || null,
      format,
      createdByDiscordUserId: interaction.user.id,
    });
    await refreshLiveBoard(championship, {
      ping: true,
      note: "Novo campeonato! Inscrições abertas.",
    });
    const title = championship.name ? `Campeonato "${championship.name}"` : "Campeonato";
    await interaction.editReply({
      content: `✅ ${title} (${LANGUAGE_LABELS[championship.language]} ${championship.teamSize}v${championship.teamSize}) criado no formato **${FORMAT_LABELS[championship.format ?? "KNOCKOUT"]}**. As inscrições estão abertas até ${championshipMaxClubs(championship.format ?? "KNOCKOUT")} clubes — os fundadores já podem inscrever os seus.`,
    });
  }

  /** Só o fundador ou um diretor do clube pode escalar/registrar resultado (RF-CAM-010/011). @param {any} club @param {string} userId */
  function assertFounderOrDirector(club, userId) {
    const membership = club.memberships.find(
      (m) => m.profile.discordUserId === userId && !m.leftAt,
    );
    if (!membership || (!membership.isFounder && !membership.isDirector)) {
      throw new ChampionshipError(
        "CHAMPIONSHIP_NOT_LEADER",
        "Só o fundador ou um diretor do clube pode fazer isso.",
        403,
      );
    }
    return membership;
  }

  /** @param {import("discord.js").GuildMember} member @param {any} club @param {number} teamSize */
  function assertCanEnroll(member, club, teamSize) {
    const founderMembership = club.memberships.find((m) => m.isFounder);
    const activeMembers = club.memberships.filter((m) => !m.leftAt).length;
    assertEnrollmentEligible({
      hasFounderRole: Boolean(config.founderRoleId && member.roles.cache.has(config.founderRoleId)),
      hasClubRole: Boolean(club.discordRoleId && member.roles.cache.has(club.discordRoleId)),
      isDbFounder: Boolean(
        founderMembership && founderMembership.profile.discordUserId === member.user.id,
      ),
      clubActive: club.status === "ACTIVE",
      clubRegularizing: Boolean(
        club.memberRegularizationDueAt || club.leadershipRegularizationDueAt,
      ),
      memberCount: activeMembers,
      teamSize,
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handleEnroll(interaction) {
    const club = await clubService.getClubByMemberDiscordUserId(interaction.user.id);
    if (!club) {
      await interaction.reply({
        content: championshipErrorMessage(
          new ChampionshipError("X", "Você não é fundador de nenhum clube ativo."),
        ),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const openChampionships = await championshipService.listActiveChampionships({
      guildId: guild.id,
    });
    const enrolling = openChampionships.filter((c) => c.state === "ENROLLING");
    if (enrolling.length === 0) {
      await interaction.reply({
        content: championshipErrorMessage(
          new ChampionshipError("X", "Não há inscrições de campeonato abertas no momento."),
        ),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (enrolling.length === 1) {
      await enrollInto(interaction, enrolling[0], club);
      return;
    }
    const select = new StringSelectMenuBuilder()
      .setCustomId(`${PREFIX}enroll-pick`)
      .setPlaceholder("Escolha o campeonato")
      .addOptions(
        enrolling.map((c) => ({
          label: `${LANGUAGE_LABELS[c.language]} ${c.teamSize}v${c.teamSize}`.slice(0, 100),
          value: c.id,
        })),
      );
    await interaction.reply({
      content:
        "Há mais de um campeonato com inscrições abertas. Escolha em qual inscrever seu clube:",
      components: [new ActionRowBuilder().addComponents(select)],
      flags: MessageFlags.Ephemeral,
    });
  }

  /** @param {import("discord.js").MessageComponentInteraction | import("discord.js").ButtonInteraction} interaction @param {any} championship @param {any} club */
  async function enrollInto(interaction, championship, club) {
    assertCanEnroll(interaction.member, club, championship.teamSize);
    await championshipService.enrollClub({
      championshipId: championship.id,
      clubId: club.id,
      enrolledByDiscordUserId: interaction.user.id,
    });
    const payload = {
      content: `✅ **${clubName(club)}** inscrito no campeonato ${LANGUAGE_LABELS[championship.language]} ${championship.teamSize}v${championship.teamSize}. Um organizador vai aprovar ou reprovar a inscrição.`,
      components: [],
    };
    if (interaction.isStringSelectMenu()) await interaction.update(payload);
    else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
  }

  /** @param {import("discord.js").StringSelectMenuInteraction} interaction */
  async function handleEnrollPick(interaction) {
    const championship = await championshipService.getChampionshipById(interaction.values[0]);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const club = await clubService.getClubByMemberDiscordUserId(interaction.user.id);
    if (!club) throw new ChampionshipError("X", "Você não é fundador de nenhum clube ativo.");
    await enrollInto(interaction, championship, club);
  }

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handleCampToggle(interaction) {
    if (!config.champRoleId) {
      await interaction.reply({
        content: "O cargo CAMP não está configurado.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const member = interaction.member;
    const has = member.roles.cache.has(config.champRoleId);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (has) {
      await member.roles.remove(config.champRoleId);
      await interaction.editReply({
        content: "🔕 Você não receberá mais os avisos de campeonato.",
      });
    } else {
      await member.roles.add(config.champRoleId);
      await interaction.editReply({
        content: "🔔 Pronto! Você será marcado nos avisos de campeonato (@CAMP).",
      });
    }
  }

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handlePanel(interaction) {
    if (!isOrganizer(interaction.member)) {
      await interaction.reply({
        content: championshipErrorMessage(
          new ChampionshipError("X", "Apenas o cargo ORGANIZADOR acessa o painel."),
        ),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const championships = await championshipService.listActiveChampionships({ guildId: guild.id });
    if (championships.length === 0) {
      await interaction.reply({
        content: "Nenhum campeonato ativo. Use **Criar campeonato** para começar.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const championship = championships[0];
    const clubs = await clubsFor(championship);
    const availableClubs = await availableClubsForEnroll(championship);
    await interaction.reply({
      embeds: [buildLiveEmbed(championship, clubs)],
      components: buildManageComponents(championship, clubs, availableClubs),
      flags: MessageFlags.Ephemeral,
    });
  }

  /** @param {import("discord.js").StringSelectMenuInteraction} interaction @param {string} championshipId */
  async function handleEntrySelect(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    const entryId = interaction.values[0];
    const championship = await championshipService.getChampionshipById(championshipId);
    const entry = championship?.entries.find((e) => e.id === entryId);
    if (!entry)
      throw new ChampionshipError("CHAMPIONSHIP_ENTRY_NOT_FOUND", "Inscrição não encontrada.");
    const clubs = await clubsFor(championship);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}approve:${entryId}`)
        .setLabel("Aprovar")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`${PREFIX}reject:${entryId}`)
        .setLabel("Recusar (com motivo)")
        .setStyle(ButtonStyle.Danger),
    );
    await interaction.update({
      content: `Inscrição de **${clubName(clubs.get(entry.clubId))}** — decida:`,
      embeds: [],
      components: [row],
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} entryId */
  async function handleApprove(interaction, entryId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferUpdate();
    const result = await championshipService.decideEntry({
      entryId,
      approve: true,
      decidedByDiscordUserId: interaction.user.id,
    });
    const fresh = await championshipService.getChampionshipById(result.championship.id);
    await refreshLiveBoard(
      fresh,
      result.frozen ? { ping: true, note: "8 clubes confirmados! Inscrições encerradas." } : {},
    );
    await interaction.editReply({
      content: result.frozen
        ? "✅ Aprovada. As 8 vagas foram preenchidas — inscrições congeladas. Agora monte a chave."
        : "✅ Inscrição aprovada.",
      embeds: [],
      components: [],
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} entryId */
  async function handleRejectButton(interaction, entryId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    const modal = new ModalBuilder()
      .setCustomId(`${PREFIX}reject-modal:${entryId}`)
      .setTitle("Reprovar inscrição");
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("reason")
          .setLabel("Motivo (opcional)")
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setMaxLength(400),
      ),
    );
    await interaction.showModal(modal);
  }

  /** @param {import("discord.js").ModalSubmitInteraction} interaction @param {string} entryId */
  async function handleRejectModal(interaction, entryId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    const reason = interaction.fields.getTextInputValue("reason").trim();
    await championshipService.decideEntry({
      entryId,
      approve: false,
      decidedByDiscordUserId: interaction.user.id,
      reason: reason || null,
    });
    await interaction.reply({ content: "Inscrição reprovada.", flags: MessageFlags.Ephemeral });
  }

  /** O organizador inscreve um clube diretamente pelo painel e já confirma a vaga. @param {import("discord.js").StringSelectMenuInteraction} interaction @param {string} championshipId */
  async function handleAdminEnroll(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferUpdate();
    const clubId = interaction.values[0];
    const entry = await championshipService.enrollClub({
      championshipId,
      clubId,
      enrolledByDiscordUserId: interaction.user.id,
    });
    // Quem inscreve aqui é o próprio organizador, então já confirmamos a inscrição (se ainda pendente).
    let frozen = false;
    if (entry.status === "PENDING") {
      const result = await championshipService.decideEntry({
        entryId: entry.id,
        approve: true,
        decidedByDiscordUserId: interaction.user.id,
      });
      frozen = result.frozen;
    }
    const fresh = await championshipService.getChampionshipById(championshipId);
    if (!fresh) throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const clubs = await clubsFor(fresh);
    const availableClubs = await availableClubsForEnroll(fresh);
    await refreshLiveBoard(
      fresh,
      frozen ? { ping: true, note: "8 clubes confirmados! Inscrições encerradas." } : {},
    );
    await interaction.editReply({
      content: frozen
        ? "✅ Clube inscrito e confirmado. As 8 vagas foram preenchidas — inscrições congeladas. Agora monte a chave."
        : "✅ Clube inscrito e confirmado no campeonato.",
      embeds: [buildLiveEmbed(fresh, clubs)],
      components: buildManageComponents(fresh, clubs, availableClubs),
    });
  }

  /** O organizador remove um clube inscrito (antes de a chave ser montada). @param {import("discord.js").StringSelectMenuInteraction} interaction @param {string} championshipId */
  async function handleRemove(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferUpdate();
    const clubId = interaction.values[0];
    const current = await championshipService.getChampionshipById(championshipId);
    if (!current)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    if (current.matches.length > 0 || isTerminalChampionshipState(current.state)) {
      throw new ChampionshipError(
        "CHAMPIONSHIP_ENROLLMENT_CLOSED",
        "A chave já foi montada. Para tirar um clube agora, aplique W.O. no confronto ou cancele o campeonato.",
        409,
      );
    }
    await championshipService.withdrawEntry({
      championshipId,
      clubId,
      requestedByDiscordUserId: interaction.user.id,
    });
    const fresh = await championshipService.getChampionshipById(championshipId);
    if (!fresh) throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const clubs = await clubsFor(fresh);
    const availableClubs = await availableClubsForEnroll(fresh);
    await refreshLiveBoard(fresh, {});
    await interaction.editReply({
      content: "✅ Clube removido do campeonato.",
      embeds: [buildLiveEmbed(fresh, clubs)],
      components: buildManageComponents(fresh, clubs, availableClubs),
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} championshipId */
  async function handleBuildBracket(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferUpdate();
    const championship = await championshipService.getChampionshipById(championshipId);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const approvedIds = championship.entries
      .filter((e) => e.status === "APPROVED")
      .map((e) => e.clubId);
    const format = championship.format ?? "KNOCKOUT";
    // Item 7 (2.2.1): no HÍBRIDO, roda a fase de LIGA se houver MAIS de 8 inscritos; com 8 (ou menos)
    // vai direto ao mata-mata. O ROUND_ROBIN sempre roda como liga; o KNOCKOUT sempre como mata-mata.
    const runLeague = format === "ROUND_ROBIN" || (format === "HYBRID" && approvedIds.length > 8);
    // Ramifica por formato (2.0.0): a LIGA gera todas as rodadas de ida e volta (todos contra todos);
    // o MATA-MATA sorteia a chave de ida e volta — 14 partidas, com as vagas de desistente viradas em
    // W.O. natural. A geração de jogo único legada não é mais usada em campeonatos novos.
    const updated = runLeague
      ? await championshipService.buildLeagueSchedule({ championshipId, clubIds: approvedIds })
      : await championshipService.buildTwoLeggedSchedule({
          championshipId,
          seededClubIds: [
            ...approvedIds,
            ...Array(Math.max(0, championshipMaxClubs("KNOCKOUT") - approvedIds.length)).fill(null),
          ],
        });
    const clubs = await clubsFor(updated);
    await ensureFoundersChannel(updated, clubs);
    const note = runLeague
      ? "Rodadas geradas! Fundadores, combinem os horários."
      : "Chave sorteada! Fundadores, combinem os horários.";
    await refreshLiveBoard(updated, { ping: true, note });
    await interaction.editReply({
      content: runLeague
        ? `✅ ${updated.matches.length} jogos gerados (todos contra todos, ida e volta) e canal dos fundadores criado. Os horários da liga são opcionais — pode **publicar** direto.`
        : `✅ Chave sorteada com ${updated.matches.length} partidas (7 confrontos de ida e volta) e canal dos fundadores criado. Agora **defina os horários** e depois **publique a chave**.`,
      embeds: [buildLiveEmbed(updated, clubs)],
      components: buildManageComponents(updated, clubs),
    });
  }

  /** Item 7 (2.2.1): encerrada a fase de liga do HÍBRIDO, o organizador avança os 8 primeiros da
   * classificação para as quartas de final (mata-mata de ida e volta). As quartas iniciais já nascem
   * SCHEDULED (jogáveis); semis e final viram SCHEDULED conforme a chave avança. O campeão sai da
   * grande final (mesma coroação do KNOCKOUT, pois o formato não é ROUND_ROBIN).
   * @param {import("discord.js").ButtonInteraction} interaction @param {string} championshipId */
  async function handleAdvanceHybrid(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferUpdate();
    const championship = await championshipService.getChampionshipById(championshipId);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    if ((championship.format ?? "KNOCKOUT") !== "HYBRID")
      throw new ChampionshipError("INVALID_FORMAT", "Só o formato híbrido avança para o mata-mata.");
    const isLeagueSlot = (slot) => /^R\d+M\d+$/.test(slot);
    const leagueMatches = championship.matches.filter((m) => isLeagueSlot(m.slot));
    const knockoutMatches = championship.matches.filter((m) => !isLeagueSlot(m.slot));
    if (leagueMatches.length === 0)
      throw new ChampionshipError("NO_LEAGUE", "A fase de liga ainda não foi montada.");
    if (knockoutMatches.length > 0)
      throw new ChampionshipError("ALREADY_ADVANCED", "O mata-mata já foi montado.");
    if (!leagueMatches.every((m) => m.state === "COMPLETED" || m.state === "WALKOVER"))
      throw new ChampionshipError("LEAGUE_UNFINISHED", "Termine todos os jogos da liga primeiro.");
    const approvedIds = championship.entries
      .filter((e) => e.status === "APPROVED")
      .map((e) => e.clubId);
    const top8 = topClubIdsFromStandings(approvedIds, leagueMatches, 8);
    const updated = await championshipService.buildTwoLeggedSchedule({
      championshipId,
      seededClubIds: top8,
      seeded: true,
    });
    const clubs = await clubsFor(updated);
    await refreshLiveBoard(updated, {
      ping: true,
      note: "Fase de liga encerrada! Os 8 primeiros avançaram para as quartas de final (ida e volta).",
    });
    await interaction.editReply({
      content:
        "✅ Quartas de final montadas com os 8 primeiros da classificação (ida e volta). Gerencie os confrontos do mata-mata; o campeão sai da grande final.",
      embeds: [buildLiveEmbed(updated, clubs)],
      components: buildManageComponents(updated, clubs),
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} championshipId */
  async function handleScheduleOpen(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    const championship = await championshipService.getChampionshipById(championshipId);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const clubs = await clubsFor(championship);
    // O menu do Discord aceita 25 opções e uma liga pode ter centenas de jogos: mostra primeiro os
    // que ainda não têm horário (a fila natural de trabalho) e vai reduzindo a cada definição.
    const ordered = [...championship.matches].sort(bySlotOrder);
    const pending = ordered.filter((m) => !m.scheduledAt);
    const queue = (pending.length > 0 ? pending : ordered).slice(0, 25);
    const select = new StringSelectMenuBuilder()
      .setCustomId(`${PREFIX}sched-pick:${championshipId}`)
      .setPlaceholder("Escolha o confronto para definir o horário")
      .addOptions(
        queue.map((m) => ({
          label: `${slotLabel(m.slot)} (Dia ${m.day})`.slice(0, 100),
          value: m.id,
          description: (m.scheduledAt
            ? `Atual: ${new Date(m.scheduledAt).toISOString().slice(0, 16)}`
            : "Sem horário"
          ).slice(0, 100),
        })),
      );
    const remaining =
      pending.length > queue.length ? ` (faltam ${pending.length}, mostrando ${queue.length})` : "";
    await interaction.update({
      content:
        (championship.format ?? "KNOCKOUT") === "ROUND_ROBIN"
          ? `Na liga o horário é opcional — defina os que quiser (Horário de Brasília)${remaining}:`
          : `Defina o horário de cada um dos ${championship.matches.length} confrontos (Horário de Brasília)${remaining}:`,
      embeds: [],
      components: [new ActionRowBuilder().addComponents(select)],
    });
  }

  /** @param {import("discord.js").StringSelectMenuInteraction} interaction @param {string} championshipId */
  async function handleSchedulePick(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    const matchId = interaction.values[0];
    const modal = new ModalBuilder()
      .setCustomId(`${PREFIX}sched-modal:${matchId}`)
      .setTitle("Horário do confronto");
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("when")
          .setLabel("AAAA-MM-DD HH:MM (Brasília)")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setPlaceholder("2026-08-15 20:00")
          .setMaxLength(16),
      ),
    );
    await interaction.showModal(modal);
  }

  /** @param {import("discord.js").ModalSubmitInteraction} interaction @param {string} matchId */
  async function handleScheduleModal(interaction, matchId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    const when = parseBrasiliaTime(interaction.fields.getTextInputValue("when"));
    const match = await championshipService.scheduleMatch({
      matchId,
      scheduledAt: when,
      actorDiscordId: interaction.user.id,
    });
    await interaction.reply({
      content: `✅ Horário de **${slotLabel(match.slot)}** definido para ${discordTimestamp(when)}. Use o painel para os demais e depois publique.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} championshipId */
  async function handlePublish(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    const championship = await championshipService.getChampionshipById(championshipId);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const schedules = championship.matches.map((m) => ({
      slot: m.slot,
      day: m.day,
      scheduledAtMs: m.scheduledAt ? new Date(m.scheduledAt).getTime() : null,
    }));
    const validation = validateChampionshipSchedule(championship.format ?? "KNOCKOUT", schedules);
    if (!validation.ok) {
      await interaction.reply({
        content:
          `⚠️ A agenda ainda não pode ser publicada:\n${validation.violations.map((v) => `• ${v}`).join("\n")}`.slice(
            0,
            1900,
          ),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.deferUpdate();
    const updated = await championshipService.publishBracket({
      championshipId,
      actorDiscordId: interaction.user.id,
    });
    const clubs = await clubsFor(updated);
    await refreshLiveBoard(updated, {
      ping: true,
      note: "Chave publicada! Confira seus confrontos e horários.",
    });
    await interaction.editReply({
      content:
        "✅ Chave publicada. Os confrontos iniciais estão prontos — abra o check-in de cada um no horário marcado.",
      embeds: [buildLiveEmbed(updated, clubs)],
      components: buildManageComponents(updated, clubs),
    });
  }

  /** @param {import("discord.js").StringSelectMenuInteraction} interaction */
  /** Item (2.2.1): troca a página do seletor de confrontos, para o organizador alcançar QUALQUER
   * jogo em ligas grandes (o Discord limita o menu a 25). Sem ordem fixa: escolhe o próximo à vontade.
   * @param {any} interaction @param {string} championshipId @param {string} pageStr */
  async function handleMatchPage(interaction, championshipId, pageStr) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferUpdate();
    const championship = await championshipService.getChampionshipById(championshipId);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const clubs = await clubsFor(championship);
    const page = Number.parseInt(pageStr, 10) || 0;
    await interaction.editReply({
      embeds: [buildLiveEmbed(championship, clubs)],
      components: buildManageComponents(championship, clubs, [], page),
    });
  }

  async function handleMatchSelect(interaction) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    const match = await championshipService.getMatchById(interaction.values[0]);
    if (!match)
      throw new ChampionshipError("CHAMPIONSHIP_MATCH_NOT_FOUND", "Confronto não encontrado.");
    const championship = await championshipService.getChampionshipById(match.championshipId);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const clubs = await clubsFor(championship);
    const home = match.homeClubId ? clubName(clubs.get(match.homeClubId)) : "—";
    const away = match.awayClubId ? clubName(clubs.get(match.awayClubId)) : "—";
    await interaction.update({
      content: `**${slotLabel(match.slot)}** · ${home} × ${away} · ${discordTimestamp(match.scheduledAt)}\nEstado: ${match.state}`,
      embeds: [],
      components: buildMatchComponents(match, clubs),
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} matchId */
  /** Anúncio de check-in aberto com botão de presença, marcando @CAMP. @param {any} match @param {Map<string, any>} clubs */
  async function announceCheckIn(match, clubs) {
    const channel = await client.channels.fetch(config.championshipChannelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return;
    const embed = new EmbedBuilder()
      .setColor(CHAMP_COLOR)
      .setTitle(`⏱️ Check-in aberto — ${slotLabel(match.slot)}`)
      .setDescription(
        `${clubName(clubs.get(match.homeClubId))} × ${clubName(clubs.get(match.awayClubId))}\n\nJogadores escalados: confirmem presença. Só quem confirmar recebe/perde MMR.`,
      );
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}present:${match.id}`)
        .setLabel("Confirmar presença")
        .setStyle(ButtonStyle.Success)
        .setEmoji("✅"),
    );
    await channel.send({
      content: config.champRoleId ? roleMention(config.champRoleId) : undefined,
      embeds: [embed],
      components: [row],
      allowedMentions: config.champRoleId ? { roles: [config.champRoleId] } : { parse: [] },
    });
  }

  async function handleOpenCheckIn(interaction, matchId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const match = await championshipService.openCheckIn({ matchId });
    const championship = await championshipService.getChampionshipById(match.championshipId);
    await announceCheckIn(match, await clubsFor(championship));
    await interaction.editReply({
      content: "✅ Check-in aberto e anunciado. A escalação deste confronto está bloqueada.",
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} matchId */
  async function handlePresent(interaction, matchId) {
    await championshipService.confirmPresence({ matchId, discordUserId: interaction.user.id });
    await interaction.reply({
      content: "✅ Presença confirmada. Boa partida!",
      flags: MessageFlags.Ephemeral,
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} matchId */
  /** Envia a sala (nome + senha) apenas aos canais de texto dos dois clubes (RF-CAM-006). @param {any} match @param {Map<string, any>} clubs @param {string} password */
  async function postRoomToClubs(match, clubs, password) {
    for (const clubId of [match.homeClubId, match.awayClubId]) {
      const club = clubs.get(clubId);
      if (!club?.discordTextChannelId) continue;
      const channel = await client.channels.fetch(club.discordTextChannelId).catch(() => null);
      if (!channel || !channel.isTextBased()) continue;
      await channel
        .send({
          content: club.discordRoleId ? roleMention(club.discordRoleId) : undefined,
          embeds: [
            new EmbedBuilder()
              .setColor(CHAMP_COLOR)
              .setTitle(`🔐 Sala do confronto — ${slotLabel(match.slot)}`)
              .setDescription(
                `Nome da sala: **${CHAMPIONSHIP_ROOM_NAME}**\nSenha: **${password}**`,
              ),
          ],
          allowedMentions: club.discordRoleId ? { roles: [club.discordRoleId] } : { parse: [] },
        })
        .catch(() => {});
    }
  }

  async function handleRoom(interaction, matchId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const password = generateChampionshipRoomPassword();
    const match = await championshipService.setRoom({
      matchId,
      roomName: CHAMPIONSHIP_ROOM_NAME,
      roomPassword: password,
      actorDiscordId: interaction.user.id,
    });
    const championship = await championshipService.getChampionshipById(match.championshipId);
    await postRoomToClubs(match, await clubsFor(championship), password);
    await interaction.editReply({
      content: `✅ Sala gerada (**${CHAMPIONSHIP_ROOM_NAME}** · senha **${password}**) e enviada aos dois clubes.`,
    });
  }

  /** @param {import("discord.js").ButtonInteraction | import("discord.js").StringSelectMenuInteraction} interaction @param {string} matchIdArg */
  async function handleResultOpen(interaction, matchIdArg) {
    // 1.15.20: só o ORGANIZADOR define o resultado do campeonato.
    if (!isOrganizer(interaction.member)) {
      throw new ChampionshipError("X", "Apenas o ORGANIZADOR pode registrar o resultado.");
    }
    const matchId = interaction.isStringSelectMenu?.() ? interaction.values[0] : matchIdArg;
    const match = await championshipService.getMatchById(matchId);
    if (!match)
      throw new ChampionshipError("CHAMPIONSHIP_MATCH_NOT_FOUND", "Confronto não encontrado.");
    const championship = await championshipService.getChampionshipById(match.championshipId);
    const clubs = await clubsFor(championship);
    const row = new ActionRowBuilder();
    for (const clubId of [match.homeClubId, match.awayClubId]) {
      if (!clubId) continue;
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`${PREFIX}result-win:${matchId}:${clubId}`)
          .setLabel(`Winner: ${clubName(clubs.get(clubId))}`.slice(0, 80))
          .setStyle(ButtonStyle.Primary),
      );
    }
    await interaction.reply({
      content: `Registre o resultado de **${slotLabel(match.slot)}** (${clubName(clubs.get(match.homeClubId))} × ${clubName(clubs.get(match.awayClubId))}). Escolha o vencedor:`,
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} matchId @param {string} winnerClubId */
  async function handleResultWinner(interaction, matchId, winnerClubId) {
    if (!isOrganizer(interaction.member)) {
      throw new ChampionshipError("X", "Apenas o ORGANIZADOR pode registrar o resultado.");
    }
    const modal = new ModalBuilder()
      .setCustomId(`${PREFIX}result-modal:${matchId}:${winnerClubId}`)
      .setTitle("Placar agregado");
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("home")
          .setLabel("Gols do mandante")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(3),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("away")
          .setLabel("Gols do visitante")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(3),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("decision")
          .setLabel("Decisão: normal, ouro ou penaltis")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(12)
          .setPlaceholder("normal"),
      ),
    );
    await interaction.showModal(modal);
  }

  /** @param {string} raw */
  function parseDecision(raw) {
    const normalized = raw.trim().toLowerCase();
    if (normalized.startsWith("ouro") || normalized.includes("gold")) return "GOLDEN_GOAL";
    if (normalized.startsWith("pen") || normalized.startsWith("pên")) return "PENALTIES";
    return "REGULATION";
  }

  /** @param {import("discord.js").ModalSubmitInteraction} interaction @param {string} matchId @param {string} winnerClubId */
  async function handleResultModal(interaction, matchId, winnerClubId) {
    const homeScore = Number(interaction.fields.getTextInputValue("home").trim());
    const awayScore = Number(interaction.fields.getTextInputValue("away").trim());
    const decisionType = parseDecision(interaction.fields.getTextInputValue("decision"));
    // 1.15.20: só o ORGANIZADOR define o resultado. Registra diretamente (autoritativo), auditado.
    if (!isOrganizer(interaction.member)) {
      throw new ChampionshipError("X", "Apenas o ORGANIZADOR pode registrar o resultado.");
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const match = await championshipService.resolveDispute({
      matchId,
      winnerClubId,
      homeScore,
      awayScore,
      decisionType,
      actorDiscordId: interaction.user.id,
      justification: "Registro pelo organizador",
    });
    const championship = await championshipService.getChampionshipById(match.championshipId);
    await refreshLiveBoard(championship, {
      ping: true,
      note: "Resultado registrado! Placar atualizado.",
    });
    await interaction.editReply({
      content: "✅ Resultado aplicado: pontos de clube, MMR e avanço na chave atualizados.",
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} matchId @param {string} advancingClubId */
  async function handleWalkover(interaction, matchId, advancingClubId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const match = await championshipService.applyWalkover({
      matchId,
      advancingClubId,
      actorDiscordId: interaction.user.id,
      reason: "Aplicado pelo organizador",
    });
    const championship = await championshipService.getChampionshipById(match.championshipId);
    await refreshLiveBoard(championship, { ping: true, note: "W.O. aplicado — a chave avançou." });
    await interaction.editReply({
      content: "✅ W.O. aplicado: o clube presente avançou e recebeu +1 ponto.",
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} championshipId */
  async function handleRefresh(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferUpdate();
    const championship = await championshipService.getChampionshipById(championshipId);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    const clubs = await clubsFor(championship);
    const availableClubs = await availableClubsForEnroll(championship);
    await refreshLiveBoard(championship);
    await interaction.editReply({
      embeds: [buildLiveEmbed(championship, clubs)],
      components: buildManageComponents(championship, clubs, availableClubs),
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} championshipId */
  async function handleCancel(interaction, championshipId) {
    if (!isOrganizer(interaction.member)) throw new ChampionshipError("X", "Apenas ORGANIZADOR.");
    await interaction.deferUpdate();
    await championshipService.cancelChampionship({
      championshipId,
      reason: "Cancelado pelo organizador",
      actorDiscordId: interaction.user.id,
    });
    const championship = await championshipService.getChampionshipById(championshipId);
    await refreshLiveBoard(championship, { ping: false, note: "Campeonato cancelado." });
    liveMessages.delete(championshipId);
    await interaction.editReply({
      content: "Campeonato cancelado. Resultados já aplicados permanecem válidos.",
      embeds: [],
      components: [],
    });
  }

  /** @param {import("discord.js").ButtonInteraction} interaction */
  async function handleLineupMenu(interaction) {
    const club = await clubService.getClubByMemberDiscordUserId(interaction.user.id);
    if (!club) throw new ChampionshipError("X", "Você não é membro de nenhum clube ativo.");
    const championships = await championshipService.listActiveChampionships({ guildId: guild.id });
    /** @type {Array<{ matchId: string, label: string }>} */
    const options = [];
    for (const championship of championships) {
      for (const match of championship.matches) {
        const inMatch = match.homeClubId === club.id || match.awayClubId === club.id;
        if (
          inMatch &&
          !match.checkInOpenedAt &&
          match.state !== "COMPLETED" &&
          match.state !== "WALKOVER"
        ) {
          options.push({
            matchId: match.id,
            label: `${slotLabel(match.slot)} · ${LANGUAGE_LABELS[championship.language]}`,
          });
        }
      }
    }
    if (options.length === 0) {
      await interaction.reply({
        content:
          "Seu clube não tem confrontos abertos para escalar no momento (a escalação fica disponível depois que a chave é montada e antes do check-in).",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const select = new StringSelectMenuBuilder()
      .setCustomId(`${PREFIX}lineup`)
      .setPlaceholder("Escolha o confronto para escalar")
      .addOptions(
        options.slice(0, 25).map((o) => ({ label: o.label.slice(0, 100), value: o.matchId })),
      );
    await interaction.reply({
      content: "Escolha o confronto que você quer escalar:",
      components: [new ActionRowBuilder().addComponents(select)],
      flags: MessageFlags.Ephemeral,
    });
  }

  /** @param {import("discord.js").ButtonInteraction | import("discord.js").StringSelectMenuInteraction} interaction @param {string} matchIdArg */
  async function handleLineupOpen(interaction, matchIdArg) {
    const matchId = interaction.isStringSelectMenu?.() ? interaction.values[0] : matchIdArg;
    const club = await clubService.getClubByMemberDiscordUserId(interaction.user.id);
    if (!club) throw new ChampionshipError("X", "Só um fundador ou diretor escala o clube.");
    assertFounderOrDirector(club, interaction.user.id);
    const match = await championshipService.getMatchById(matchId);
    if (!match)
      throw new ChampionshipError("CHAMPIONSHIP_MATCH_NOT_FOUND", "Confronto não encontrado.");
    if (club.id !== match.homeClubId && club.id !== match.awayClubId) {
      throw new ChampionshipError(
        "CHAMPIONSHIP_CLUB_NOT_IN_MATCH",
        "Seu clube não joga este confronto.",
      );
    }
    lineupDrafts.set(`${matchId}:${club.id}:${interaction.user.id}`, {
      starters: [],
      reserves: [],
    });
    const championship = await championshipService.getChampionshipById(match.championshipId);
    const starters = new UserSelectMenuBuilder()
      .setCustomId(`${PREFIX}lineup-st:${matchId}:${club.id}`)
      .setPlaceholder(`Titulares (${championship.teamSize})`)
      .setMinValues(championship.teamSize)
      .setMaxValues(championship.teamSize);
    const reserves = new UserSelectMenuBuilder()
      .setCustomId(`${PREFIX}lineup-rs:${matchId}:${club.id}`)
      .setPlaceholder(`Reservas (até ${CHAMPIONSHIP_MAX_RESERVES}) — opcional`)
      .setMinValues(0)
      .setMaxValues(CHAMPIONSHIP_MAX_RESERVES);
    const save = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}lineup-save:${matchId}:${club.id}`)
        .setLabel("Save lineup")
        .setStyle(ButtonStyle.Success),
    );
    await interaction.reply({
      content: `Escale **${clubName(club)}** para ${slotLabel(match.slot)}. Escolha os titulares e (opcional) reservas, depois salve.`,
      components: [
        new ActionRowBuilder().addComponents(starters),
        new ActionRowBuilder().addComponents(reserves),
        save,
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  /** @param {import("discord.js").UserSelectMenuInteraction} interaction @param {"starters"|"reserves"} kind @param {string} matchId @param {string} clubId */
  async function handleLineupSelect(interaction, kind, matchId, clubId) {
    const key = `${matchId}:${clubId}:${interaction.user.id}`;
    const draft = lineupDrafts.get(key) ?? { starters: [], reserves: [] };
    draft[kind] = [...interaction.values];
    lineupDrafts.set(key, draft);
    await interaction.deferUpdate();
  }

  /** @param {import("discord.js").ButtonInteraction} interaction @param {string} matchId @param {string} clubId */
  async function handleLineupSave(interaction, matchId, clubId) {
    const key = `${matchId}:${clubId}:${interaction.user.id}`;
    const draft = lineupDrafts.get(key);
    if (!draft) throw new ChampionshipError("X", "Rascunho de escalação expirado. Abra de novo.");
    const club = await clubService.getClubByMemberDiscordUserId(interaction.user.id);
    if (!club || club.id !== clubId) throw new ChampionshipError("X", "Seu clube não confere.");
    assertFounderOrDirector(club, interaction.user.id);
    const match = await championshipService.getMatchById(matchId);
    if (!match)
      throw new ChampionshipError("CHAMPIONSHIP_MATCH_NOT_FOUND", "Confronto não encontrado.");
    const championship = await championshipService.getChampionshipById(match.championshipId);
    if (!championship)
      throw new ChampionshipError("CHAMPIONSHIP_NOT_FOUND", "Campeonato não encontrado.");
    assertLineup({
      starters: draft.starters,
      reserves: draft.reserves,
      teamSize: championship.teamSize,
    });
    const memberByUser = new Map(
      club.memberships.filter((m) => !m.leftAt).map((m) => [m.profile.discordUserId, m.profileId]),
    );
    /** @type {Array<{ profileId: string, discordUserId: string, role: "STARTER" | "RESERVE" }>} */
    const players = [];
    for (const userId of draft.starters) {
      const profileId = memberByUser.get(userId);
      if (!profileId)
        throw new ChampionshipError(
          "X",
          "Todos os escalados precisam ser membros ativos do seu clube.",
        );
      players.push({ profileId, discordUserId: userId, role: "STARTER" });
    }
    for (const userId of draft.reserves) {
      const profileId = memberByUser.get(userId);
      if (!profileId)
        throw new ChampionshipError(
          "X",
          "Todos os reservas precisam ser membros ativos do seu clube.",
        );
      players.push({ profileId, discordUserId: userId, role: "RESERVE" });
    }
    await championshipService.registerLineup({
      matchId,
      clubId,
      players,
      actorDiscordId: interaction.user.id,
    });
    lineupDrafts.delete(key);
    await interaction.update({
      content: `✅ Escalação de **${clubName(club)}** salva (${draft.starters.length} titulares, ${draft.reserves.length} reservas).`,
      components: [],
    });
  }

  // ───────────────────────────── Dispatch ─────────────────────────────

  /** @param {import("discord.js").Interaction} interaction */
  async function handleInteraction(interaction) {
    if (!("customId" in interaction) || !interaction.customId?.startsWith(PREFIX)) return;
    const customId = interaction.customId;
    const rest = customId.slice(PREFIX.length);
    const [action, ...args] = rest.split(":");
    const lease = `${interaction.user.id}:${customId}`;
    const release = gate.enter(lease);
    if (!release) return;
    try {
      switch (action) {
        case "create":
          return await handleCreate(interaction);
        case "create-modal":
          return await handleCreateModal(interaction);
        case "enroll":
          return await handleEnroll(interaction);
        case "enroll-pick":
          return await handleEnrollPick(interaction);
        case "camp":
          return await handleCampToggle(interaction);
        case "panel":
          return await handlePanel(interaction);
        case "entry":
          return await handleEntrySelect(interaction, args[0]);
        case "approve":
          return await handleApprove(interaction, args[0]);
        case "reject":
          return await handleRejectButton(interaction, args[0]);
        case "reject-modal":
          return await handleRejectModal(interaction, args[0]);
        case "admin-enroll":
          return await handleAdminEnroll(interaction, args[0]);
        case "remove":
          return await handleRemove(interaction, args[0]);
        case "bracket":
          return await handleBuildBracket(interaction, args[0]);
        case "sched":
          return await handleScheduleOpen(interaction, args[0]);
        case "sched-pick":
          return await handleSchedulePick(interaction, args[0]);
        case "sched-modal":
          return await handleScheduleModal(interaction, args[0]);
        case "publish":
          return await handlePublish(interaction, args[0]);
        case "advance":
          return await handleAdvanceHybrid(interaction, args[0]);
        case "match":
          return await handleMatchSelect(interaction);
        case "match-page":
          return await handleMatchPage(interaction, args[0], args[1]);
        case "checkin":
          return await handleOpenCheckIn(interaction, args[0]);
        case "present":
          return await handlePresent(interaction, args[0]);
        case "room":
          return await handleRoom(interaction, args[0]);
        case "result":
          return await handleResultOpen(interaction, args[0]);
        case "result-win":
          return await handleResultWinner(interaction, args[0], args[1]);
        case "result-modal":
          return await handleResultModal(interaction, args[0], args[1]);
        case "wo":
          return await handleWalkover(interaction, args[0], args[1]);
        case "refresh":
          return await handleRefresh(interaction, args[0]);
        case "cancel":
          return await handleCancel(interaction, args[0]);
        case "lineup-menu":
          return await handleLineupMenu(interaction);
        case "lineup":
          return await handleLineupOpen(interaction, args[0]);
        case "lineup-st":
          return await handleLineupSelect(interaction, "starters", args[0], args[1]);
        case "lineup-rs":
          return await handleLineupSelect(interaction, "reserves", args[0], args[1]);
        case "lineup-save":
          return await handleLineupSave(interaction, args[0], args[1]);
        default:
          return;
      }
    } catch (error) {
      await respondToInteractionSafely({
        interaction,
        payload: { content: championshipErrorMessage(error), flags: MessageFlags.Ephemeral },
        logger,
        context: "campeonato:interaction",
      });
      if (!(error instanceof ChampionshipError)) {
        logger.error(
          { error: discordErrorDetails(error), action },
          "Falha ao tratar interação de campeonato.",
        );
      }
    } finally {
      release();
    }
  }

  const onInteraction = protectDiscordEvent(handleInteraction, {
    logger,
    eventName: "campeonato:interactionCreate",
  });

  /** Recria o painel âncora apenas quando O PRÓPRIO painel é apagado (comparando pelo id rastreado),
   * nunca por uma exclusão qualquer no canal — assim ele nunca é duplicado. Uma exclusão de outra
   * mensagem não faz nada; o painel também é garantido a cada boot. @param {import("discord.js").Message | import("discord.js").PartialMessage} message */
  async function handleMessageDelete(message) {
    if (message?.channelId !== config.championshipChannelId) return;
    if (!anchorMessageId || message.id !== anchorMessageId) return;
    anchorMessageId = null;
    await ensureAnchorPanel();
  }

  const onMessageDelete = protectDiscordEvent(handleMessageDelete, {
    logger,
    eventName: "campeonato:messageDelete",
  });

  /** Recria o painel âncora se ele estiver entre as mensagens de uma exclusão em massa (purge/limpeza
   * do canal). @param {import("discord.js").Collection<string, import("discord.js").Message | import("discord.js").PartialMessage>} messages */
  async function handleMessageBulkDelete(messages) {
    if (!anchorMessageId || !messages?.has?.(anchorMessageId)) return;
    anchorMessageId = null;
    await ensureAnchorPanel();
  }

  const onMessageBulkDelete = protectDiscordEvent(handleMessageBulkDelete, {
    logger,
    eventName: "campeonato:messageBulkDelete",
  });

  /** Garante o painel âncora no canal de campeonato. */
  async function ensureAnchorPanel() {
    const channel = await client.channels.fetch(config.championshipChannelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return;
    const recent = await channel.messages.fetch({ limit: 20 }).catch(() => null);
    const mine = recent?.find(
      (m) =>
        m.author.id === client.user.id &&
        m.components.length > 0 &&
        m.embeds[0]?.title === "🏆 Campeonatos SOPO",
    );
    if (mine) {
      anchorMessageId = mine.id;
      return;
    }
    const sent = await channel.send(buildAnchorPanel()).catch(() => null);
    if (sent) anchorMessageId = sent.id;
  }

  // Ponte para o app web: as ações do painel do organizador na web chamam estas funções para
  // produzir os mesmos efeitos no Discord (placar ao vivo, canal dos fundadores, anúncio de check-in,
  // sala). Recebem ids e recarregam o estado do serviço — o app web nunca lida com objetos do Discord.
  // Todas engolem falhas do Discord (permissão, rate-limit, canal removido) e apenas registram: a
  // gravação no banco já aconteceu do lado do app web, então um efeito colateral que falha NUNCA deve
  // derrubar a resposta da web nem desfazer a ação.
  /** @param {string} label @param {() => Promise<void>} fn */
  async function runBridge(label, fn) {
    try {
      await fn();
    } catch (error) {
      logger.error(
        { error: discordErrorDetails(error), bridge: label },
        "Efeito de campeonato no Discord falhou (ação da web).",
      );
    }
  }
  bridge.refreshLiveBoard = (championshipId, options) =>
    runBridge("refreshLiveBoard", async () => {
      const championship = await championshipService.getChampionshipById(championshipId);
      if (championship) await refreshLiveBoard(championship, options ?? {});
    });
  bridge.ensureFoundersChannel = (championshipId) =>
    runBridge("ensureFoundersChannel", async () => {
      const championship = await championshipService.getChampionshipById(championshipId);
      if (championship) await ensureFoundersChannel(championship, await clubsFor(championship));
    });
  bridge.announceCheckIn = (matchId) =>
    runBridge("announceCheckIn", async () => {
      const match = await championshipService.getMatchById(matchId);
      if (!match) return;
      const championship = await championshipService.getChampionshipById(match.championshipId);
      if (championship) await announceCheckIn(match, await clubsFor(championship));
    });
  bridge.postRoom = (matchId, password) =>
    runBridge("postRoom", async () => {
      const match = await championshipService.getMatchById(matchId);
      if (!match) return;
      const championship = await championshipService.getChampionshipById(match.championshipId);
      if (championship) await postRoomToClubs(match, await clubsFor(championship), password);
    });

  return Object.freeze({
    async start() {
      // RF-CAM-012: confrontos em check-in no momento do reinício voltam para SCHEDULED (pausados).
      const recovered = await championshipService.recoverActiveMatches().catch((error) => {
        logger.error(
          { error: discordErrorDetails(error) },
          "Falha ao recuperar campeonatos após reinício.",
        );
        return [];
      });
      for (const championship of recovered) {
        await refreshLiveBoard(championship, {
          ping: false,
          note: "Retomado após reinício — confrontos em check-in foram pausados.",
        }).catch(() => {});
      }
      await ensureAnchorPanel();
      client.on(Events.InteractionCreate, onInteraction);
      client.on(Events.MessageDelete, onMessageDelete);
      client.on(Events.MessageBulkDelete, onMessageBulkDelete);
      logger.info("Controlador de campeonato iniciado.");
      return async () => {
        client.off(Events.InteractionCreate, onInteraction);
        client.off(Events.MessageDelete, onMessageDelete);
        client.off(Events.MessageBulkDelete, onMessageBulkDelete);
      };
    },
  });
}
