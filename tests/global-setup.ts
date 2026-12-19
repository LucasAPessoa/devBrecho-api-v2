import { execSync } from "node:child_process";

// Aplica as migrations no Postgres descartável antes dos testes (idempotente).
export default function setup() {
  const url = process.env.DATABASE_URL ?? "postgresql://teste:teste@localhost:54329/brecho_teste";
  if (!/@(localhost|127\.0\.0\.1|postgres):/.test(url)) {
    throw new Error("Os testes só rodam contra um Postgres local descartável.");
  }
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
  });
}
