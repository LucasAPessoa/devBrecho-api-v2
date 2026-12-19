import "dotenv/config";
import { parseArgs } from "node:util";
import { revogarSessoes } from "../src/features/auth/usuarios.js";
import { criarPrismaParaScript } from "../src/lib/prisma.js";

// Uso: npm run user:revogar -- --email ana@exemplo.com
// Derruba todas as sessões (todos os aparelhos) do usuário; ele precisa entrar de novo.
const { values } = parseArgs({ options: { email: { type: "string" } } });

if (!values.email) {
  console.error("Uso: npm run user:revogar -- --email ana@exemplo.com");
  process.exit(1);
}

const prisma = criarPrismaParaScript();
try {
  if (await revogarSessoes(prisma, values.email)) {
    console.log(`Sessões revogadas: ${values.email}`);
  } else {
    console.error(`Nenhum usuário com ${values.email}.`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error("Falha ao revogar sessões:", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
