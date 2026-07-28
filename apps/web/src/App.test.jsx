// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App.jsx";
import { LanguageProvider } from "./i18n.jsx";

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  // O site detecta o idioma automaticamente; aqui fixamos português para as asserções abaixo.
  window.localStorage.setItem("sopo.lang", "pt");
});

/** Renderiza o app com os provedores necessários (Mantine + idioma). */
function renderApp() {
  return render(
    <MantineProvider>
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </MantineProvider>,
  );
}

/** @param {Array<Record<string, unknown>>} [items] */
function mockApi(items = []) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    const body = url.includes("/api/health")
      ? { status: "ok" }
      : {
          page: 1,
          pageSize: 10,
          totalItems: items.length,
          totalPages: 1,
          generatedAt: "2026-07-22T00:00:00.000Z",
          items,
        };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
}

describe("Score Mundial", () => {
  it("mostra a identidade e confirma a API", async () => {
    mockApi();
    renderApp();

    expect(screen.getByText("Sistema De Organização De Partidas Online")).toBeInTheDocument();
    expect(await screen.findByText("Servidor conectado")).toBeInTheDocument();
    expect(await screen.findByText("O placar ainda está vazio.")).toBeInTheDocument();
  });

  it("exibe os dados oficiais de um jogador", async () => {
    mockApi([
      {
        id: "player-1",
        rankingPosition: 1,
        discordUserId: "123",
        displayName: "Nina",
        position: { id: "GOALKEEPER", namePt: "Goleiro", nameEs: "Portero" },
        mmr: 500,
        rank: { id: "AMATEUR", namePt: "Amador", nameEs: "Aficionado" },
        wins: 2,
        losses: 1,
        winRate: 66.67,
      },
    ]);
    renderApp();

    expect(await screen.findByText("Nina")).toBeInTheDocument();
    expect(screen.getByText("Goleiro")).toBeInTheDocument();
    expect(screen.getByText("Amador")).toBeInTheDocument();
    expect(screen.getByText("66.67%")).toBeInTheDocument();
  });
});
