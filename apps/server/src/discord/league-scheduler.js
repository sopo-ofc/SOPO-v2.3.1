/**
 * Agendador da manutenção de ligas (1.13.0). A cada hora, pede ao serviço para rodar a
 * reorganização semanal e o reset de pontos bimestral. As duas operações são idempotentes por
 * tempo no repositório (só executam se já estiver na hora), então chamar de hora em hora é seguro:
 * na maioria das vezes elas simplesmente não fazem nada. Não persiste estado próprio — o instante
 * da última execução mora na guarda em `SystemSetting` de cada operação.
 *
 * @param {{
 *   guildId: string,
 *   leagueService: ReturnType<typeof import("@sopo/core").createLeagueService>,
 *   logger: import("fastify").FastifyBaseLogger,
 *   intervalMs?: number,
 * }} dependencies
 */
export function createLeagueScheduler({ guildId, leagueService, logger, intervalMs = 60 * 60 * 1_000 }) {
  async function tick() {
    try {
      const reorg = await leagueService.runWeeklyReorganization({ guildId });
      if (reorg?.ran) {
        logger.info(
          { reorgDate: reorg.reorgDate, clubCount: reorg.entries?.length ?? 0 },
          "Reorganização semanal das ligas aplicada.",
        );
      }
    } catch (error) {
      logger.error({ error }, "Falha na reorganização semanal das ligas.");
    }
    try {
      const reset = await leagueService.runPointsReset({ guildId });
      if (reset?.ran) {
        logger.info({ resetCount: reset.resetCount }, "Reset bimestral de pontos de clube aplicado.");
      }
    } catch (error) {
      logger.error({ error }, "Falha no reset bimestral de pontos de clube.");
    }
  }

  return Object.freeze({
    async start() {
      // Roda uma vez ao ligar (inofensivo: se não estiver na hora, as guardas fazem no-op).
      await tick();
      const interval = setInterval(() => void tick(), intervalMs);
      interval.unref();
      return () => clearInterval(interval);
    },
  });
}
