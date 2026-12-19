import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Mesma regra que a Vercel usa para achar o entrypoint Fastify
// (@vercel/backends: createFrameworkRegex). Sem isso o deploy falha com
// "No entrypoint found which imports fastify".
const regexVercel = /(?:from|require|import)\s*(?:\(\s*)?["']fastify["']\s*(?:\))?/;

describe("entrypoint da Vercel", () => {
  it("src/server.ts importa fastify no próprio arquivo", () => {
    const fonte = readFileSync(new URL("../../src/server.ts", import.meta.url), "utf-8");
    expect(fonte).toMatch(regexVercel);
  });
});
