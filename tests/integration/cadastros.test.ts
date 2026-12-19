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
    expect(criado.json()).toEqual({ id: expect.any(Number), nome: "Vitrine", ativo: true });
    id = criado.json().id;
    await ctx.app.inject({ method: "POST", url: "/api/setores", headers: h, payload: { nome: "Arara A" } });

    const lista = await ctx.app.inject({ method: "GET", url: "/api/setores", headers: h });
    expect(lista.statusCode).toBe(200);
    expect(lista.json().map((s: { nome: string }) => s.nome)).toEqual(["Arara A", "Vitrine"]);
    expect(lista.json()[0]).toEqual({ id: expect.any(Number), nome: "Arara A", ativo: true, bolsasAtivas: 0 });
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
    expect(put.json()).toEqual({ id, nome: "Vitrine 2", ativo: true });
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

describe("setor desativado", () => {
  it("PATCH desativa e reativa; GET lista ativos antes, por nome", async () => {
    const z = (await ctx.prisma.setor.create({ data: { nome: "Zeta ativo" } })).id;
    const a = (await ctx.prisma.setor.create({ data: { nome: "Alfa inativo" } })).id;
    const off = await ctx.app.inject({
      method: "PATCH",
      url: `/api/setores/${a}/ativo`,
      headers: h,
      payload: { ativo: false },
    });
    expect(off.statusCode).toBe(200);
    expect(off.json()).toEqual({ id: a, nome: "Alfa inativo", ativo: false });

    const lista = (await ctx.app.inject({ method: "GET", url: "/api/setores", headers: h })).json();
    const nomes = lista.map((s: { nome: string }) => s.nome);
    expect(nomes.indexOf("Zeta ativo")).toBeLessThan(nomes.indexOf("Alfa inativo"));
    expect(lista.at(-1)).toMatchObject({ id: a, ativo: false });

    const on = await ctx.app.inject({
      method: "PATCH",
      url: `/api/setores/${a}/ativo`,
      headers: h,
      payload: { ativo: true },
    });
    expect(on.json().ativo).toBe(true);
    await ctx.prisma.setor.deleteMany({ where: { id: { in: [a, z] } } });
  });

  it("PATCH 404 e 400 sem o campo", async () => {
    const nf = await ctx.app.inject({
      method: "PATCH",
      url: "/api/setores/99999/ativo",
      headers: h,
      payload: { ativo: false },
    });
    expect(nf.statusCode).toBe(404);
    const s = await ctx.prisma.setor.create({ data: { nome: "Sem campo" } });
    const sem = await ctx.app.inject({ method: "PATCH", url: `/api/setores/${s.id}/ativo`, headers: h, payload: {} });
    expect(sem.statusCode).toBe(400);
  });

  it("bolsa nova não entra em setor desativado; bolsa que já está nele continua editável", async () => {
    const ativo = await ctx.prisma.setor.create({ data: { nome: "Setor que fica" } });
    const inativo = await ctx.prisma.setor.create({ data: { nome: "Setor que sai" } });
    const f1 = await ctx.prisma.fornecedora.create({ data: { codigo: "SD-1", nome: "Uma" } });
    const f2 = await ctx.prisma.fornecedora.create({ data: { codigo: "SD-2", nome: "Duas" } });
    const f3 = await ctx.prisma.fornecedora.create({ data: { codigo: "SD-3", nome: "Três" } });
    const jaNele = await ctx.prisma.bolsa.create({
      data: { setorId: inativo.id, fornecedoraId: f1.id, dataEntrada: new Date("2026-12-01T00:00:00Z") },
    });
    const outra = await ctx.prisma.bolsa.create({
      data: { setorId: ativo.id, fornecedoraId: f2.id, dataEntrada: new Date("2026-12-01T00:00:00Z") },
    });
    await ctx.app.inject({
      method: "PATCH",
      url: `/api/setores/${inativo.id}/ativo`,
      headers: h,
      payload: { ativo: false },
    });

    const nova = await ctx.app.inject({
      method: "POST",
      url: "/api/bolsas",
      headers: h,
      payload: { fornecedoraId: f3.id, setorId: inativo.id, quantidadeSemCadastro: 0, pecas: [] },
    });
    expect(nova.statusCode).toBe(409);
    expect(nova.json().error.message).toBe("Esse setor está desativado. Escolha outro setor.");

    const mover = await ctx.app.inject({
      method: "PUT",
      url: `/api/bolsas/${outra.id}`,
      headers: h,
      payload: { setorId: inativo.id },
    });
    expect(mover.statusCode).toBe(409);

    // O front reenvia o setor atual ao salvar: precisa passar mesmo desativado.
    const editar = await ctx.app.inject({
      method: "PUT",
      url: `/api/bolsas/${jaNele.id}`,
      headers: h,
      payload: { setorId: inativo.id, quantidadeSemCadastro: 3 },
    });
    expect(editar.statusCode).toBe(200);
    expect(editar.json().quantidadeSemCadastro).toBe(3);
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
