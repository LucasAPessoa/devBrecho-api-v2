import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrations usam a conexão direta (DIRECT_URL, sem pooler). O runtime usa DATABASE_URL (pooled).
// `prisma generate` não precisa de URL, por isso não usamos env() (ele lança erro se faltar a variável).
const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  ...(url ? { datasource: { url } } : {}),
});
