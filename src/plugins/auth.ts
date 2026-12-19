import type { FastifyRequest } from "fastify";
import jwt from "jsonwebtoken";
import type { PrismaClient } from "../generated/prisma/client.js";
import { getEnv } from "../lib/env.js";
import { naoAutorizado } from "../lib/errors.js";

export const JWT_ALGORITMO = "HS256" as const;

declare module "fastify" {
  interface FastifyRequest {
    userId?: string;
  }
}

export interface ClaimsSessao {
  userId: string;
  ver: number;
}

/**
 * Login salvo, sem expiração: o JWT não tem `exp`. Para derrubar as sessões de um usuário,
 * incremente User.tokenVersion (`npm run user:revogar`). Trocar JWT_SECRET derruba as de todos.
 */
export function assinarToken(userId: string, tokenVersion: number): string {
  return jwt.sign({ ver: tokenVersion }, getEnv().JWT_SECRET, {
    algorithm: JWT_ALGORITMO,
    subject: userId,
  });
}

/** Verifica assinatura e algoritmo (e `exp`, se vier). Retorna `sub` e `ver` ou lança 401. */
export function verificarToken(token: string): ClaimsSessao {
  try {
    const payload = jwt.verify(token, getEnv().JWT_SECRET, { algorithms: [JWT_ALGORITMO] });
    if (
      typeof payload === "string" ||
      typeof payload.sub !== "string" ||
      payload.sub.length === 0 ||
      !Number.isInteger(payload.ver)
    ) {
      throw naoAutorizado();
    }
    return { userId: payload.sub, ver: payload.ver as number };
  } catch {
    throw naoAutorizado();
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cria o onRequest das rotas privadas: exige "Authorization: Bearer <jwt>" válido
 * e um usuário existente cujo tokenVersion bate com a claim `ver`.
 */
export function criarExigirAutenticacao(prisma: PrismaClient) {
  return async function exigirAutenticacao(req: FastifyRequest): Promise<void> {
    const header = req.headers.authorization;
    const match = header?.match(/^Bearer\s+(\S+)$/);
    if (!match?.[1]) {
      throw naoAutorizado("Faça login para continuar.");
    }
    const { userId, ver } = verificarToken(match[1]);
    // id é UUID no banco: um sub fora do formato faria o Postgres lançar erro de cast.
    if (!UUID.test(userId)) throw naoAutorizado();
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { tokenVersion: true } });
    if (!user || user.tokenVersion !== ver) throw naoAutorizado();
    req.userId = userId;
  };
}

/** userId do request autenticado (só use em rotas privadas). */
export function usuarioAtual(req: FastifyRequest): string {
  if (!req.userId) throw naoAutorizado();
  return req.userId;
}
