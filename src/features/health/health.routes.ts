import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { corpoDeErro } from "../../lib/errors.js";

export const healthRoutes: FastifyPluginAsyncZod<{ prisma: PrismaClient }> = async (app, { prisma }) => {
  app.get("/", { schema: { tags: ["Health"] } }, async (req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: "ok" };
    } catch (error) {
      req.log.error({ err: error }, "health check: banco indisponível");
      return reply.status(503).send(corpoDeErro("INTERNAL", "Banco de dados indisponível."));
    }
  });
};
