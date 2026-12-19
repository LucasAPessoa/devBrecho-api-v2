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

describe("tsconfig na Vercel", () => {
  // A Vercel transpila com um tsconfig temporário em /tmp que faz "extends" do nosso.
  // Sem typeRoots explícito, "types": ["node"] é procurado a partir de /tmp e o build
  // falha com TS2688 "Cannot find type definition file for 'node'".
  it("declara typeRoots relativo ao próprio tsconfig", () => {
    const tsconfig = JSON.parse(readFileSync(new URL("../../tsconfig.json", import.meta.url), "utf-8")) as {
      compilerOptions: { typeRoots?: string[] };
    };
    expect(tsconfig.compilerOptions.typeRoots).toContain("./node_modules/@types");
  });
});
