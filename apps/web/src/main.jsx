import "@mantine/core/styles.css";
import { createTheme, MantineProvider } from "@mantine/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import { LanguageProvider } from "./i18n.jsx";
import "./styles.css";

// Identidade STRIKERS CLUB (redesign): branco quente + preto grafite + amarelo #FFBF00. `gold` é a cor
// primária (botões, abas, foco); a escala `dark` segue a paleta do redesign (grafite/quase-preto).
// `autoContrast` põe texto escuro sobre o amarelo automaticamente.
const theme = createTheme({
  primaryColor: "gold",
  primaryShade: { light: 5, dark: 5 },
  autoContrast: true,
  luminanceThreshold: 0.45,
  defaultRadius: "md",
  fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
  // Títulos com a fonte condensada do redesign (Barlow Condensed); corpo em Inter.
  headings: {
    fontFamily: '"Barlow Condensed", Inter, system-ui, sans-serif',
    fontWeight: "800",
    sizes: { h1: { fontWeight: "800" }, h2: { fontWeight: "800" }, h3: { fontWeight: "700" } },
  },
  colors: {
    // Amarelo do redesign: índice 5 = #FFBF00 (primário), 6 = #E5AA00 (hover).
    gold: [
      "#FFF8E1",
      "#FFEFB8",
      "#FFE38A",
      "#FFD65C",
      "#FFCB33",
      "#FFBF00",
      "#E5AA00",
      "#B88800",
      "#8A6600",
      "#5C4400",
    ],
    // Grafite do redesign: cards em #11151C (6), superfícies em #1B2028 (5), fundo #090B0F (8).
    dark: [
      "#E7E8EA",
      "#C9CCD1",
      "#9AA0A9",
      "#747B85",
      "#3A3F47",
      "#1B2028",
      "#11151C",
      "#0D1014",
      "#090B0F",
      "#060709",
    ],
  },
  // Cards com raio grande (16px) e superfície limpa; a borda e a sombra vêm do styles.css (.sporty-card).
  components: {
    Card: {
      defaultProps: { withBorder: true, radius: "lg" },
      classNames: { root: "sporty-card" },
    },
    Paper: { defaultProps: { radius: "lg" } },
    Badge: { defaultProps: { radius: "sm" } },
  },
});

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Elemento principal do painel não encontrado.");
}

createRoot(rootElement).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="light">
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </MantineProvider>
  </StrictMode>,
);
