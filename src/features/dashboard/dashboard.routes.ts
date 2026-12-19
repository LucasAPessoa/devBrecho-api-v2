import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { calcularPrazo, deDataDb } from "../../lib/datas.js";

export const dashboardRoutes: FastifyPluginAsyncZod<{ prisma: PrismaClient }> = async (app, { prisma }) => {
  app.get("/", { schema: { tags: ["Dashboard"] } }, async () => {
    const agora = new Date();
    const [setores, ativas] = await Promise.all([
      prisma.setor.findMany({ orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
      prisma.bolsa.findMany({
        where: { arquivadaEm: null, status: "ATIVA" },
        select: { setorId: true, dataMensagem: true, quantidadeSemCadastro: true, _count: { select: { pecas: true } } },
      }),
    ]);

    const porSetor = new Map(setores.map((s) => [s.id, { setorId: s.id, nome: s.nome, bolsas: 0, pecas: 0 }]));
    const resumo = { bolsasAtivas: 0, pecasEmBolsasAtivas: 0, vencidas: 0, vencemEmBreve: 0, semMensagem: 0 };

    for (const b of ativas) {
      const pecas = b._count.pecas + b.quantidadeSemCadastro;
      resumo.bolsasAtivas += 1;
      resumo.pecasEmBolsasAtivas += pecas;
      const { situacaoPrazo } = calcularPrazo(b.dataMensagem ? deDataDb(b.dataMensagem) : null, agora);
      if (situacaoPrazo === "VENCIDA") resumo.vencidas += 1;
      else if (situacaoPrazo === "VENCE_EM_BREVE") resumo.vencemEmBreve += 1;
      else if (situacaoPrazo === "SEM_MENSAGEM") resumo.semMensagem += 1;
      const setor = porSetor.get(b.setorId);
      if (setor) {
        setor.bolsas += 1;
        setor.pecas += pecas;
      }
    }

    return { ...resumo, porSetor: [...porSetor.values()] };
  });
};
