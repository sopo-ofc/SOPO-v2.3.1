import { describe, expect, it } from "vitest";
import { discordErrorDetails } from "./error-details.js";

describe("resumo seguro de erros do Discord", () => {
  it("preserva o diagnóstico sem incluir o corpo e os bytes da imagem", () => {
    const error = Object.assign(new Error("Missing Permissions"), {
      code: 50_013,
      status: 403,
      method: "POST",
      requestBody: { files: [{ data: Buffer.alloc(100_000) }] },
    });

    expect(discordErrorDetails(error)).toEqual({
      name: "Error",
      message: "Missing Permissions",
      code: 50_013,
      status: 403,
      method: "POST",
    });
  });
});
