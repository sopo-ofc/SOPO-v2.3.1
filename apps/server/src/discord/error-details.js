/**
 * Mantém somente informações pequenas e úteis de erros da API do Discord. Alguns erros carregam o
 * corpo completo da requisição, inclusive os bytes de imagens, e não devem ser enviados ao log.
 * @param {unknown} error
 */
export function discordErrorDetails(error) {
  if (!error || typeof error !== "object") {
    return { name: "UnknownError", message: String(error) };
  }

  const source = /** @type {Record<string, unknown>} */ (error);
  const rawError =
    source.rawError && typeof source.rawError === "object"
      ? /** @type {Record<string, unknown>} */ (source.rawError)
      : null;
  const details = {
    name: error instanceof Error ? error.name : "DiscordError",
    message:
      error instanceof Error
        ? error.message
        : typeof rawError?.message === "string"
          ? rawError.message
          : "Erro desconhecido do Discord.",
    code:
      typeof source.code === "string" || typeof source.code === "number"
        ? source.code
        : typeof rawError?.code === "string" || typeof rawError?.code === "number"
          ? rawError.code
          : undefined,
    status: typeof source.status === "number" ? source.status : undefined,
    method: typeof source.method === "string" ? source.method : undefined,
    url: typeof source.url === "string" ? source.url : undefined,
  };

  return Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined));
}
