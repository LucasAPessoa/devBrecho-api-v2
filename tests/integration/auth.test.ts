import jwt from "jsonwebtoken";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { revogarSessoes, salvarUsuario } from "../../src/features/auth/usuarios.js";
import { auth, type Contexto, encerrar, iniciar, USUARIO } from "../helpers.js";

let ctx: Contexto;
beforeAll(async () => {
  ctx = await iniciar();
});
afterAll(() => encerrar(ctx));

describe("POST /api/auth/login", () => {
  it("devolve token e usuário", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "  TESTE@exemplo.com ", senha: USUARIO.senha },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.user).toEqual({ id: expect.any(String), nome: USUARIO.nome, email: USUARIO.email });
    const payload = jwt.decode(body.token, { complete: true });
    expect(payload?.header.alg).toBe("HS256");
    expect(payload?.payload).toMatchObject({ sub: body.user.id, ver: 0 });
    // Login salvo: sem expiração.
    expect(payload?.payload).not.toHaveProperty("exp");
  });

  it("mesma mensagem para e-mail inexistente e senha errada (sem enumeração)", async () => {
    const semUsuario = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "ninguem@exemplo.com", senha: "qualquer-coisa" },
    });
    const senhaErrada = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: USUARIO.email, senha: "senha-errada-123" },
    });
    expect(semUsuario.statusCode).toBe(401);
    expect(senhaErrada.statusCode).toBe(401);
    expect(semUsuario.json()).toEqual(senhaErrada.json());
    expect(semUsuario.json()).toEqual({ error: { code: "UNAUTHORIZED", message: "E-mail ou senha inválidos" } });
  });

  it("400 com corpo inválido", async () => {
    const res = await ctx.app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "x" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION");
    expect(res.json().error.details).toEqual(expect.arrayContaining([expect.objectContaining({ campo: "senha" })]));
  });

  it("não existe registro público", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "a@b.com", senha: "12345678", role: "ADMIN" },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });

  it("rate limit: 11ª tentativa no mesmo minuto dá 429", async () => {
    const ip = "203.0.113.77";
    let ultimo = 0;
    let corpo: unknown;
    for (let i = 0; i < 11; i++) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/api/auth/login",
        remoteAddress: ip,
        payload: { email: "ninguem@exemplo.com", senha: "x" },
      });
      ultimo = res.statusCode;
      corpo = res.json();
    }
    expect(ultimo).toBe(429);
    expect(corpo).toMatchObject({ error: { code: "RATE_LIMIT" } });
    // Outro IP não é afetado.
    const outro = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: "203.0.113.78",
      payload: { email: USUARIO.email, senha: USUARIO.senha },
    });
    expect(outro.statusCode).toBe(200);
  });
});

describe("GET /api/auth/me e proteção das rotas", () => {
  it("devolve o usuário do token", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(ctx.token) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: expect.any(String), nome: USUARIO.nome, email: USUARIO.email });
  });

  const segredoErrado = "outro-segredo-qualquer-com-mais-de-32-caracteres!!";

  it.each([
    ["sem header", undefined],
    ["sem Bearer", "Token abc"],
    ["Bearer vazio", "Bearer "],
    ["token lixo", "Bearer abc.def.ghi"],
  ])("401 %s", async (_nome, header) => {
    for (const url of ["/api/auth/me", "/api/bolsas", "/api/dashboard"]) {
      const res = await ctx.app.inject({ method: "GET", url, headers: header ? { authorization: header } : {} });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("UNAUTHORIZED");
    }
  });

  it("401 com token forjado (assinado com outro segredo)", async () => {
    const me = await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(ctx.token) });
    const forjado = jwt.sign({ ver: 0 }, segredoErrado, { subject: me.json().id });
    const res = await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(forjado) });
    expect(res.statusCode).toBe(401);
  });

  it("401 com alg none", async () => {
    const me = await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(ctx.token) });
    const semAssinatura = jwt.sign({ ver: 0 }, "", { subject: me.json().id, algorithm: "none" });
    const res = await ctx.app.inject({ method: "GET", url: "/api/bolsas", headers: auth(semAssinatura) });
    expect(res.statusCode).toBe(401);
  });

  const segredo = () => process.env.JWT_SECRET as string;
  const idAtual = async () =>
    (await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(ctx.token) })).json().id as string;

  it("token sem exp é aceito nas rotas privadas", async () => {
    const semExp = jwt.sign({ ver: 0 }, segredo(), { subject: await idAtual(), algorithm: "HS256" });
    for (const url of ["/api/auth/me", "/api/bolsas"]) {
      const res = await ctx.app.inject({ method: "GET", url, headers: auth(semExp) });
      expect(res.statusCode).toBe(200);
    }
  });

  it("401 com token que traz exp no passado (continua rejeitado)", async () => {
    const expirado = jwt.sign({ ver: 0, exp: Math.floor(Date.now() / 1000) - 60 }, segredo(), {
      subject: await idAtual(),
    });
    const res = await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(expirado) });
    expect(res.statusCode).toBe(401);
  });

  it.each([
    ["sem ver", {}],
    ["ver não inteiro", { ver: "0" }],
  ])("401 com token %s", async (_nome, claims) => {
    const token = jwt.sign(claims, segredo(), { subject: await idAtual() });
    const res = await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(token) });
    expect(res.statusCode).toBe(401);
  });

  it("401 com sub que não é UUID", async () => {
    const token = jwt.sign({ ver: 0 }, segredo(), { subject: "nao-e-uuid" });
    const res = await ctx.app.inject({ method: "GET", url: "/api/bolsas", headers: auth(token) });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("UNAUTHORIZED");
  });

  it("revogar derruba o token antigo; novo login volta a funcionar", async () => {
    const dados = { nome: "Revogada", email: "revogada@exemplo.com", senha: "senha-de-teste-456" };
    await salvarUsuario(ctx.prisma, dados);
    const login = async () =>
      (
        await ctx.app.inject({
          method: "POST",
          url: "/api/auth/login",
          payload: { email: dados.email, senha: dados.senha },
        })
      ).json().token as string;
    const antigo = await login();
    expect((await ctx.app.inject({ method: "GET", url: "/api/bolsas", headers: auth(antigo) })).statusCode).toBe(200);

    expect(await revogarSessoes(ctx.prisma, "  REVOGADA@exemplo.com ")).toBe(true);

    for (const url of ["/api/auth/me", "/api/bolsas"]) {
      const res = await ctx.app.inject({ method: "GET", url, headers: auth(antigo) });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({
        error: { code: "UNAUTHORIZED", message: "Sessão inválida ou expirada. Entre novamente." },
      });
    }

    const novo = await login();
    expect(jwt.decode(novo)).toMatchObject({ ver: 1 });
    expect((await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(novo) })).statusCode).toBe(200);
    // O token de outro usuário não é afetado.
    expect((await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers: auth(ctx.token) })).statusCode).toBe(
      200,
    );
  });

  it("revogar e-mail inexistente devolve false", async () => {
    expect(await revogarSessoes(ctx.prisma, "ninguem@exemplo.com")).toBe(false);
  });

  it("401 quando o usuário do token foi apagado", async () => {
    const dados = { nome: "Apagada", email: "apagada@exemplo.com", senha: "senha-de-teste-789" };
    const { id } = await salvarUsuario(ctx.prisma, dados);
    const token = (
      await ctx.app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: dados.email, senha: dados.senha },
      })
    ).json().token as string;
    expect((await ctx.app.inject({ method: "GET", url: "/api/bolsas", headers: auth(token) })).statusCode).toBe(200);

    await ctx.prisma.user.delete({ where: { id } });

    for (const url of ["/api/auth/me", "/api/bolsas"]) {
      const res = await ctx.app.inject({ method: "GET", url, headers: auth(token) });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("UNAUTHORIZED");
    }
  });

  it("401 antes da validação do corpo em rota privada", async () => {
    const res = await ctx.app.inject({ method: "POST", url: "/api/setores", payload: {} });
    expect(res.statusCode).toBe(401);
  });
});
