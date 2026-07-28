import { describe, expect, it } from "vitest";
import { healthResponseSchema, playerRankingResponseSchema } from "./index.js";

describe("healthResponseSchema", () => {
  it("aceita a resposta oficial de saúde", () => {
    const result = healthResponseSchema.safeParse({
      status: "ok",
      name: "SOPO",
      version: "0.0.0",
      timestamp: new Date().toISOString(),
      services: { api: "ready", database: "ready", discord: "disabled", jobs: "disabled" },
    });

    expect(result.success).toBe(true);
  });

  it("valida uma página com no máximo 10 jogadores", () => {
    const result = playerRankingResponseSchema.safeParse({
      page: 1,
      pageSize: 10,
      totalItems: 0,
      totalPages: 1,
      generatedAt: new Date().toISOString(),
      items: [],
    });
    expect(result.success).toBe(true);
  });
});
