import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { getEnv } from "./env.js";

// Runtime usa DATABASE_URL (pooled no Neon). attachDatabasePool fecha conexões ociosas
// antes da função da Vercel suspender (https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#attachdatabasepool).
let instancia: PrismaClient | undefined;
let pool: Pool | undefined;

export function getPrisma(): PrismaClient {
  if (!instancia) {
    pool = new Pool({ connectionString: getEnv().DATABASE_URL, max: 5 });
    attachDatabasePool(pool);
    instancia = new PrismaClient({ adapter: new PrismaPg(pool) });
  }
  return instancia;
}

export async function desconectarPrisma(): Promise<void> {
  if (instancia) {
    await instancia.$disconnect();
    instancia = undefined;
  }
  if (pool) {
    await pool.end().catch(() => undefined);
    pool = undefined;
  }
}

/** Client avulso para scripts (seed, criar usuário): só precisa de DATABASE_URL. */
export function criarPrismaParaScript(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL não definida.");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
