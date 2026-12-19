import "dotenv/config";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./build-app.js";
import { getEnv } from "./lib/env.js";

// Entrypoint detectado pela Vercel (src/server.ts chamando listen):
// https://vercel.com/docs/frameworks/backend/fastify#fastify-entrypoint-detection
// A Vercel só aceita como entrypoint o arquivo que importa "fastify" no próprio texto:
// o import de tipo abaixo existe também para isso (teste em tests/unit/entrypoint.test.ts).
const app: FastifyInstance = await buildApp();

// Sem await no listen: na Vercel o runtime troca http.Server#listen por uma versão
// que só captura o servidor e nunca dispara o "listening". Um await aqui trava o
// import do módulo até o timeout da função (teste em tests/integration/vercel-runtime.test.ts).
app.listen({ port: getEnv().PORT, host: "0.0.0.0" }).catch((error: unknown) => {
  app.log.error(error, "falha ao iniciar o servidor");
  process.exit(1);
});
