/**
 * Repositório mínimo de configurações persistidas em `SystemSetting` (chave/valor). Usado hoje
 * pelo provisionamento automático do Discord para lembrar, entre reinícios, se já foi executado.
 * @param {import("./generated/prisma/client.ts").PrismaClient} client
 */
export function createSettingsRepository(client) {
  return {
    /** @param {string} key */
    async get(key) {
      const row = await client.systemSetting.findUnique({ where: { key } });
      return row ? row.value : null;
    },
    /**
     * @param {string} key
     * @param {unknown} value
     */
    async set(key, value) {
      await client.systemSetting.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      });
    },
  };
}
