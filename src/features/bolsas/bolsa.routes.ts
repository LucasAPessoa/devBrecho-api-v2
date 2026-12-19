import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  bolsaCreateSchema,
  bolsaQuerySchema,
  bolsaStatusSchema,
  bolsaUpdateSchema,
  idParamSchema,
} from "./bolsa.schema.js";
import { BolsaService } from "./bolsa.service.js";

export const bolsaRoutes: FastifyPluginAsyncZod<{ prisma: PrismaClient }> = async (app, { prisma }) => {
  const service = new BolsaService(prisma);
  const tags = ["Bolsas"];

  app.get("/", { schema: { tags, querystring: bolsaQuerySchema } }, (req) => service.listar(req.query));

  app.get("/:id", { schema: { tags, params: idParamSchema } }, (req) => service.buscar(req.params.id));

  app.post("/", { schema: { tags, body: bolsaCreateSchema } }, async (req, reply) => {
    const bolsa = await service.criar(req.body);
    return reply.status(201).send(bolsa);
  });

  app.put("/:id", { schema: { tags, params: idParamSchema, body: bolsaUpdateSchema } }, (req) =>
    service.atualizar(req.params.id, req.body),
  );

  app.patch("/:id/status", { schema: { tags, params: idParamSchema, body: bolsaStatusSchema } }, (req) =>
    service.mudarStatus(req.params.id, req.body.status),
  );

  app.patch("/:id/arquivar", { schema: { tags, params: idParamSchema } }, (req) => service.arquivar(req.params.id));

  app.patch("/:id/desarquivar", { schema: { tags, params: idParamSchema } }, (req) =>
    service.desarquivar(req.params.id),
  );

  app.delete("/:id", { schema: { tags, params: idParamSchema } }, async (req, reply) => {
    await service.excluir(req.params.id);
    return reply.status(204).send();
  });
};
