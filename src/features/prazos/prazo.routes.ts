import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { bolsaInclude, ordenarPorPrazo, paraBolsaDto } from "../bolsas/bolsa.mapper.js";

export const prazoRoutes: FastifyPluginAsyncZod<{ prisma: PrismaClient }> = async (app, { prisma }) => {
  app.get("/", { schema: { tags: ["Prazos"] } }, async () => {
    const agora = new Date();
    const bolsas = await prisma.bolsa.findMany({
      where: { arquivadaEm: null, status: "ATIVA" },
      include: bolsaInclude,
    });
    const dtos = ordenarPorPrazo(bolsas.map((b) => paraBolsaDto(b, agora)));
    return {
      vencidas: dtos.filter((b) => b.situacaoPrazo === "VENCIDA"),
      venceEmBreve: dtos.filter((b) => b.situacaoPrazo === "VENCE_EM_BREVE"),
      noPrazo: dtos.filter((b) => b.situacaoPrazo === "NO_PRAZO"),
      semMensagem: dtos.filter((b) => b.situacaoPrazo === "SEM_MENSAGEM"),
    };
  });
};
