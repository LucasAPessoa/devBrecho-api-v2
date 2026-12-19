import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { conflito, naoEncontrado } from "../../lib/errors.js";
import { idParamSchema } from "../bolsas/bolsa.schema.js";

const setorBodySchema = z.object({
  nome: z.string({ error: "Informe o nome do setor." }).trim().min(1, "Informe o nome do setor.").max(80),
});

const setorAtivoSchema = z.object({
  ativo: z.boolean({ error: "Informe se o setor fica ativo." }),
});

const MSG_DUPLICADO = "Já existe um setor com esse nome.";

export const setorRoutes: FastifyPluginAsyncZod<{ prisma: PrismaClient }> = async (app, { prisma }) => {
  const tags = ["Setores"];

  async function garantirNomeLivre(nome: string, ignorarId?: number) {
    const existente = await prisma.setor.findFirst({
      where: { nome: { equals: nome, mode: "insensitive" }, ...(ignorarId ? { id: { not: ignorarId } } : {}) },
      select: { id: true },
    });
    if (existente) throw conflito(MSG_DUPLICADO);
  }

  app.get("/", { schema: { tags } }, async () => {
    const setores = await prisma.setor.findMany({
      orderBy: [{ ativo: "desc" }, { nome: "asc" }],
      include: { _count: { select: { bolsas: { where: { status: "ATIVA", arquivadaEm: null } } } } },
    });
    return setores.map((s) => ({ id: s.id, nome: s.nome, ativo: s.ativo, bolsasAtivas: s._count.bolsas }));
  });

  app.post("/", { schema: { tags, body: setorBodySchema } }, async (req, reply) => {
    await garantirNomeLivre(req.body.nome);
    const setor = await prisma.setor.create({ data: { nome: req.body.nome } });
    return reply.status(201).send(setor);
  });

  app.put("/:id", { schema: { tags, params: idParamSchema, body: setorBodySchema } }, async (req) => {
    const existe = await prisma.setor.findUnique({ where: { id: req.params.id } });
    if (!existe) throw naoEncontrado("Setor não encontrado.");
    await garantirNomeLivre(req.body.nome, req.params.id);
    return prisma.setor.update({ where: { id: req.params.id }, data: { nome: req.body.nome } });
  });

  // Desativar não mexe nas bolsas do setor: elas continuam nele até alguém trocar.
  app.patch("/:id/ativo", { schema: { tags, params: idParamSchema, body: setorAtivoSchema } }, async (req) => {
    const existe = await prisma.setor.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!existe) throw naoEncontrado("Setor não encontrado.");
    return prisma.setor.update({ where: { id: req.params.id }, data: { ativo: req.body.ativo } });
  });

  app.delete("/:id", { schema: { tags, params: idParamSchema } }, async (req, reply) => {
    const setor = await prisma.setor.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { bolsas: true } } },
    });
    if (!setor) throw naoEncontrado("Setor não encontrado.");
    if (setor._count.bolsas > 0) {
      throw conflito(`Esse setor tem ${setor._count.bolsas} bolsa(s). Mova ou exclua as bolsas antes.`);
    }
    await prisma.setor.delete({ where: { id: req.params.id } });
    return reply.status(204).send();
  });
};
