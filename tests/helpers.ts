import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/build-app.js";
import { salvarUsuario } from "../src/features/auth/usuarios.js";
import type { PrismaClient } from "../src/generated/prisma/client.js";
import { criarPrismaParaScript } from "../src/lib/prisma.js";

export const USUARIO = { nome: "Teste", email: "teste@exemplo.com", senha: "senha-de-teste-123" };

export interface Contexto {
  app: FastifyInstance;
  prisma: PrismaClient;
  token: string;
}

export async function iniciar(): Promise<Contexto> {
  const prisma = criarPrismaParaScript();
  await limparBanco(prisma);
  await salvarUsuario(prisma, USUARIO);
  const app = await buildApp({ prisma, logger: false });
  await app.ready();
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { email: USUARIO.email, senha: USUARIO.senha },
  });
  return { app, prisma, token: login.json().token };
}

export async function encerrar(ctx: Contexto): Promise<void> {
  await ctx.app.close();
  await ctx.prisma.$disconnect();
}

/** Apaga os dados das tabelas de negócio (banco de teste descartável). */
export async function limparBanco(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "Peca", "Bolsa", "Fornecedora", "Setor", "User" RESTART IDENTITY CASCADE',
  );
}

export function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}
