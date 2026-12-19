import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auth, type Contexto, encerrar, iniciar } from "../helpers.js";

let ctx: Contexto;
let h: Record<string, string>;
beforeAll(async () => {
  ctx = await iniciar();
  h = auth(ctx.token);
});
afterAll(() => encerrar(ctx));

describe("setores", () => {
  let id: number;

  it("POST cria, GET lista por nome com bolsasAtivas", async () => {
    const criado = await ctx.app.inject({
      method: "POST",
      url: "/api/setores",
      headers: h,
      payload: { nome: "Vitrine" },
    });
    expect(criado.statusCode).toBe(201);
    expect(criado.json()).toEqual({ id: expect.any(Number), nome: "Vitrine" });
    id = criado.json().id;
    await ctx.app.inject({ method: "POST", url: "/api/setores", headers: h, payload: { nome: "Arara A" } });

    const lista = await ctx.app.inject({ method: "GET", url: "/api/setores", headers: h });
    expect(lista.statusCode).toBe(200);
    expect(lista.json().map((s: { nome: string }) => s.nome)).toEqual(["Arara A", "Vitrine"]);
    expect(lista.json()[0]).toEqual({ id: expect.any(Number), nome: "Arara A", bolsasAtivas: 0 });
  });

  it("409 nome duplicado (ignora maiúsculas) no POST e no PUT", async () => {
    const dup = await ctx.app.inject({ method: "POST", url: "/api/setores", headers: h, payload: { nome: "vitrine" } });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("CONFLICT");
    const lista = await ctx.app.inject({ method: "GET", url: "/api/setores", headers: h });
    const arara = lista.json().find((s: { nome: string }) => s.nome === "Arara A");
    const put = await ctx.app.inject({
      method: "PUT",
      url: `/api/setores/${arara.id}`,
      headers: h,
      payload: { nome: "Vitrine" },
    });
    expect(put.statusCode).toBe(409);
  });

  it("PUT renomeia; 404 para id inexistente; 400 nome vazio", async () => {
    const put = await ctx.app.inject({
      method: "PUT",
      url: `/api/setores/${id}`,
      headers: h,
      payload: { nome: "Vitrine 2" },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual({ id, nome: "Vitrine 2" });
    const nf = await ctx.app.inject({ method: "PUT", url: "/api/setores/99999", headers: h, payload: { nome: "X" } });
    expect(nf.statusCode).toBe(404);
    const vazio = await ctx.app.inject({ method: "POST", url: "/api/setores", headers: h, payload: { nome: "  " } });
    expect(vazio.statusCode).toBe(400);
  });

  it("DELETE 204, 404 e 409 com bolsas", async () => {
    const del = await ctx.app.inject({ method: "DELETE", url: `/api/setores/${id}`, headers: h });
    expect(del.statusCode).toBe(204);
    const nf = await ctx.app.inject({ method: "DELETE", url: `/api/setores/${id}`, headers: h });
    expect(nf.statusCode).toBe(404);

    const setor = await ctx.prisma.setor.create({ data: { nome: "Com bolsa" } });
    const forn = await ctx.prisma.fornecedora.create({ data: { codigo: "S-1", nome: "Fulana" } });
    await ctx.prisma.bolsa.create({
      data: { setorId: setor.id, fornecedoraId: forn.id, dataEntrada: new Date("2026-12-01T00:00:00Z") },
    });
    const conflito = await ctx.app.inject({ method: "DELETE", url: `/api/setores/${setor.id}`, headers: h });
    expect(conflito.statusCode).toBe(409);
    expect(conflito.json().error.code).toBe("CONFLICT");
  });
});

describe("fornecedoras", () => {
  let id: number;

  it("POST cria; 409 código duplicado", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/fornecedoras",
      headers: h,
      payload: { codigo: "F-100", nome: "Maria Silva", telefone: "11988887777" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: expect.any(Number),
      codigo: "F-100",
      nome: "Maria Silva",
      telefone: "11988887777",
    });
    id = res.json().id;
    const dup = await ctx.app.inject({
      method: "POST",
      url: "/api/fornecedoras",
      headers: h,
      payload: { codigo: "F-100", nome: "Outra" },
    });
    expect(dup.statusCode).toBe(409);
  });

  it("GET lista com busca por nome, código e telefone", async () => {
    await ctx.app.inject({
      method: "POST",
      url: "/api/fornecedoras",
      headers: h,
      payload: { codigo: "F-200", nome: "Joana Prado" },
    });
    for (const busca of ["maria", "F-100", "8888"]) {
      const res = await ctx.app.inject({ method: "GET", url: `/api/fornecedoras?busca=${busca}`, headers: h });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toHaveLength(1);
      expect(res.json()[0]).toMatchObject({ id, bolsaAtiva: null, totalArquivadas: 0 });
    }
    const todas = await ctx.app.inject({ method: "GET", url: "/api/fornecedoras", headers: h });
    expect(todas.json().length).toBeGreaterThanOrEqual(2);
  });

  it("PUT atualiza; 409 código de outra; 404 inexistente", async () => {
    const put = await ctx.app.inject({
      method: "PUT",
      url: `/api/fornecedoras/${id}`,
      headers: h,
      payload: { codigo: "F-100", nome: "Maria S.", telefone: null },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual({ id, codigo: "F-100", nome: "Maria S.", telefone: null });
    const dup = await ctx.app.inject({
      method: "PUT",
      url: `/api/fornecedoras/${id}`,
      headers: h,
      payload: { codigo: "f-200", nome: "Maria S." },
    });
    expect(dup.statusCode).toBe(409);
    const nf = await ctx.app.inject({
      method: "PUT",
      url: "/api/fornecedoras/99999",
      headers: h,
      payload: { codigo: "X", nome: "X" },
    });
    expect(nf.statusCode).toBe(404);
  });

  it("GET /:id traz bolsaAtiva e arquivadas; DELETE 409 com bolsas, 204 sem", async () => {
    const setor = await ctx.prisma.setor.create({ data: { nome: "Setor F" } });
    const arquivada = await ctx.prisma.bolsa.create({
      data: {
        setorId: setor.id,
        fornecedoraId: id,
        dataEntrada: new Date("2026-10-01T00:00:00Z"),
        arquivadaEm: new Date(),
      },
    });
    const ativa = await ctx.prisma.bolsa.create({
      data: { setorId: setor.id, fornecedoraId: id, dataEntrada: new Date("2026-12-01T00:00:00Z") },
    });
    const det = await ctx.app.inject({ method: "GET", url: `/api/fornecedoras/${id}`, headers: h });
    expect(det.statusCode).toBe(200);
    expect(det.json().bolsaAtiva.id).toBe(ativa.id);
    expect(det.json().arquivadas.map((b: { id: number }) => b.id)).toEqual([arquivada.id]);
    expect(det.json().arquivadas[0].fornecedora.id).toBe(id);

    const lista = await ctx.app.inject({ method: "GET", url: "/api/fornecedoras?busca=F-100", headers: h });
    expect(lista.json()[0]).toMatchObject({ bolsaAtiva: { id: ativa.id }, totalArquivadas: 1 });

    const nf = await ctx.app.inject({ method: "GET", url: "/api/fornecedoras/99999", headers: h });
    expect(nf.statusCode).toBe(404);

    const del = await ctx.app.inject({ method: "DELETE", url: `/api/fornecedoras/${id}`, headers: h });
    expect(del.statusCode).toBe(409);

    const outra = await ctx.app.inject({ method: "GET", url: "/api/fornecedoras?busca=F-200", headers: h });
    const ok = await ctx.app.inject({ method: "DELETE", url: `/api/fornecedoras/${outra.json()[0].id}`, headers: h });
    expect(ok.statusCode).toBe(204);
  });
});
