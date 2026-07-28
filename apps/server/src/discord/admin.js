import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  Events,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { discordErrorDetails } from "./error-details.js";
import { protectDiscordEvent } from "./interaction-safety.js";

// Painel de administração no Discord (item 17, 2.2.1). Um comando /admin, restrito a quem tem o cargo
// ADMIN, abre um painel EFÊMERO (só o admin vê) com ações de moderação: ajustar o MMR de um jogador
// (grava no ledger com motivo ADMIN_ADJUSTMENT) e ver os pedidos de criação de clube pendentes. Toda a
// escrita deste painel é em INGLÊS (pedido do projeto). Roda no canal de admin já existente.

const ADMIN_COMMAND_NAME = "admin";
const PREFIX = "admin:";
const BTN_MMR = `${PREFIX}mmr`;
const BTN_POINTS = `${PREFIX}points`;
const BTN_PENDING = `${PREFIX}pending`;
const MODAL_MMR = `${PREFIX}mmr-modal`;
const MODAL_POINTS = `${PREFIX}points-modal`;

/** Extrai um ID do Discord de uma menção (`<@123>`) ou de um ID cru. @param {string} raw */
function parseDiscordId(raw) {
  const match = String(raw ?? "").match(/\d{5,}/);
  return match ? match[0] : null;
}

/**
 * @param {{
 *   client: import("discord.js").Client, guild: import("discord.js").Guild,
 *   config: { adminChannelId?: string | null, adminRoleId?: string | null },
 *   playerService: any, clubService: any, logger: any,
 * }} deps
 */
export function createAdminController({ client, guild, config, playerService, clubService, logger }) {
  const adminRoleId = config?.adminRoleId ?? null;

  function buildCommand() {
    return new SlashCommandBuilder()
      .setName(ADMIN_COMMAND_NAME)
      .setDescription("Abrir o painel de administração (ferramentas de moderação)")
      .setDMPermission(false)
      .toJSON();
  }

  async function registerCommand() {
    const definition = buildCommand();
    const existing = (await guild.commands.fetch()).find((c) => c.name === ADMIN_COMMAND_NAME);
    if (existing) await guild.commands.edit(existing.id, definition);
    else await guild.commands.create(definition);
  }

  /** Confere se quem interage tem o cargo ADMIN. @param {any} interaction */
  async function isAdmin(interaction) {
    if (!adminRoleId) return false;
    const member =
      interaction.member ?? (await guild.members.fetch(interaction.user.id).catch(() => null));
    const roles = member?.roles;
    if (!roles) return false;
    if (roles.cache && typeof roles.cache.has === "function") return roles.cache.has(adminRoleId);
    if (Array.isArray(roles)) return roles.includes(adminRoleId);
    if (typeof roles.has === "function") return roles.has(adminRoleId);
    return false;
  }

  function panelPayload() {
    const embed = new EmbedBuilder()
      .setTitle("🛠️ Painel de Administração do SOPO")
      .setDescription(
        "Ferramentas de moderação para administradores.\n\n" +
          "• **Ajustar MMR do jogador** — adiciona ou remove MMR de um jogador (registrado como ajuste de admin).\n" +
          "• **Ajustar pontos do clube** — adiciona ou remove pontos de liga de um clube.\n" +
          "• **Aprovações pendentes** — lista as criações de clube aguardando análise.",
      )
      .setColor(0xffbf00);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(BTN_MMR).setLabel("Ajustar MMR do jogador").setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(BTN_POINTS)
        .setLabel("Ajustar pontos do clube")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(BTN_PENDING)
        .setLabel("Aprovações pendentes")
        .setStyle(ButtonStyle.Secondary),
    );
    return { embeds: [embed], components: [row], flags: MessageFlags.Ephemeral };
  }

  function mmrModal() {
    return new ModalBuilder()
      .setCustomId(MODAL_MMR)
      .setTitle("Ajustar MMR do jogador")
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("player")
            .setLabel("Jogador (ID do Discord ou @menção)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true),
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("amount")
            .setLabel("Valor (ex.: 50 ou -30)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true),
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("reason")
            .setLabel("Motivo (opcional)")
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(false),
        ),
      );
  }

  async function handleMmrModal(interaction) {
    const discordUserId = parseDiscordId(interaction.fields.getTextInputValue("player"));
    const amount = Number.parseInt(interaction.fields.getTextInputValue("amount"), 10);
    const reason = (interaction.fields.getTextInputValue("reason") ?? "").trim();
    if (!discordUserId) {
      await interaction.reply({ content: "❌ Jogador inválido. Cole um ID do Discord ou uma @menção.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (!Number.isInteger(amount) || amount === 0) {
      await interaction.reply({ content: "❌ O valor precisa ser um número inteiro diferente de zero (ex.: 50 ou -30).", flags: MessageFlags.Ephemeral });
      return;
    }
    try {
      const updated = await playerService.applyMmrChange({
        discordUserId,
        amount,
        reason: "ADMIN_ADJUSTMENT",
        sourceType: "admin",
        actorDiscordId: interaction.user.id,
        idempotencyKey: `admin-mmr:${interaction.id}`,
        now: new Date(),
      });
      const newMmr = updated?.mmr ?? updated?.balanceAfter ?? "atualizado";
      await interaction.reply({
        content: `✅ Ajustei <@${discordUserId}> em **${amount > 0 ? `+${amount}` : amount}** de MMR. Novo MMR: **${newMmr}**.${reason ? `\nMotivo: ${reason}` : ""}`,
        flags: MessageFlags.Ephemeral,
      });
    } catch (error) {
      logger.warn({ discordError: discordErrorDetails(error) }, "Falha no ajuste de MMR pelo painel de admin.");
      await interaction.reply({
        content: "❌ Não consegui ajustar o MMR. Confira se o jogador tem perfil (precisa ter entrado no ranking).",
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  function pointsModal() {
    return new ModalBuilder()
      .setCustomId(MODAL_POINTS)
      .setTitle("Ajustar pontos do clube")
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("club")
            .setLabel("ID do clube (copie da aba Admin no site)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true),
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("amount")
            .setLabel("Valor (ex.: 3 ou -1)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true),
        ),
      );
  }

  async function handlePointsModal(interaction) {
    const clubId = (interaction.fields.getTextInputValue("club") ?? "").trim();
    const amount = Number.parseInt(interaction.fields.getTextInputValue("amount"), 10);
    if (!clubId) {
      await interaction.reply({ content: "❌ O ID do clube é obrigatório.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (!Number.isInteger(amount) || amount === 0) {
      await interaction.reply({ content: "❌ O valor precisa ser um número inteiro diferente de zero.", flags: MessageFlags.Ephemeral });
      return;
    }
    try {
      const updated = await clubService.adjustClubPoints({
        clubId,
        amount,
        actorDiscordId: interaction.user.id,
      });
      await interaction.reply({
        content: `✅ Ajustei os pontos do clube em **${amount > 0 ? `+${amount}` : amount}**. Novos pontos: **${updated?.clubPoints ?? "atualizado"}**.`,
        flags: MessageFlags.Ephemeral,
      });
    } catch (error) {
      logger.warn({ discordError: discordErrorDetails(error) }, "Falha no ajuste de pontos de clube pelo painel de admin.");
      await interaction.reply({
        content: "❌ Não consegui ajustar os pontos do clube. Confira o ID.",
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  async function handlePending(interaction) {
    let requests = [];
    try {
      requests = (await clubService.listPendingAdminRequests()) ?? [];
    } catch (error) {
      logger.warn({ discordError: discordErrorDetails(error) }, "Falha ao listar aprovações pendentes.");
    }
    if (requests.length === 0) {
      await interaction.reply({ content: "✅ Nenhuma aprovação pendente.", flags: MessageFlags.Ephemeral });
      return;
    }
    const lines = requests.slice(0, 15).map((request) => {
      const name = request.name ?? request.clubName ?? "Clube sem nome";
      const thread = request.threadId ? ` — <#${request.threadId}>` : "";
      return `• **${name}**${thread}`;
    });
    const embed = new EmbedBuilder()
      .setTitle("⏳ Aprovações pendentes")
      .setDescription(
        `${lines.join("\n")}\n\nAprove ou recuse cada pedido dentro do tópico de criação (os administradores são adicionados lá automaticamente).`,
      )
      .setColor(0xffbf00);
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }

  async function handleInteraction(interaction) {
    if (interaction.inGuild() && interaction.guildId !== guild.id) return;
    const isCommand =
      interaction.isChatInputCommand() && interaction.commandName === ADMIN_COMMAND_NAME;
    const isComponent =
      (interaction.isButton() || interaction.isModalSubmit()) &&
      "customId" in interaction &&
      interaction.customId.startsWith(PREFIX);
    if (!isCommand && !isComponent) return;

    // Portão de segurança: só o cargo ADMIN usa qualquer parte do painel.
    if (!(await isAdmin(interaction))) {
      await interaction
        .reply({ content: "⛔ Este painel é só para administradores.", flags: MessageFlags.Ephemeral })
        .catch(() => undefined);
      return;
    }

    try {
      if (isCommand) {
        await interaction.reply(panelPayload());
      } else if (interaction.isButton() && interaction.customId === BTN_MMR) {
        await interaction.showModal(mmrModal());
      } else if (interaction.isButton() && interaction.customId === BTN_POINTS) {
        await interaction.showModal(pointsModal());
      } else if (interaction.isButton() && interaction.customId === BTN_PENDING) {
        await handlePending(interaction);
      } else if (interaction.isModalSubmit() && interaction.customId === MODAL_MMR) {
        await handleMmrModal(interaction);
      } else if (interaction.isModalSubmit() && interaction.customId === MODAL_POINTS) {
        await handlePointsModal(interaction);
      }
    } catch (error) {
      logger.error({ discordError: discordErrorDetails(error) }, "Falha ao processar uma interação do painel de admin.");
      await interaction
        .reply({ content: "Algo deu errado. Tente novamente.", flags: MessageFlags.Ephemeral })
        .catch(() => undefined);
    }
  }

  const onInteractionCreate = protectDiscordEvent(handleInteraction, {
    logger,
    eventName: "admin:interactionCreate",
  });

  return Object.freeze({
    async start() {
      if (!adminRoleId) {
        logger.warn("Painel de admin desativado: DISCORD_ROLE_ADMIN_ID não configurado.");
        return () => undefined;
      }
      await registerCommand().catch((error) =>
        logger.warn({ discordError: discordErrorDetails(error) }, "Falha ao registrar o comando /admin."),
      );
      client.on(Events.InteractionCreate, onInteractionCreate);
      logger.info("Painel de admin (/admin) pronto.");
      return () => client.off(Events.InteractionCreate, onInteractionCreate);
    },
  });
}
