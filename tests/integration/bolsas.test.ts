import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hojeNegocio, PRAZO_DIAS, somarDias } from "../../src/lib/datas.js";
import { auth, type Contexto, encerrar, iniciar } from "../helpers.js";

let ctx: Contexto;
let h: Record<string, string>;
let setorA: number;
let setorB: number;
let fornecedoras: number[] = [];

const hoje = hojeNegocio();
/** dataMensagem que deixa o prazo a `dias` de hoje. */
const mensagemComPrazoEm = (dias: number) => somarDias(hoje, dias - PRAZO_DIAS);

beforeAll(async () => {
  ctx = await iniciar();
  h = auth(ctx.token);
});
afterAll(() => encerrar(ctx));

beforeEach(async () => {
  await ctx.prisma.$executeRawUnsafe('TRUNCATE TABLE "Peca", "Bolsa", "Fornecedora", "Setor" RESTART IDENTITY CASCADE');
  setorA = (await ctx.prisma.setor.create({ data: { nome: "Arara A" } })).id;
  setorB = (await ctx.prisma.setor.create({ data: { nome: "Vitrine" } })).id;
  fornecedoras = [];
  for (const [codigo, nome, telefone] of [
    ["F-1", "Ana Souza", "11911110000"],
    ["F-2", "Bia Lima", null],
    ["F-3", "Cris Nunes", null],
    ["F-4", "Dani Melo", null],
  ] as const) {
    fornecedoras.push((await ctx.prisma.fornecedora.create({ data: { codigo, nome, telefone } })).id);
  }
});

async function criar(payload: Record<string, unknown>) {
  return ctx.app.inject({ method: "POST", url: "/api/bolsas", headers: h, payload });
}

function base(i: number, extra: Record<string, unknown> = {}) {
  return { fornecedoraId: fornecedoras[i], setorId: setorA, quantidadeSemCadastro: 0, pecas: [], ...extra };
}

describe("POST /api/bolsas", () => {
  it("cria com o shape do contrato", async () => {
    const msg = mensagemComPrazoEm(10);
    const res = await criar(
      base(0, {
        dataEntrada: "2026-12-01",
        dataMensagem: msg,
        quantidadeSemCadastro: 2,
        observacoes: "Frágil",
        pecas: ["P-1", " P-2 "],
      }),
    );
    expect(res.statusCode).toBe(201);
    const b = res.json();
    expect(b).toEqual({
      id: expect.any(Number),
      fornecedora: { id: fornecedoras[0], codigo: "F-1", nome: "Ana Souza", telefone: "11911110000" },
      setor: { id: setorA, nome: "Arara A" },
      dataEntrada: "2026-12-01",
      dataMensagem: msg,
      prazo: somarDias(hoje, 10),
      diasParaPrazo: 10,
      situacaoPrazo: "NO_PRAZO",
      quantidadeSemCadastro: 2,
      pecas: ["P-1", "P-2"],
      totalPecas: 4,
      observacoes: "Frágil",
      status: "ATIVA",
      arquivadaEm: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
  });

  it("dataEntrada padrão é hoje em SP; sem mensagem fica SEM_MENSAGEM", async () => {
    const res = await criar(base(0));
    expect(res.json()).toMatchObject({
      dataEntrada: hoje,
      dataMensagem: null,
      prazo: null,
      diasParaPrazo: null,
      situacaoPrazo: "SEM_MENSAGEM",
      totalPecas: 0,
    });
  });

  it("409 se a fornecedora já tem bolsa ativa", async () => {
    expect((await criar(base(0))).statusCode).toBe(201);
    const dup = await criar(base(0));
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("CONFLICT");
  });

  it("409 se o código de peça já existe em outra bolsa", async () => {
    await criar(base(0, { pecas: ["P-9"] }));
    const res = await criar(base(1, { pecas: ["P-9", "P-10"] }));
    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toContain("P-9");
    expect(await ctx.prisma.bolsa.count({ where: { fornecedoraId: fornecedoras[1] } })).toBe(0);
  });

  it("400 peça repetida na lista, quantidade negativa, data mal formatada", async () => {
    expect((await criar(base(0, { pecas: ["A", "A"] }))).statusCode).toBe(400);
    expect((await criar(base(0, { quantidadeSemCadastro: -1 }))).statusCode).toBe(400);
    const data = await criar(base(0, { dataEntrada: "18/12/2026" }));
    expect(data.statusCode).toBe(400);
    expect(data.json().error.details).toEqual([expect.objectContaining({ campo: "dataEntrada" })]);
  });

  it("404 se fornecedora ou setor não existem", async () => {
    const r1 = await criar({ ...base(0), fornecedoraId: 99999 });
    expect(r1.statusCode).toBe(404);
    const r2 = await criar({ ...base(0), setorId: 99999 });
    expect(r2.statusCode).toBe(404);
  });

  it("requisições simultâneas: só uma bolsa ativa por fornecedora (índice parcial)", async () => {
    const respostas = await Promise.all(Array.from({ length: 5 }, () => criar(base(2))));
    const status = respostas.map((r) => r.statusCode).sort();
    expect(status.filter((s) => s === 201)).toHaveLength(1);
    expect(status.filter((s) => s === 409)).toHaveLength(4);
    expect(await ctx.prisma.bolsa.count({ where: { fornecedoraId: fornecedoras[2] } })).toBe(1);
  });

  it("o índice parcial barra no banco mesmo sem a checagem da aplicação", async () => {
    const dataEntrada = new Date("2026-12-01T00:00:00Z");
    await ctx.prisma.bolsa.create({ data: { fornecedoraId: fornecedoras[3] as number, setorId: setorA, dataEntrada } });
    await expect(
      ctx.prisma.bolsa.create({ data: { fornecedoraId: fornecedoras[3] as number, setorId: setorA, dataEntrada } }),
    ).rejects.toMatchObject({ code: "P2002" });
    // Arquivadas não contam: várias arquivadas + uma ativa é permitido.
    await ctx.prisma.bolsa.create({
      data: { fornecedoraId: fornecedoras[3] as number, setorId: setorA, dataEntrada, arquivadaEm: new Date() },
    });
    await ctx.prisma.bolsa.create({
      data: { fornecedoraId: fornecedoras[3] as number, setorId: setorA, dataEntrada, arquivadaEm: new Date() },
    });
    expect(await ctx.prisma.bolsa.count({ where: { fornecedoraId: fornecedoras[3] } })).toBe(3);
  });
});

describe("GET /api/bolsas", () => {
  beforeEach(async () => {
    await criar(base(0, { dataMensagem: mensagemComPrazoEm(-2), pecas: ["V-1"] })); // vencida
    await criar(base(1, { dataMensagem: mensagemComPrazoEm(2), setorId: setorB })); // vence em breve
    await criar(base(2, { dataMensagem: mensagemComPrazoEm(10) })); // no prazo
    await criar(base(3)); // sem mensagem
  });

  it("ordena por prazo ascendente com as nulas no fim", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/bolsas", headers: h });
    expect(res.statusCode).toBe(200);
    expect(res.json().map((b: { situacaoPrazo: string }) => b.situacaoPrazo)).toEqual([
      "VENCIDA",
      "VENCE_EM_BREVE",
      "NO_PRAZO",
      "SEM_MENSAGEM",
    ]);
  });

  it("filtra por situação, status, setor e busca (fornecedora e peça)", async () => {
    const get = (q: string) => ctx.app.inject({ method: "GET", url: `/api/bolsas?${q}`, headers: h });
    expect((await get("situacao=VENCIDA")).json()).toHaveLength(1);
    expect((await get(`setorId=${setorB}`)).json()[0].fornecedora.codigo).toBe("F-2");
    expect((await get("busca=bia")).json()[0].fornecedora.codigo).toBe("F-2");
    expect((await get("busca=1191111")).json()[0].fornecedora.codigo).toBe("F-1");
    expect((await get("busca=v-1")).json()[0].fornecedora.codigo).toBe("F-1");
    expect((await get("status=DOADA")).json()).toHaveLength(0);
    expect((await get("status=ATIVA")).json()).toHaveLength(4);
    expect((await get("situacao=XYZ")).statusCode).toBe(400);
  });

  it("arquivadas=false (padrão) esconde as arquivadas; arquivadas=true lista só elas", async () => {
    const lista = (await ctx.app.inject({ method: "GET", url: "/api/bolsas", headers: h })).json();
    await ctx.app.inject({ method: "PATCH", url: `/api/bolsas/${lista[0].id}/arquivar`, headers: h });
    const ativas = await ctx.app.inject({ method: "GET", url: "/api/bolsas?arquivadas=false", headers: h });
    expect(ativas.json()).toHaveLength(3);
    const arquivadas = await ctx.app.inject({ method: "GET", url: "/api/bolsas?arquivadas=true", headers: h });
    expect(arquivadas.json().map((b: { id: number }) => b.id)).toEqual([lista[0].id]);
  });

  it("GET /:id e 404", async () => {
    const lista = (await ctx.app.inject({ method: "GET", url: "/api/bolsas", headers: h })).json();
    const res = await ctx.app.inject({ method: "GET", url: `/api/bolsas/${lista[0].id}`, headers: h });
    expect(res.json()).toEqual(lista[0]);
    expect((await ctx.app.inject({ method: "GET", url: "/api/bolsas/99999", headers: h })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: "GET", url: "/api/bolsas/abc", headers: h })).statusCode).toBe(400);
  });
});

describe("PUT /api/bolsas/:id", () => {
  it("sem `pecas` preserva as peças", async () => {
    const { id } = (await criar(base(0, { pecas: ["A-1", "A-2"], quantidadeSemCadastro: 1 }))).json();
    const res = await ctx.app.inject({
      method: "PUT",
      url: `/api/bolsas/${id}`,
      headers: h,
      payload: { observacoes: "Atualizada", setorId: setorB },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      pecas: ["A-1", "A-2"],
      totalPecas: 3,
      observacoes: "Atualizada",
      setor: { id: setorB, nome: "Vitrine" },
    });
  });

  it("com `pecas` substitui a lista (inclusive vazia)", async () => {
    const { id } = (await criar(base(0, { pecas: ["A-1", "A-2"] }))).json();
    const troca = await ctx.app.inject({
      method: "PUT",
      url: `/api/bolsas/${id}`,
      headers: h,
      payload: { pecas: ["A-2", "A-3"] },
    });
    expect(troca.json().pecas).toEqual(["A-2", "A-3"]);
    const vazia = await ctx.app.inject({ method: "PUT", url: `/api/bolsas/${id}`, headers: h, payload: { pecas: [] } });
    expect(vazia.json().pecas).toEqual([]);
    expect(await ctx.prisma.peca.count()).toBe(0);
  });

  it("409 se a peça pertence a outra bolsa (não move em silêncio)", async () => {
    const outra = (await criar(base(1, { pecas: ["B-1"] }))).json();
    const { id } = (await criar(base(0, { pecas: ["A-1"] }))).json();
    const res = await ctx.app.inject({
      method: "PUT",
      url: `/api/bolsas/${id}`,
      headers: h,
      payload: { pecas: ["A-1", "B-1"] },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toContain("B-1");
    const intacta = await ctx.app.inject({ method: "GET", url: `/api/bolsas/${outra.id}`, headers: h });
    expect(intacta.json().pecas).toEqual(["B-1"]);
    const propria = await ctx.app.inject({ method: "GET", url: `/api/bolsas/${id}`, headers: h });
    expect(propria.json().pecas).toEqual(["A-1"]);
  });

  it("dataMensagem null limpa; trocar para fornecedora com bolsa ativa dá 409; 404", async () => {
    await criar(base(1));
    const { id } = (await criar(base(0, { dataMensagem: "2026-12-01" }))).json();
    const limpa = await ctx.app.inject({
      method: "PUT",
      url: `/api/bolsas/${id}`,
      headers: h,
      payload: { dataMensagem: null },
    });
    expect(limpa.json()).toMatchObject({ dataMensagem: null, situacaoPrazo: "SEM_MENSAGEM" });
    const troca = await ctx.app.inject({
      method: "PUT",
      url: `/api/bolsas/${id}`,
      headers: h,
      payload: { fornecedoraId: fornecedoras[1] },
    });
    expect(troca.statusCode).toBe(409);
    const nf = await ctx.app.inject({ method: "PUT", url: "/api/bolsas/99999", headers: h, payload: {} });
    expect(nf.statusCode).toBe(404);
  });
});

describe("status, arquivar, desarquivar e excluir", () => {
  it("PATCH status troca entre ATIVA, DEVOLVIDA e DOADA; 400 inválido", async () => {
    const { id } = (await criar(base(0))).json();
    for (const status of ["DEVOLVIDA", "DOADA", "ATIVA"]) {
      const res = await ctx.app.inject({
        method: "PATCH",
        url: `/api/bolsas/${id}/status`,
        headers: h,
        payload: { status },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().status).toBe(status);
    }
    const inv = await ctx.app.inject({
      method: "PATCH",
      url: `/api/bolsas/${id}/status`,
      headers: h,
      payload: { status: "PERDIDA" },
    });
    expect(inv.statusCode).toBe(400);
  });

  it("arquivar libera nova bolsa; desarquivar dá 409 se já houver outra ativa", async () => {
    const primeira = (await criar(base(0))).json();
    const arq = await ctx.app.inject({ method: "PATCH", url: `/api/bolsas/${primeira.id}/arquivar`, headers: h });
    expect(arq.statusCode).toBe(200);
    expect(arq.json().arquivadaEm).toEqual(expect.any(String));
    expect((await criar(base(0))).statusCode).toBe(201);
    const des = await ctx.app.inject({ method: "PATCH", url: `/api/bolsas/${primeira.id}/desarquivar`, headers: h });
    expect(des.statusCode).toBe(409);
    expect(des.json().error.code).toBe("CONFLICT");
  });

  it("desarquivar sem outra ativa volta a bolsa", async () => {
    const { id } = (await criar(base(0))).json();
    await ctx.app.inject({ method: "PATCH", url: `/api/bolsas/${id}/arquivar`, headers: h });
    const des = await ctx.app.inject({ method: "PATCH", url: `/api/bolsas/${id}/desarquivar`, headers: h });
    expect(des.statusCode).toBe(200);
    expect(des.json().arquivadaEm).toBeNull();
  });

  it("DELETE apaga a bolsa e as peças; 404 depois", async () => {
    const { id } = (await criar(base(0, { pecas: ["X-1", "X-2"] }))).json();
    const del = await ctx.app.inject({ method: "DELETE", url: `/api/bolsas/${id}`, headers: h });
    expect(del.statusCode).toBe(204);
    expect(await ctx.prisma.peca.count()).toBe(0);
    expect((await ctx.app.inject({ method: "DELETE", url: `/api/bolsas/${id}`, headers: h })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: "PATCH", url: `/api/bolsas/${id}/arquivar`, headers: h })).statusCode).toBe(
      404,
    );
  });
});

describe("GET /api/prazos e /api/dashboard", () => {
  beforeEach(async () => {
    await criar(base(0, { dataMensagem: mensagemComPrazoEm(-1), pecas: ["V-1", "V-2"], quantidadeSemCadastro: 1 }));
    await criar(base(1, { dataMensagem: mensagemComPrazoEm(0), setorId: setorB }));
    await criar(base(2, { dataMensagem: mensagemComPrazoEm(4) }));
    const doada = (await criar(base(3, { dataMensagem: mensagemComPrazoEm(-5) }))).json();
    await ctx.app.inject({
      method: "PATCH",
      url: `/api/bolsas/${doada.id}/status`,
      headers: h,
      payload: { status: "DOADA" },
    });
  });

  it("prazos agrupa só ATIVA não arquivadas", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/prazos", headers: h });
    expect(res.statusCode).toBe(200);
    const p = res.json();
    expect(Object.keys(p).sort()).toEqual(["noPrazo", "semMensagem", "venceEmBreve", "vencidas"]);
    expect(p.vencidas.map((b: { fornecedora: { codigo: string } }) => b.fornecedora.codigo)).toEqual(["F-1"]);
    expect(p.venceEmBreve.map((b: { fornecedora: { codigo: string } }) => b.fornecedora.codigo)).toEqual(["F-2"]);
    expect(p.noPrazo).toHaveLength(1);
    expect(p.semMensagem).toHaveLength(0);
  });

  it("dashboard conta bolsas e peças ativas por setor", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/dashboard", headers: h });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      bolsasAtivas: 3,
      pecasEmBolsasAtivas: 3,
      vencidas: 1,
      vencemEmBreve: 1,
      semMensagem: 0,
      porSetor: [
        { setorId: setorA, nome: "Arara A", bolsas: 2, pecas: 3 },
        { setorId: setorB, nome: "Vitrine", bolsas: 1, pecas: 0 },
      ],
    });
    const setores = await ctx.app.inject({ method: "GET", url: "/api/setores", headers: h });
    expect(setores.json()).toEqual([
      { id: setorA, nome: "Arara A", ativo: true, bolsasAtivas: 2 },
      { id: setorB, nome: "Vitrine", ativo: true, bolsasAtivas: 1 },
    ]);
  });
});

describe("erro interno", () => {
  it("500 não vaza a mensagem interna", async () => {
    const { buildApp } = await import("../../src/build-app.js");
    const app = await buildApp({ prisma: ctx.prisma, logger: false });
    app.get("/api/explode", async () => {
      throw new Error("segredo interno: senha=123");
    });
    const res = await app.inject({ method: "GET", url: "/api/explode" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: { code: "INTERNAL", message: "Algo deu errado no servidor. Tente de novo em instantes." },
    });
    expect(res.body).not.toContain("segredo");
    await app.close();
  });
});
