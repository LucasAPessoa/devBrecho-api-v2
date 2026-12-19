import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { emailSchema, gerarHash, novaSenhaSchema } from "./senha.js";

export const novoUsuarioSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome."),
  email: emailSchema,
  senha: novaSenhaSchema,
});

export type NovoUsuario = z.input<typeof novoUsuarioSchema>;

/** Cria o usuário. Com `sobrescrever`, atualiza nome e senha se o e-mail já existir. */
export async function salvarUsuario(
  prisma: PrismaClient,
  dados: NovoUsuario,
  { sobrescrever = false } = {},
): Promise<{ id: string; email: string; criado: boolean }> {
  const { nome, email, senha } = novoUsuarioSchema.parse(dados);
  const existente = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existente && !sobrescrever) {
    return { id: existente.id, email, criado: false };
  }
  const passwordHash = await gerarHash(senha);
  const user = await prisma.user.upsert({
    where: { email },
    update: { nome, passwordHash },
    create: { nome, email, passwordHash },
    select: { id: true, email: true },
  });
  return { ...user, criado: !existente };
}

/** Incrementa tokenVersion: todos os tokens já emitidos para o usuário passam a dar 401. Retorna false se o e-mail não existir. */
export async function revogarSessoes(prisma: PrismaClient, email: string): Promise<boolean> {
  const r = await prisma.user.updateMany({
    where: { email: email.trim().toLowerCase() },
    data: { tokenVersion: { increment: 1 } },
  });
  return r.count > 0;
}
