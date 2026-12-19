import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { salvarUsuario } from "../src/features/auth/usuarios.js";
import { criarPrismaParaScript } from "../src/lib/prisma.js";

// Uso: npm run user:create -- --email ana@exemplo.com --nome "Ana" [--sobrescrever]
// A senha vem da env SENHA ou é pedida no terminal (sem eco).
const { values } = parseArgs({
  options: {
    email: { type: "string" },
    nome: { type: "string" },
    sobrescrever: { type: "boolean", default: false },
  },
});

if (!values.email || !values.nome) {
  console.error('Uso: npm run user:create -- --email ana@exemplo.com --nome "Ana" [--sobrescrever]');
  process.exit(1);
}

async function perguntarSenha(): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error("Sem terminal interativo: passe a senha pela env SENHA.");
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  // Esconde o que é digitado.
  const saida = rl as unknown as { _writeToOutput: (s: string) => void };
  let mascarar = false;
  const original = saida._writeToOutput.bind(rl);
  saida._writeToOutput = (s: string) => original(mascarar ? "" : s);
  process.stdout.write("Senha: ");
  mascarar = true;
  const senha = await rl.question("");
  mascarar = false;
  rl.close();
  process.stdout.write("\n");
  return senha;
}

const senha = process.env.SENHA ?? (await perguntarSenha());
const prisma = criarPrismaParaScript();
try {
  const r = await salvarUsuario(
    prisma,
    { nome: values.nome, email: values.email, senha },
    { sobrescrever: values.sobrescrever },
  );
  if (r.criado) console.log(`Usuário criado: ${r.email}`);
  else if (values.sobrescrever) console.log(`Usuário atualizado: ${r.email}`);
  else console.log(`Já existe usuário com ${r.email}. Use --sobrescrever para trocar nome e senha.`);
} catch (error) {
  if (error instanceof z.ZodError) {
    console.error(`Dados inválidos: ${error.issues.map((i) => i.message).join(" ")}`);
  } else {
    console.error("Falha ao criar usuário:", error);
  }
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
