import { spawnSync } from "node:child_process";

export const pnpmCommand = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

/**
 * Arquivos .cmd e .bat precisam ser iniciados pelo cmd.exe no Windows.
 * @param {string} command
 * @param {string[]} args
 * @param {NodeJS.Platform} [platform]
 * @param {string | undefined} [commandShell]
 */
export function resolveCommand(
  command,
  args,
  platform = process.platform,
  commandShell = process.env.ComSpec,
) {
  const requiresWindowsShell = platform === "win32" && /\.(?:cmd|bat)$/i.test(command);

  if (requiresWindowsShell) {
    return {
      command: commandShell || "cmd.exe",
      args: ["/d", "/s", "/c", command, ...args],
    };
  }

  return { command, args };
}

/**
 * Executa um comando mostrando a saída no terminal.
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function run(command, args, options = {}) {
  const resolved = resolveCommand(command, args);
  const result = spawnSync(resolved.command, resolved.args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    stdio: "inherit",
  });

  if (result.error) {
    throw new Error(`Não foi possível executar "${command}": ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(`O comando "${command} ${args.join(" ")}" terminou com erro.`);
  }
}

/**
 * Verifica silenciosamente se um comando existe.
 * @param {string} command
 * @param {string[]} [args]
 */
export function commandExists(command, args = ["--version"]) {
  const result = spawnSync(command, args, { stdio: "ignore" });
  return result.status === 0;
}

/** Verifica a versão mínima do Node.js definida pela arquitetura. */
export function assertSupportedNode() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  const supported = major > 24 || (major === 24 && minor >= 17);

  if (!supported) {
    throw new Error(
      `Node.js 24.17 ou superior é necessário. Versão encontrada: ${process.versions.node}.`,
    );
  }
}

export function assertDocker() {
  if (!commandExists("docker") || !commandExists("docker", ["compose", "version"])) {
    throw new Error(
      "Docker com o plugin Compose não foi encontrado. Instale o Docker Desktop e tente novamente.",
    );
  }
}
