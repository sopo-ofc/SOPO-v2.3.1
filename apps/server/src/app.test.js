import { loadConfig } from "@sopo/config";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

const config = loadConfig({
  NODE_ENV: "test",
  SOPO_HOST: "127.0.0.1",
  SOPO_LOG_LEVEL: "fatal",
  SOPO_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://sopo:sopo@localhost:5432/sopo",
  DATABASE_ENABLED: "false",
});

describe("API do SOPO", () => {
  it("responde a verificação de saúde", async () => {
    const app = await createApp({
      config,
      runtimeState: { database: "disabled", discord: "disabled", jobs: "disabled" },
    });

    const response = await app.inject({ method: "GET", url: "/api/health" });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      name: "SOPO",
      services: {
        api: "ready",
        database: "disabled",
        discord: "disabled",
        jobs: "disabled",
      },
    });
  });

  it("publica o Score Mundial paginado", async () => {
    const playerService = {
      listRanking: async () => ({
        page: 1,
        pageSize: 10,
        totalItems: 0,
        totalPages: 1,
        generatedAt: new Date().toISOString(),
        items: [],
      }),
    };
    const app = await createApp({
      config,
      runtimeState: { database: "ready", discord: "disabled", jobs: "disabled" },
      playerService: /** @type {ReturnType<typeof import("@sopo/core").createPlayerService>} */ (
        /** @type {unknown} */ (playerService)
      ),
    });

    const response = await app.inject({ method: "GET", url: "/api/players/ranking?page=1" });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ page: 1, pageSize: 10, totalItems: 0 });
  });

  it("informa claramente quando o banco está desligado", async () => {
    const app = await createApp({
      config,
      runtimeState: { database: "disabled", discord: "disabled", jobs: "disabled" },
    });

    const response = await app.inject({ method: "GET", url: "/api/players/ranking" });
    await app.close();

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: "DATABASE_UNAVAILABLE" });
  });
});
