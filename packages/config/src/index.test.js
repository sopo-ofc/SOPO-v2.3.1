import { describe, expect, it } from "vitest";
import { loadConfig } from "./index.js";

const requiredEnvironment = {
  DATABASE_URL: "postgresql://sopo:sopo@localhost:5432/sopo",
};

describe("loadConfig", () => {
  it("não interpreta o texto false como verdadeiro", () => {
    const config = loadConfig({ ...requiredEnvironment, DISCORD_ENABLED: "false" });
    expect(config.discord.enabled).toBe(false);
  });

  it("exige as credenciais quando o Discord é ativado", () => {
    expect(() => loadConfig({ ...requiredEnvironment, DISCORD_ENABLED: "true" })).toThrow();
  });

  it("converte a porta para número", () => {
    const config = loadConfig({ ...requiredEnvironment, SOPO_PORT: "3100" });
    expect(config.port).toBe(3100);
  });

  it("mantém o banco ligado por padrão e permite desligá-lo nas verificações", () => {
    expect(loadConfig(requiredEnvironment).databaseEnabled).toBe(true);
    expect(loadConfig({ ...requiredEnvironment, DATABASE_ENABLED: "false" }).databaseEnabled).toBe(
      false,
    );
  });

  it("exige canal e cargos quando o ranque do Discord é ativado", () => {
    expect(() =>
      loadConfig({
        ...requiredEnvironment,
        DISCORD_ENABLED: "true",
        DISCORD_TOKEN: "token",
        DISCORD_CLIENT_ID: "client",
        DISCORD_GUILD_ID: "guild",
        DISCORD_PLAYER_RANKING_ENABLED: "true",
      }),
    ).toThrow();
  });

  const clubCategories = {
    DISCORD_CLUB_CATEGORY_1_ID: "cat1",
    DISCORD_CLUB_CATEGORY_2_ID: "cat2",
    DISCORD_CLUB_CATEGORY_3_ID: "cat3",
    DISCORD_CLUB_CATEGORY_4_ID: "cat4",
    DISCORD_CLUB_CATEGORY_5_ID: "cat5",
    DISCORD_CLUB_CATEGORY_6_ID: "cat6",
    DISCORD_CLUB_CATEGORY_7_ID: "cat7",
    DISCORD_CLUB_CATEGORY_8_ID: "cat8",
  };

  it("exige categorias e cargos quando clubes são ativados", () => {
    expect(() =>
      loadConfig({
        ...requiredEnvironment,
        DISCORD_ENABLED: "true",
        DISCORD_TOKEN: "token",
        DISCORD_CLIENT_ID: "client",
        DISCORD_GUILD_ID: "guild",
        DISCORD_CLUBS_ENABLED: "true",
      }),
    ).toThrow();

    const config = loadConfig({
      ...requiredEnvironment,
      DISCORD_ENABLED: "true",
      DISCORD_TOKEN: "token",
      DISCORD_CLIENT_ID: "client",
      DISCORD_GUILD_ID: "guild",
      DISCORD_CLUBS_ENABLED: "true",
      ...clubCategories,
      DISCORD_CLUB_ADMIN_CHANNEL_ID: "admin-channel",
      DISCORD_ROLE_ADMIN_ID: "admin-role",
      DISCORD_ROLE_FOUNDER_ID: "founder-role",
      DISCORD_ROLE_BOARD_ID: "board-role",
      DISCORD_ROLE_PORTUGUESE_ID: "pt-role",
      DISCORD_ROLE_SPANISH_ID: "es-role",
      DISCORD_ROLE_ENGLISH_ID: "en-role",
    });
    expect(config.discord.clubs.enabled).toBe(true);
    expect(config.discord.clubs.englishRoleId).toBe("en-role");
  });

  it("aceita clubes ativados sem o fórum de criação nem o canal admin (opcionais na 1.15.19+)", () => {
    const config = loadConfig({
      ...requiredEnvironment,
      DISCORD_ENABLED: "true",
      DISCORD_TOKEN: "token",
      DISCORD_CLIENT_ID: "client",
      DISCORD_GUILD_ID: "guild",
      DISCORD_CLUBS_ENABLED: "true",
      ...clubCategories,
      DISCORD_ROLE_ADMIN_ID: "admin-role",
      DISCORD_ROLE_FOUNDER_ID: "founder-role",
      DISCORD_ROLE_BOARD_ID: "board-role",
      DISCORD_ROLE_PORTUGUESE_ID: "pt-role",
      DISCORD_ROLE_SPANISH_ID: "es-role",
      DISCORD_ROLE_ENGLISH_ID: "en-role",
    });
    expect(config.discord.clubs.enabled).toBe(true);
    expect(config.discord.clubs.adminChannelId).toBeUndefined();
  });
});
