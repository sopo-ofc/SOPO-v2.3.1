import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { localizedName } from "./locale.js";

const WIDTH = 1000;

// Por que isto existe: o @napi-rs/canvas NÃO carrega fontes do sistema sozinho, e a imagem Docker
// "slim" usada no Render não traz NENHUMA fonte instalada. Sem uma fonte disponível, todo o TEXTO
// dos cards (nomes, números, títulos) sai invisível — só as formas aparecem, exatamente o sintoma
// de "as imagens do bot vêm sem nome". Registramos explicitamente uma fonte conhecida por caminho.
// O Dockerfile instala a família DejaVu nesses caminhos; em dev local (macOS/Windows) esses
// caminhos não existem, então caímos de volta em "sans-serif", que ali é resolvido normalmente
// pelas fontes do sistema. Assim o texto aparece tanto no Render quanto no desenvolvimento local.
const FONT_FAMILY = "SopoSans";
const BUNDLED_FONT_PATHS = Object.freeze([
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]);
let registeredCustomFont = false;
for (const fontPath of BUNDLED_FONT_PATHS) {
  try {
    if (GlobalFonts.registerFromPath(fontPath, FONT_FAMILY)) {
      registeredCustomFont = true;
    }
  } catch {
    // Caminho ausente (ex.: dev local, que já tem fontes do sistema) — ignora e mantém o fallback.
  }
}
const FONT = registeredCustomFont ? FONT_FAMILY : "sans-serif";

const colors = Object.freeze({
  background: "#080D14",
  surface: "#111925",
  surfaceElevated: "#172231",
  border: "#263548",
  text: "#F8FAFC",
  muted: "#94A3B8",
  teal: "#20C997",
  blue: "#5C7CFA",
  gold: "#FFD43B",
  silver: "#CED4DA",
  bronze: "#D97706",
  red: "#FF6B6B",
});

const rankColors = Object.freeze({
  AMATEUR: "#94A3B8",
  ACADEMY: "#4DABF7",
  SEMI_PRO: "#38D9A9",
  PROFESSIONAL: "#B197FC",
  STAR: "#FF922B",
  HIGH_PERFORMANCE: "#FFD43B",
});

const rankSteps = Object.freeze([
  Object.freeze({ id: "AMATEUR", minimumMmr: 0 }),
  Object.freeze({ id: "ACADEMY", minimumMmr: 700 }),
  Object.freeze({ id: "SEMI_PRO", minimumMmr: 1000 }),
  Object.freeze({ id: "PROFESSIONAL", minimumMmr: 1300 }),
  Object.freeze({ id: "STAR", minimumMmr: 1600 }),
  Object.freeze({ id: "HIGH_PERFORMANCE", minimumMmr: 1900 }),
]);

/** @typedef {import("@napi-rs/canvas").SKRSContext2D} CanvasContext */
/** @typedef {Awaited<ReturnType<ReturnType<typeof import("@sopo/core").createPlayerService>["listRanking"]>>} RankingPage */
/** @typedef {Awaited<ReturnType<ReturnType<typeof import("@sopo/core").createPlayerService>["getProfile"]>>} PlayerView */

/**
 * @param {CanvasContext} context
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {number} radius
 */
function roundedPath(context, x, y, width, height, radius) {
  const safeRadius = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + safeRadius, y);
  context.lineTo(x + width - safeRadius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + safeRadius);
  context.lineTo(x + width, y + height - safeRadius);
  context.quadraticCurveTo(x + width, y + height, x + width - safeRadius, y + height);
  context.lineTo(x + safeRadius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - safeRadius);
  context.lineTo(x, y + safeRadius);
  context.quadraticCurveTo(x, y, x + safeRadius, y);
  context.closePath();
}

/**
 * @param {CanvasContext} context
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {number} radius
 * @param {string | import("@napi-rs/canvas").CanvasGradient} fill
 */
function fillRoundedRect(context, x, y, width, height, radius, fill) {
  roundedPath(context, x, y, width, height, radius);
  context.fillStyle = fill;
  context.fill();
}

/**
 * @param {CanvasContext} context
 * @param {string} text
 * @param {number} maximumWidth
 */
function truncateText(context, text, maximumWidth) {
  if (context.measureText(text).width <= maximumWidth) return text;
  let result = text;
  while (result.length > 1 && context.measureText(`${result}…`).width > maximumWidth) {
    result = result.slice(0, -1);
  }
  return `${result}…`;
}

/**
 * Remove apenas glifos que não são renderizados de forma consistente pelo Canvas entre Windows e
 * Linux. O nome original continua aparecendo no título nativo do Discord.
 * @param {string} value
 * @param {string} [fallback]
 */
function visualDisplayName(value, fallback = "Jogador") {
  const normalized = value
    .normalize("NFKC")
    .replace(/(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200D|\u20E3|\uFE0F)/gu, "")
    .replace(/\p{Cc}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return normalized || fallback;
}

/**
 * @param {CanvasContext} context
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {{ size: number, weight?: number, color?: string, align?: CanvasTextAlign, maximumWidth?: number }} style
 */
function drawText(context, text, x, y, style) {
  context.font = `${style.weight ?? 400} ${style.size}px ${FONT}`;
  context.fillStyle = style.color ?? colors.text;
  context.textAlign = style.align ?? "left";
  context.textBaseline = "alphabetic";
  const value = style.maximumWidth ? truncateText(context, text, style.maximumWidth) : text;
  context.fillText(value, x, y);
}

/**
 * @param {CanvasContext} context
 * @param {number} x
 * @param {number} y
 */
function drawBrand(context, x, y) {
  const gradient = context.createLinearGradient(x, y, x + 58, y + 58);
  gradient.addColorStop(0, colors.teal);
  gradient.addColorStop(1, colors.blue);
  fillRoundedRect(context, x, y, 58, 58, 16, gradient);
  drawText(context, "S", x + 29, y + 41, {
    size: 31,
    weight: 800,
    align: "center",
  });
}

/**
 * @param {CanvasContext} context
 * @param {string} displayName
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {string} accent
 */
function drawInitialAvatar(context, displayName, x, y, radius, accent) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = `${accent}33`;
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = accent;
  context.stroke();
  const initial = displayName.match(/[\p{L}\p{N}]/u)?.[0]?.toLocaleUpperCase("pt-BR") ?? "S";
  drawText(context, initial, x, y + 8, {
    size: radius,
    weight: 800,
    align: "center",
  });
}

/**
 * Desenha um avatar já carregado (foto do Discord, item 3a — 2.2.1) recortado em círculo, com um
 * aro no tom do rank. Se a imagem não veio (sem URL ou falha de carregamento), cai no avatar de
 * iniciais — o placar nunca quebra por causa de uma imagem remota.
 * @param {CanvasContext} context
 * @param {import("@napi-rs/canvas").Image | null} image
 * @param {string} displayName @param {number} x @param {number} y @param {number} radius @param {string} accent
 */
function drawAvatarImage(context, image, displayName, x, y, radius, accent) {
  if (!image) {
    drawInitialAvatar(context, displayName, x, y, radius, accent);
    return;
  }
  context.save();
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.closePath();
  context.clip();
  context.drawImage(image, x - radius, y - radius, radius * 2, radius * 2);
  context.restore();
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.lineWidth = 2;
  context.strokeStyle = accent;
  context.stroke();
}

/**
 * Pré-carrega fotos por URL fora do laço de desenho, tolerando falhas individualmente (null para as
 * que não carregarem). Mantém o `forEach` de desenho síncrono e nunca lança.
 * @param {(string | null | undefined)[]} urls
 * @returns {Promise<(import("@napi-rs/canvas").Image | null)[]>}
 */
async function preloadImages(urls) {
  return Promise.all(
    urls.map(async (url) => {
      if (!url) return null;
      try {
        return await loadImage(url);
      } catch {
        return null;
      }
    }),
  );
}

/** @param {number} rankingPosition */
function placementColor(rankingPosition) {
  if (rankingPosition === 1) return colors.gold;
  if (rankingPosition === 2) return colors.silver;
  if (rankingPosition === 3) return colors.bronze;
  return colors.blue;
}

/**
 * @param {CanvasContext} context
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 */
function drawBackground(context, x, y, width, height) {
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#0B121C");
  gradient.addColorStop(0.55, colors.background);
  gradient.addColorStop(1, "#101726");
  context.fillStyle = gradient;
  context.fillRect(x, y, width, height);

  const glow = context.createRadialGradient(width * 0.16, 0, 0, width * 0.16, 0, width * 0.7);
  glow.addColorStop(0, "#20C99722");
  glow.addColorStop(1, "#20C99700");
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
}

/**
 * @param {Date | string} value
 * @param {"en-US" | "pt-BR" | "es-ES"} locale
 */
function formatBrasiliaDate(value, locale) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

const rankingCardCopy = Object.freeze({
  "en-US": {
    title: "WORLD SCORE",
    subtitle: "OFFICIAL PLAYER RANKING",
    page: "PAGE",
    player: "PLAYER",
    position: "POSITION",
    emptyTitle: "The World Score is still empty.",
    emptySubtitle: "Create the first profile using the Discord button.",
    total: "PLAYERS",
    time: "BRASÍLIA TIME",
  },
  "pt-BR": {
    title: "SCORE MUNDIAL",
    subtitle: "CLASSIFICAÇÃO OFICIAL DE JOGADORES",
    page: "PÁGINA",
    player: "JOGADOR",
    position: "POSIÇÃO",
    emptyTitle: "O Score Mundial ainda está vazio.",
    emptySubtitle: "Crie o primeiro perfil usando o botão do Discord.",
    total: "JOGADORES",
    time: "HORÁRIO DE BRASÍLIA",
  },
  "es-ES": {
    title: "CLASIFICACIÓN MUNDIAL",
    subtitle: "CLASIFICACIÓN OFICIAL DE JUGADORES",
    page: "PÁGINA",
    player: "JUGADOR",
    position: "POSICIÓN",
    emptyTitle: "La Clasificación Mundial todavía está vacía.",
    emptySubtitle: "Crea el primer perfil usando el botón de Discord.",
    total: "JUGADORES",
    time: "HORA DE BRASILIA",
  },
});

/**
 * Gera o Score Mundial com dados reais, sem depender de imagens externas.
 * @param {RankingPage} ranking
 * @param {"trilingual" | "en-US" | "pt-BR" | "es-ES"} [locale]
 * @returns {Promise<Buffer>}
 */
export async function renderRankingCard(ranking, locale = "trilingual") {
  // O painel público fixo (modo "trilingual") é visto por todo mundo ao mesmo tempo, então o
  // cartão continua mostrando os três idiomas. Para caber nas áreas de largura fixa (o selo de
  // página, a coluna de posição), o inglês fica na linha/rótulo principal — seguindo a mesma
  // hierarquia usada no restante do bot — e português+espanhol ficam combinados numa segunda
  // linha menor, reaproveitando exatamente o layout de duas linhas que já existia (sem mudar
  // altura de linha nem posições verificadas visualmente antes só para caber um terceiro idioma).
  // Chrome do painel fixo em INGLÊS (1.15.20): antes cada rótulo trazia os três idiomas na mesma
  // linha ("PLAYER • JOGADOR • JUGADOR"), o que poluía a imagem. Como é chrome de painel (não texto
  // instrutivo), fica só em inglês — igual à regra de ligas/ranques nos painéis do Discord.
  const copy =
    locale === "trilingual"
      ? {
          title: "WORLD SCORE",
          subtitle: "OFFICIAL RANKING",
          page: "PAGE",
          player: "PLAYER",
          position: "POSITION",
          emptyTitle: rankingCardCopy["en-US"].emptyTitle,
          emptySubtitle: rankingCardCopy["en-US"].emptySubtitle,
          total: "PLAYERS",
          time: "BRASÍLIA TIME",
        }
      : rankingCardCopy[locale];
  const rowHeight = 78;
  const visibleRows = Math.max(1, ranking.items.length);
  const height = 250 + visibleRows * rowHeight + 72;
  const canvas = createCanvas(WIDTH, height);
  const context = canvas.getContext("2d");
  drawBackground(context, 0, 0, WIDTH, height);

  const topLine = context.createLinearGradient(38, 0, 962, 0);
  topLine.addColorStop(0, colors.teal);
  topLine.addColorStop(0.55, colors.blue);
  topLine.addColorStop(1, colors.gold);
  fillRoundedRect(context, 38, 24, 924, 5, 3, topLine);

  drawBrand(context, 42, 54);
  drawText(context, "SOPO", 118, 78, { size: 20, weight: 800, color: colors.teal });
  drawText(context, copy.title, 118, 112, { size: 34, weight: 800 });
  drawText(context, copy.subtitle, 42, 148, {
    size: 16,
    weight: 600,
    color: colors.muted,
  });

  fillRoundedRect(context, 792, 58, 168, 58, 16, colors.surfaceElevated);
  drawText(context, copy.page, 876, 79, {
    size: 12,
    weight: 700,
    color: colors.muted,
    align: "center",
  });
  drawText(context, `${ranking.page} / ${ranking.totalPages}`, 876, 105, {
    size: 24,
    weight: 800,
    align: "center",
  });

  const tableY = 180;
  fillRoundedRect(context, 38, tableY, 924, 42, 12, colors.surfaceElevated);
  drawText(context, "#", 68, tableY + 27, { size: 14, weight: 700, color: colors.muted });
  drawText(context, copy.player, 138, tableY + 27, {
    size: 14,
    weight: 700,
    color: colors.muted,
  });
  drawText(context, copy.position, 520, tableY + 27, {
    size: 14,
    weight: 700,
    color: colors.muted,
  });
  drawText(context, "MMR", 744, tableY + 27, {
    size: 14,
    weight: 700,
    color: colors.muted,
    align: "right",
  });
  drawText(context, "V–D", 846, tableY + 27, {
    size: 14,
    weight: 700,
    color: colors.muted,
    align: "right",
  });
  drawText(context, "%", 936, tableY + 27, {
    size: 14,
    weight: 700,
    color: colors.muted,
    align: "right",
  });

  if (ranking.items.length === 0) {
    const emptyY = tableY + 56;
    fillRoundedRect(context, 38, emptyY, 924, rowHeight - 8, 14, colors.surface);
    drawText(context, copy.emptyTitle, 500, emptyY + 30, {
      size: 18,
      weight: 700,
      align: "center",
    });
    drawText(context, copy.emptySubtitle, 500, emptyY + 54, {
      size: 15,
      color: colors.muted,
      align: "center",
    });
  } else {
    const rankingAvatars = await preloadImages(ranking.items.map((p) => p.discordAvatarUrl));
    ranking.items.forEach((player, index) => {
      const y = tableY + 52 + index * rowHeight;
      const accent = placementColor(player.rankingPosition);
      fillRoundedRect(
        context,
        38,
        y,
        924,
        rowHeight - 8,
        14,
        index % 2 === 0 ? colors.surface : "#0E1621",
      );
      fillRoundedRect(context, 38, y, 6, rowHeight - 8, 3, accent);
      if (player.rankingPosition <= 3) {
        context.lineWidth = 1.5;
        context.strokeStyle = `${accent}99`;
        roundedPath(context, 38, y, 924, rowHeight - 8, 14);
        context.stroke();
      }

      drawText(context, String(player.rankingPosition), 68, y + 43, {
        size: 22,
        weight: 800,
        color: accent,
        align: "center",
      });
      const rankAccent = rankColors[player.rank.id] ?? colors.muted;
      const displayName = visualDisplayName(player.displayName);
      drawAvatarImage(context, rankingAvatars[index], displayName, 108, y + 35, 22, rankAccent);
      drawText(context, displayName, 140, y + 31, {
        size: 21,
        weight: 700,
        maximumWidth: 330,
      });
      // Nome do ranque SEMPRE em inglês no painel do Discord (pedido do projeto); o site mostra
      // traduzido pelos campos `name*`.
      const rankName = player.rank.nameEn;
      drawText(context, rankName, 140, y + 54, {
        size: 13,
        weight: 600,
        color: rankAccent,
        maximumWidth: 330,
      });
      if (locale === "trilingual") {
        // Mesmo layout de duas linhas já usado antes para dois idiomas: a linha principal (maior,
        // cor de destaque) leva o inglês, seguindo a hierarquia; a linha secundária (menor, cor
        // apagada) combina português e espanhol — igual ao padrão já aplicado ao nome do ranque
        // logo acima.
        drawText(context, player.position.nameEn, 520, y + 31, {
          size: 15,
          weight: 700,
          maximumWidth: 170,
        });
        drawText(context, `${player.position.namePt} • ${player.position.nameEs}`, 520, y + 54, {
          size: 13,
          weight: 600,
          color: colors.muted,
          maximumWidth: 170,
        });
      } else {
        const positionName = localizedName(player.position, locale);
        drawText(context, positionName, 520, y + 42, {
          size: 15,
          weight: 600,
          maximumWidth: 170,
        });
      }
      drawText(context, String(player.mmr), 744, y + 43, {
        size: 22,
        weight: 800,
        align: "right",
      });
      drawText(context, `${player.wins}–${player.losses}`, 846, y + 43, {
        size: 18,
        weight: 600,
        color: colors.silver,
        align: "right",
      });
      drawText(context, `${player.winRate.toFixed(1)}%`, 936, y + 43, {
        size: 18,
        weight: 700,
        color: player.winRate >= 50 ? colors.teal : colors.muted,
        align: "right",
      });
    });
  }

  const footerY = height - 38;
  drawText(context, `${ranking.totalItems} ${copy.total}`, 42, footerY, {
    size: 14,
    weight: 700,
    color: colors.muted,
  });
  drawText(
    context,
    `${copy.time} • ${formatBrasiliaDate(
      ranking.generatedAt,
      locale === "es-ES" ? "es-ES" : locale === "pt-BR" ? "pt-BR" : "en-US",
    )}`,
    958,
    footerY,
    { size: 14, weight: 600, color: colors.muted, align: "right" },
  );

  return canvas.encode("png");
}

const CLUB_RANKING_TITLES_HEADER = "TITLES";
// Chrome do painel de Ranking de Clubes em INGLÊS (1.15.20), pelo mesmo motivo do Score Mundial:
// antes cada rótulo empilhava os três idiomas na horizontal e poluía a imagem.
const clubRankingCardCopy = Object.freeze({
  title: "CLUB RANKING",
  page: "PAGE",
  club: "CLUB",
  points: "POINTS",
  emptyTitle: "No clubs here yet.",
  emptySubtitle: "No clubs here yet.",
  total: "CLUBS",
  time: "BRASÍLIA TIME",
});

/**
 * Gera o Ranking de Clubes com dados reais, no mesmo estilo visual do Score Mundial
 * (`renderRankingCard`) — sempre trilíngue, já que o painel é público e fixo, visto por todo
 * mundo ao mesmo tempo (mesmo princípio de `renderRankingCard(ranking, "trilingual")`). Cada
 * clube ocupa uma linha: nome em destaque com fundador e diretores numa segunda linha menor
 * (mesmo padrão de duas linhas já usado para o ranque do jogador), e a pontuação alinhada à
 * direita, como a coluna de MMR do Score Mundial.
 * @param {{
 *   items: Array<{ rank: number, name: string, founderName: string, directorNames: string[], points: number }>,
 *   page: number,
 *   totalPages: number,
 *   sectionLabel: string,
 *   generatedAt: string,
 * }} pageData
 * @returns {Promise<Buffer>}
 */
export async function renderClubRankingCard(pageData) {
  const copy = clubRankingCardCopy;
  const rowHeight = 78;
  const visibleRows = Math.max(1, pageData.items.length);
  const height = 250 + visibleRows * rowHeight + 72;
  const canvas = createCanvas(WIDTH, height);
  const context = canvas.getContext("2d");
  drawBackground(context, 0, 0, WIDTH, height);

  const topLine = context.createLinearGradient(38, 0, 962, 0);
  topLine.addColorStop(0, colors.teal);
  topLine.addColorStop(0.55, colors.blue);
  topLine.addColorStop(1, colors.gold);
  fillRoundedRect(context, 38, 24, 924, 5, 3, topLine);

  drawBrand(context, 42, 54);
  drawText(context, "SOPO", 118, 78, { size: 20, weight: 800, color: colors.teal });
  drawText(context, "CLUB RANKING", 118, 112, { size: 34, weight: 800 });
  drawText(context, pageData.sectionLabel, 42, 148, {
    size: 16,
    weight: 600,
    color: colors.muted,
    maximumWidth: 730,
  });

  fillRoundedRect(context, 792, 58, 168, 58, 16, colors.surfaceElevated);
  drawText(context, copy.page, 876, 79, {
    size: 12,
    weight: 700,
    color: colors.muted,
    align: "center",
  });
  drawText(context, `${pageData.page} / ${pageData.totalPages}`, 876, 105, {
    size: 24,
    weight: 800,
    align: "center",
  });

  const tableY = 180;
  fillRoundedRect(context, 38, tableY, 924, 42, 12, colors.surfaceElevated);
  drawText(context, "#", 68, tableY + 27, { size: 14, weight: 700, color: colors.muted });
  drawText(context, copy.club, 138, tableY + 27, { size: 14, weight: 700, color: colors.muted });
  drawText(context, CLUB_RANKING_TITLES_HEADER, 838, tableY + 27, {
    size: 14,
    weight: 700,
    color: colors.muted,
    align: "right",
  });
  drawText(context, copy.points, 936, tableY + 27, {
    size: 14,
    weight: 700,
    color: colors.muted,
    align: "right",
  });

  if (pageData.items.length === 0) {
    const emptyY = tableY + 56;
    fillRoundedRect(context, 38, emptyY, 924, rowHeight - 8, 14, colors.surface);
    drawText(context, copy.emptyTitle, 500, emptyY + 30, {
      size: 18,
      weight: 700,
      align: "center",
    });
    drawText(context, copy.emptySubtitle, 500, emptyY + 54, {
      size: 14,
      color: colors.muted,
      align: "center",
      maximumWidth: 860,
    });
  } else {
    const clubCrests = await preloadImages(pageData.items.map((c) => c.crestUrl));
    pageData.items.forEach((club, index) => {
      const y = tableY + 52 + index * rowHeight;
      const accent = placementColor(club.rank);
      fillRoundedRect(
        context,
        38,
        y,
        924,
        rowHeight - 8,
        14,
        index % 2 === 0 ? colors.surface : "#0E1621",
      );
      fillRoundedRect(context, 38, y, 6, rowHeight - 8, 3, accent);
      if (club.rank <= 3) {
        context.lineWidth = 1.5;
        context.strokeStyle = `${accent}99`;
        roundedPath(context, 38, y, 924, rowHeight - 8, 14);
        context.stroke();
      }

      drawText(context, String(club.rank), 68, y + 43, {
        size: 22,
        weight: 800,
        color: accent,
        align: "center",
      });
      const clubName = visualDisplayName(club.name, "Club");
      drawAvatarImage(context, clubCrests[index], clubName, 108, y + 35, 22, accent);
      drawText(context, clubName, 140, y + 31, {
        size: 21,
        weight: 700,
        maximumWidth: 600,
      });
      const directorsText =
        club.directorNames.length > 0 ? ` • ${club.directorNames.join(", ")}` : "";
      drawText(context, `${club.founderName}${directorsText}`, 140, y + 54, {
        size: 13,
        weight: 600,
        color: colors.muted,
        maximumWidth: 600,
      });
      // Troféus de campeonato acumulados (nunca resetados; não mudam a colocação na liga).
      drawText(context, String(club.titles ?? 0), 838, y + 43, {
        size: 22,
        weight: 800,
        color: colors.gold,
        align: "right",
      });
      drawText(context, String(club.points), 936, y + 43, {
        size: 24,
        weight: 800,
        align: "right",
      });
    });
  }

  const footerY = height - 38;
  drawText(context, `${pageData.items.length} ${copy.total}`, 42, footerY, {
    size: 14,
    weight: 700,
    color: colors.muted,
  });
  drawText(
    context,
    `${copy.time} • ${formatBrasiliaDate(pageData.generatedAt, "pt-BR")}`,
    958,
    footerY,
    { size: 14, weight: 600, color: colors.muted, align: "right" },
  );

  return canvas.encode("png");
}

const profileCardCopy = Object.freeze({
  "en-US": {
    title: "PLAYER PROFILE",
    subtitle: "OFFICIAL COMPETITIVE DATA",
    fallbackName: "Player",
    labels: ["RANK", "WORLD POSITION", "WIN RATE", "MATCHES"],
    ranked: "Ranked",
    unranked: "Unranked",
    progressTitle: "RANK PROGRESS",
    remainingToNext: (/** @type {number} */ remaining) => `${remaining} MMR to next rank`,
    maxRankReached: "Maximum rank reached",
    time: "BRASÍLIA TIME",
  },
  "pt-BR": {
    title: "PERFIL DO JOGADOR",
    subtitle: "DADOS COMPETITIVOS OFICIAIS",
    fallbackName: "Jogador",
    labels: ["RANQUE", "POSIÇÃO MUNDIAL", "APROVEITAMENTO", "PARTIDAS"],
    ranked: "Classificado",
    unranked: "Inativo",
    progressTitle: "PROGRESSO DE RANQUE",
    remainingToNext: (/** @type {number} */ remaining) => `${remaining} MMR para o próximo ranque`,
    maxRankReached: "Ranque máximo alcançado",
    time: "HORÁRIO DE BRASÍLIA",
  },
  "es-ES": {
    title: "PERFIL DEL JUGADOR",
    subtitle: "DATOS COMPETITIVOS OFICIALES",
    fallbackName: "Jugador",
    labels: ["RANGO", "POSICIÓN MUNDIAL", "RENDIMIENTO", "PARTIDOS"],
    ranked: "Clasificado",
    unranked: "Inactivo",
    progressTitle: "PROGRESO DE RANGO",
    remainingToNext: (/** @type {number} */ remaining) => `${remaining} MMR para el próximo rango`,
    maxRankReached: "Rango máximo alcanzado",
    time: "HORA DE BRASILIA",
  },
});

/**
 * @param {PlayerView} profile
 * @param {"en-US" | "pt-BR" | "es-ES"} locale
 * @returns {Promise<Buffer>}
 */
export async function renderProfileCard(profile, locale) {
  const copy = profileCardCopy[locale];
  // Painel Steam (2.0.0) só aparece quando o jogador vinculou a conta; aí o cartão fica mais alto.
  const steam = /** @type {any} */ (profile).steam;
  const steamLinked = Boolean(steam?.linked);
  const height = steamLinked ? 782 : 620;
  const canvas = createCanvas(WIDTH, height);
  const context = canvas.getContext("2d");
  drawBackground(context, 0, 0, WIDTH, height);
  const accent = rankColors[profile.rank.id] ?? colors.teal;

  fillRoundedRect(context, 38, 24, 924, 5, 3, accent);
  drawBrand(context, 42, 54);
  drawText(context, "SOPO", 118, 78, { size: 20, weight: 800, color: colors.teal });
  drawText(context, copy.title, 118, 112, {
    size: 30,
    weight: 800,
  });
  drawText(context, copy.subtitle, 42, 148, { size: 15, weight: 600, color: colors.muted });

  const playerName = visualDisplayName(profile.displayName ?? "", copy.fallbackName);
  const [profileAvatar] = await preloadImages([profile.discordAvatarUrl]);
  drawAvatarImage(context, profileAvatar, playerName, 92, 218, 42, accent);
  drawText(context, playerName, 156, 214, {
    size: 36,
    weight: 800,
    maximumWidth: 500,
  });
  const position = localizedName(profile.position, locale);
  drawText(context, position.toLocaleUpperCase(locale), 156, 246, {
    size: 16,
    weight: 700,
    color: accent,
    maximumWidth: 450,
  });

  fillRoundedRect(context, 710, 176, 250, 86, 18, colors.surfaceElevated);
  drawText(context, "MMR", 736, 205, { size: 14, weight: 700, color: colors.muted });
  drawText(context, String(profile.mmr), 934, 242, {
    size: 44,
    weight: 800,
    align: "right",
  });

  const rankName = profile.rank.nameEn; // ranque sempre em inglês no Discord (site mostra traduzido)
  const worldPosition = profile.rankingPosition ? `#${profile.rankingPosition}` : "—";
  const values = [
    rankName,
    worldPosition,
    `${profile.winRate.toFixed(1)}%`,
    String(profile.wins + profile.losses),
  ];
  const details = [
    `${profile.mmr} MMR`,
    profile.rankingVisible ? copy.ranked : copy.unranked,
    `${profile.wins}V • ${profile.losses}D`,
    `${profile.wins}V • ${profile.losses}D`,
  ];

  const cardWidth = 217;
  for (let index = 0; index < 4; index += 1) {
    const x = 38 + index * 231;
    fillRoundedRect(context, x, 294, cardWidth, 116, 16, colors.surface);
    fillRoundedRect(context, x, 294, 4, 116, 2, index === 0 ? accent : colors.blue);
    drawText(context, copy.labels[index] ?? "", x + 18, 322, {
      size: 12,
      weight: 700,
      color: colors.muted,
    });
    drawText(context, values[index] ?? "—", x + 18, 365, {
      size: index === 0 ? 24 : 31,
      weight: 800,
      maximumWidth: cardWidth - 32,
    });
    drawText(context, details[index] ?? "", x + 18, 392, {
      size: 13,
      weight: 600,
      color: index === 2 && profile.winRate >= 50 ? colors.teal : colors.muted,
      maximumWidth: cardWidth - 32,
    });
  }

  const currentIndex = Math.max(
    0,
    rankSteps.findIndex((step) => step.id === profile.rank.id),
  );
  const currentStep = rankSteps[currentIndex] ?? rankSteps[0];
  const nextStep = rankSteps[currentIndex + 1];
  const progress = nextStep
    ? Math.min(
        1,
        Math.max(
          0,
          (profile.mmr - currentStep.minimumMmr) / (nextStep.minimumMmr - currentStep.minimumMmr),
        ),
      )
    : 1;
  fillRoundedRect(context, 38, 438, 924, 126, 18, colors.surface);
  drawText(context, copy.progressTitle, 62, 472, {
    size: 14,
    weight: 700,
    color: colors.muted,
  });
  drawText(context, rankName, 62, 506, { size: 21, weight: 800, color: accent });
  const progressLabel = nextStep
    ? copy.remainingToNext(Math.max(0, nextStep.minimumMmr - profile.mmr))
    : copy.maxRankReached;
  drawText(context, progressLabel, 938, 506, {
    size: 14,
    weight: 600,
    color: colors.muted,
    align: "right",
  });
  fillRoundedRect(context, 62, 526, 876, 14, 7, colors.border);
  if (progress > 0) {
    const progressGradient = context.createLinearGradient(62, 0, 938, 0);
    progressGradient.addColorStop(0, colors.teal);
    progressGradient.addColorStop(1, accent);
    fillRoundedRect(context, 62, 526, Math.max(14, 876 * progress), 14, 7, progressGradient);
  }

  // Painel Steam (2.0.0): selo verificado, "jogando agora", conquistas e totais de carreira. Texto
  // em inglês (chrome de painel do Discord, mesma regra dos ranques). Sem emojis para não arriscar
  // caixas vazias em fontes sem suporte.
  if (steamLinked) {
    const panelY = 582;
    fillRoundedRect(context, 38, panelY, 924, 158, 18, colors.surface);
    fillRoundedRect(context, 38, panelY, 4, 158, 2, colors.blue);
    drawText(context, "STEAM", 62, panelY + 34, { size: 14, weight: 700, color: colors.muted });
    drawText(context, steam.personaName || "Steam", 62, panelY + 68, {
      size: 24,
      weight: 800,
      maximumWidth: 560,
    });
    const badge = steam.playingThisGame ? "PLAYING NOW" : "STEAM VERIFIED";
    drawText(context, badge, 938, panelY + 44, {
      size: 16,
      weight: 800,
      color: steam.playingThisGame ? colors.teal : accent,
      align: "right",
    });
    if (steam.playingThisGame && steam.playingName) {
      drawText(context, String(steam.playingName), 938, panelY + 70, {
        size: 13,
        weight: 600,
        color: colors.muted,
        align: "right",
        maximumWidth: 320,
      });
    }
    /** @type {string[]} */
    const bits = [];
    if (steam.achievements && Number(steam.achievements.total) > 0) {
      bits.push(`ACHIEVEMENTS ${steam.achievements.unlocked}/${steam.achievements.total}`);
    }
    if (typeof steam.playtimeMinutes === "number" && steam.playtimeMinutes > 0) {
      bits.push(`PLAYTIME ${Math.round(steam.playtimeMinutes / 60)}h`);
    }
    for (const stat of Array.isArray(steam.stats) ? steam.stats.slice(0, 3) : []) {
      if (stat && typeof stat.name === "string") {
        bits.push(`${String(stat.name).replace(/_/g, " ").toLocaleUpperCase(locale)} ${stat.value}`);
      }
    }
    drawText(
      context,
      bits.length > 0 ? bits.join("    •    ") : "No public game stats yet.",
      62,
      panelY + 120,
      { size: 15, weight: 600, color: colors.muted, maximumWidth: 890 },
    );
  }

  drawText(
    context,
    `${copy.time} • ${formatBrasiliaDate(new Date(), locale)}`,
    958,
    height - 20,
    { size: 13, weight: 600, color: colors.muted, align: "right" },
  );

  return canvas.encode("png");
}
