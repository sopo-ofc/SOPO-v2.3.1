import { EmbedBuilder } from "discord.js";

/**
 * Monta uma mensagem no estilo dos POSTS DE AJUDA: um embed limpo por idioma (inglês, português,
 * espanhol), cada um com uma só bandeira no título — em vez de amontoar as 3 línguas no mesmo card.
 *
 * Cada campo de conteúdo é uma tupla `[en, pt, es]`. O `author` aparece só no primeiro card e o
 * `footer`/`timestamp` só no último, para não repetir. Componentes (botões, menus) NÃO passam por
 * aqui — eles continuam com um rótulo curto trilíngue, porque um botão não pode ser dividido.
 *
 * @param {{
 *   color?: number,
 *   author?: string,
 *   title?: [string, string, string],
 *   description?: [string, string, string],
 *   fields?: Array<{ name: [string, string, string], value: [string, string, string], inline?: boolean }>,
 *   footer?: [string, string, string],
 *   timestamp?: Date | number | null,
 * }} spec
 * @returns {import("discord.js").APIEmbed[]}
 */
export function trilingualEmbeds(spec) {
  const flags = ["🇺🇸", "🇧🇷", "🇪🇸"];
  return flags.map((flag, index) => {
    const embed = new EmbedBuilder();
    if (spec.color != null) embed.setColor(spec.color);
    if (spec.author && index === 0) embed.setAuthor({ name: spec.author });
    if (spec.title) embed.setTitle(`${flag} ${spec.title[index]}`);
    if (spec.description) embed.setDescription(spec.description[index]);
    if (spec.fields?.length) {
      embed.addFields(
        spec.fields.map((field) => ({
          name: field.name[index],
          value: field.value[index],
          inline: field.inline ?? false,
        })),
      );
    }
    const isLast = index === flags.length - 1;
    if (spec.footer && isLast) embed.setFooter({ text: spec.footer[index] });
    if (spec.timestamp != null && isLast) embed.setTimestamp(spec.timestamp);
    return embed.toJSON();
  });
}
