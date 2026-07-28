import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";

export const ROOT_ENV_PATH = fileURLToPath(new URL("../../../.env", import.meta.url));

/**
 * Carrega sempre o .env da raiz, independentemente da pasta usada para iniciar o servidor.
 * @param {string} [path]
 * @param {Record<string, string | undefined>} [target]
 */
export function loadRootEnvironment(path = ROOT_ENV_PATH, target = process.env) {
  return loadDotenv({ path, processEnv: target, quiet: true });
}
