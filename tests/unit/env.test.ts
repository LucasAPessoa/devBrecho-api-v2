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
});
