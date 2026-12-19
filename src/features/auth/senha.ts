import bcrypt from "bcryptjs";
import { z } from "zod";

export const SENHA_MIN = 8;
const CUSTO_BCRYPT = 12;

/** Regra única de senha para criar usuário (script e seed). O login só exige não vazia. */
export const novaSenhaSchema = z
  .string()
  .min(SENHA_MIN, `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`)
  .max(72, "A senha pode ter no máximo 72 caracteres.");

export const emailSchema = z.email({ error: "Informe um e-mail válido." }).trim().toLowerCase();

export function gerarHash(senha: string): Promise<string> {
  return bcrypt.hash(senha, CUSTO_BCRYPT);
}

export function conferirSenha(senha: string, hash: string): Promise<boolean> {
  return bcrypt.compare(senha, hash);
}

// Hash de referência para gastar o mesmo tempo quando o e-mail não existe (evita enumeração por tempo).
const HASH_FALSO = bcrypt.hashSync("senha-que-nao-existe-em-lugar-nenhum", CUSTO_BCRYPT);
export function gastarTempoDeComparacao(senha: string): Promise<boolean> {
  return bcrypt.compare(senha, HASH_FALSO);
}
