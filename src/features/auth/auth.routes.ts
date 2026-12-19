import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { naoAutorizado } from "../../lib/errors.js";
import { assinarToken, criarExigirAutenticacao, usuarioAtual } from "../../plugins/auth.js";
import { conferirSenha, gastarTempoDeComparacao } from "./senha.js";

const MSG_LOGIN_INVALIDO = "E-mail ou senha inválidos";

const loginSchema = z.object({
  email: z.string({ error: "Informe o e-mail." }).trim().toLowerCase().min(1, "Informe o e-mail.").max(254),
  senha: z.string({ error: "Informe a senha." }).min(1, "Informe a senha.").max(200),
});

export const authRoutes: FastifyPluginAsyncZod<{ prisma: PrismaClient }> = async (app, { prisma }) => {
  const tags = ["Auth"];
  const exigirAutenticacao = criarExigirAutenticacao(prisma);

  app.post(
    "/login",
    {
      schema: { tags, body: loginSchema },
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    },
    async (req) => {
      const { email, senha } = req.body;
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) {
        await gastarTempoDeComparacao(senha);
        throw naoAutorizado(MSG_LOGIN_INVALIDO);
      }
      if (!(await conferirSenha(senha, user.passwordHash))) {
        throw naoAutorizado(MSG_LOGIN_INVALIDO);
      }
      return {
        token: assinarToken(user.id, user.tokenVersion),
        user: { id: user.id, nome: user.nome, email: user.email },
      };
    },
  );

  app.get("/me", { schema: { tags }, onRequest: exigirAutenticacao }, async (req) => {
    const user = await prisma.user.findUnique({
      where: { id: usuarioAtual(req) },
      select: { id: true, nome: true, email: true },
    });
    if (!user) throw naoAutorizado();
    return user;
  });
};
