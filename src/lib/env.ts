import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL não definida"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET precisa ter pelo menos 32 caracteres"),
  CORS_ORIGINS: z.string().default(""),
  PORT: z.coerce.number().int().positive().default(3333),
});

export type Env = z.infer<typeof envSchema>;

let cache: Env | undefined;

/** Lê e valida as variáveis de ambiente uma vez. Lança erro claro se faltar algo. */
export function getEnv(): Env {
  if (!cache) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      const problemas = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Variáveis de ambiente inválidas: ${problemas}`);
    }
    cache = parsed.data;
  }
  return cache;
}

/**
 * Lista de origens permitidas a partir de CORS_ORIGINS ("https://a.com,https://b.com").
 * Um "*" vale por um trecho de letras minúsculas, dígitos e hífens (sem ponto), para liberar
 * os previews da Vercel: "https://meu-front-*-meu-time.vercel.app".
 */
export function parseCorsOrigins(valor: string): (string | RegExp)[] {
  return valor
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => o.length > 0)
    .map((o) => {
      if (!o.includes("*")) return o;
      const partes = o.split("*").map((p) => p.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"));
      return new RegExp(`^${partes.join("[a-z0-9-]+")}$`);
    });
}

/** Só para testes: força reler as variáveis na próxima chamada. */
export function limparCacheEnv(): void {
  cache = undefined;
}
