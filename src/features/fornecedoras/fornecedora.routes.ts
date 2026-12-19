import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { conflito, naoEncontrado } from "../../lib/errors.js";
import { bolsaInclude, paraBolsaDto } from "../bolsas/bolsa.mapper.js";
import { idParamSchema } from "../bolsas/bolsa.schema.js";

const fornecedoraBodySchema = z.object({
  codigo: z.string({ error: "Informe o código." }).trim().min(1, "Informe o código.").max(40),
  nome: z.string({ error: "Informe o nome." }).trim().min(1, "Informe o nome.").max(120),
  telefone: z.string().trim().max(30).nullable().optional(),
});

const querySchema = z.object({ busca: z.string().trim().max(100).optional() });

const MSG_CODIGO = "Já existe uma fornecedora com esse código.";

export const fornecedoraRoutes: FastifyPluginAsyncZod<{ prisma: PrismaClient }> = async (app, { prisma }) => {
  const tags = ["Fornecedoras"];

  async function garantirCodigoLivre(codigo: string, ignorarId?: number) {
    const existente = await prisma.fornecedora.findFirst({
      where: { codigo: { equals: codigo, mode: "insensitive" }, ...(ignorarId ? { id: { not: ignorarId } } : {}) },
      select: { id: true },
    });
    if (existente) throw conflito(MSG_CODIGO);
  }

  app.get("/", { schema: { tags, querystring: querySchema } }, async (req) => {
    const where: Prisma.FornecedoraWhereInput = {};
    if (req.query.busca) {
      const busca = { contains: req.query.busca, mode: "insensitive" as const };
      where.OR = [{ nome: busca }, { codigo: busca }, { telefone: busca }];
    }
    const agora = new Date();
    const fornecedoras = await prisma.fornecedora.findMany({
      where,
      orderBy: { nome: "asc" },
      include: {
        bolsas: { where: { arquivadaEm: null }, include: bolsaInclude, take: 1 },
        _count: { select: { bolsas: { where: { arquivadaEm: { not: null } } } } },
      },
    });
    return fornecedoras.map(({ bolsas, _count, ...f }) => ({
      ...f,
      bolsaAtiva: bolsas[0] ? paraBolsaDto(bolsas[0], agora) : null,
      totalArquivadas: _count.bolsas,
    }));
  });

  app.get("/:id", { schema: { tags, params: idParamSchema } }, async (req) => {
    const fornecedora = await prisma.fornecedora.findUnique({
      where: { id: req.params.id },
      include: { bolsas: { include: bolsaInclude, orderBy: [{ arquivadaEm: "desc" }, { id: "desc" }] } },
    });
    if (!fornecedora) throw naoEncontrado("Fornecedora não encontrada.");
    const agora = new Date();
    const { bolsas, ...dados } = fornecedora;
    const ativa = bolsas.find((b) => b.arquivadaEm === null);
    return {
      ...dados,
      bolsaAtiva: ativa ? paraBolsaDto(ativa, agora) : null,
      arquivadas: bolsas.filter((b) => b.arquivadaEm !== null).map((b) => paraBolsaDto(b, agora)),
    };
  });

  app.post("/", { schema: { tags, body: fornecedoraBodySchema } }, async (req, reply) => {
    await garantirCodigoLivre(req.body.codigo);
    const fornecedora = await prisma.fornecedora.create({
      data: { codigo: req.body.codigo, nome: req.body.nome, telefone: req.body.telefone || null },
    });
    return reply.status(201).send(fornecedora);
  });

  app.put("/:id", { schema: { tags, params: idParamSchema, body: fornecedoraBodySchema } }, async (req) => {
    const existe = await prisma.fornecedora.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!existe) throw naoEncontrado("Fornecedora não encontrada.");
    await garantirCodigoLivre(req.body.codigo, req.params.id);
    return prisma.fornecedora.update({
      where: { id: req.params.id },
      data: {
        codigo: req.body.codigo,
        nome: req.body.nome,
        ...(req.body.telefone !== undefined ? { telefone: req.body.telefone || null } : {}),
      },
    });
  });

  app.delete("/:id", { schema: { tags, params: idParamSchema } }, async (req, reply) => {
    const fornecedora = await prisma.fornecedora.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { bolsas: true } } },
    });
    if (!fornecedora) throw naoEncontrado("Fornecedora não encontrada.");
    if (fornecedora._count.bolsas > 0) {
      throw conflito(
        `Essa fornecedora tem ${fornecedora._count.bolsas} bolsa(s) no histórico e não pode ser excluída.`,
      );
    }
    await prisma.fornecedora.delete({ where: { id: req.params.id } });
    return reply.status(204).send();
  });
};
