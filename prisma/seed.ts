import "dotenv/config";
import { z } from "zod";
import { salvarUsuario } from "../src/features/auth/usuarios.js";
import { criarPrismaParaScript } from "../src/lib/prisma.js";

// Seed idempotente: cria o admin a partir de SEED_ADMIN_EMAIL / SEED_ADMIN_SENHA. Sem senha no código.
const email = process.env.SEED_ADMIN_EMAIL;
const senha = process.env.SEED_ADMIN_SENHA;
const nome = process.env.SEED_ADMIN_NOME ?? "Administrador";

if (!email || !senha) {
  console.error("Defina SEED_ADMIN_EMAIL e SEED_ADMIN_SENHA para rodar o seed.");
  process.exit(1);
}

const prisma = criarPrismaParaScript();
try {
  const r = await salvarUsuario(prisma, { nome, email, senha });
  console.log(r.criado ? `Admin criado: ${r.email}` : `Admin já existia, nada alterado: ${r.email}`);
} catch (error) {
  if (error instanceof z.ZodError) {
    console.error(`Dados inválidos: ${error.issues.map((i) => i.message).join(" ")}`);
  } else {
    console.error("Falha no seed:", error);
  }
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
