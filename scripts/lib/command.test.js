import { describe, expect, it } from "vitest";
import { resolveCommand } from "./command.mjs";

describe("resolveCommand", () => {
  it("inicia arquivos cmd pelo interpretador do Windows", () => {
    expect(
      resolveCommand("pnpm.cmd", ["install"], "win32", "C:\\Windows\\System32\\cmd.exe"),
    ).toEqual({
      command: "C:\\Windows\\System32\\cmd.exe",
      args: ["/d", "/s", "/c", "pnpm.cmd", "install"],
    });
  });

  it("preserva comandos executáveis em outros sistemas", () => {
    expect(resolveCommand("pnpm", ["install"], "linux")).toEqual({
      command: "pnpm",
      args: ["install"],
    });
  });
});
