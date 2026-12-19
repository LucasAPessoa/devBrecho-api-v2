import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Contexto, encerrar, iniciar } from "../helpers.js";

let ctx: Contexto;
beforeAll(async () => {
  ctx = await iniciar();
});
afterAll(() => encerrar(ctx));

describe("infra", () => {
  it("GET /api/health é público e checa o banco", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("CORS aceita as origens da lista e recusa as outras", async () => {
    const ok = await ctx.app.inject({
      method: "OPTIONS",
      url: "/api/bolsas",
      headers: { origin: "https://front.exemplo.com", "access-control-request-method": "GET" },
    });
    expect(ok.headers["access-control-allow-origin"]).toBe("https://front.exemplo.com");
    const local = await ctx.app.inject({
      method: "OPTIONS",
      url: "/api/bolsas",
      headers: { origin: "http://localhost:5173", "access-control-request-method": "GET" },
    });
    expect(local.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    const fora = await ctx.app.inject({
      method: "OPTIONS",
      url: "/api/bolsas",
      headers: { origin: "https://malicioso.com", "access-control-request-method": "GET" },
    });
    expect(fora.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("CORS libera preview da Vercel pelo curinga e recusa imitação", async () => {
    const preflight = (origin: string) =>
      ctx.app.inject({
        method: "OPTIONS",
        url: "/api/bolsas",
        headers: { origin, "access-control-request-method": "GET" },
      });
    const preview = await preflight("https://front-k3j2h1g-time.vercel.app");
    expect(preview.headers["access-control-allow-origin"]).toBe("https://front-k3j2h1g-time.vercel.app");
    const imitacao = await preflight("https://front-x-time.vercel.app.malicioso.com");
    expect(imitacao.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("helmet aplica cabeçalhos de segurança", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/health" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBeDefined();
  });

  it("rota inexistente devolve 404 no formato do contrato", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/nao-existe" });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });

  it("JSON malformado vira 400 VALIDATION", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "content-type": "application/json" },
      payload: "{nao é json",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION");
  });
});

describe("swagger", () => {
  it("fica disponível fora de produção", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/docs/json" });
    expect(res.statusCode).toBe(200);
  });

  it("não é registrado em produção", async () => {
    const { buildApp } = await import("../../src/build-app.js");
    const { limparCacheEnv } = await import("../../src/lib/env.js");
    process.env.NODE_ENV = "production";
    limparCacheEnv();
    try {
      const prod = await buildApp({ prisma: ctx.prisma, logger: false });
      const res = await prod.inject({ method: "GET", url: "/docs/json" });
      expect(res.statusCode).toBe(404);
      const docs = await prod.inject({ method: "GET", url: "/docs" });
      expect(docs.statusCode).toBe(404);
      await prod.close();
    } finally {
      process.env.NODE_ENV = "test";
      limparCacheEnv();
    }
  });
});
