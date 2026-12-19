import { describe, expect, it } from "vitest";
import { parseCorsOrigins } from "../../src/lib/env.js";

describe("parseCorsOrigins", () => {
  it("separa por vírgula, tira espaços e barra final", () => {
    expect(parseCorsOrigins(" https://a.com/, http://localhost:5173 ,,")).toEqual([
      "https://a.com",
      "http://localhost:5173",
    ]);
  });
  it("vazio vira lista vazia", () => {
    expect(parseCorsOrigins("")).toEqual([]);
  });
  it("* vira regex que libera só os previews do projeto e do time", () => {
    const [regra] = parseCorsOrigins("https://front-v2-*-meu-time.vercel.app");
    expect(regra).toBeInstanceOf(RegExp);
    const r = regra as RegExp;
    expect(r.test("https://front-v2-abc123xyz-meu-time.vercel.app")).toBe(true);
    expect(r.test("https://front-v2-git-feat-x-meu-time.vercel.app")).toBe(true);
    // Não escapa do domínio nem atravessa pontos.
    expect(r.test("https://front-v2-a.b-meu-time.vercel.app")).toBe(false);
    expect(r.test("https://front-v2-x-meu-time.vercel.app.malicioso.com")).toBe(false);
    expect(r.test("https://malicioso.com/front-v2-x-meu-time.vercel.app")).toBe(false);
    expect(r.test("https://front-v2--meu-time.vercel.app")).toBe(false);
    expect(r.test("http://front-v2-x-meu-time.vercel.app")).toBe(false);
  });
});
