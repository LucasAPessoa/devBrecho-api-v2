import "dotenv/config";
import { buildApp } from "./build-app.js";
import { getEnv } from "./lib/env.js";

// Entrypoint detectado pela Vercel (src/server.ts chamando listen):
// https://vercel.com/docs/frameworks/backend/fastify#fastify-entrypoint-detection
const app = await buildApp();

try {
  await app.listen({ port: getEnv().PORT, host: "0.0.0.0" });
} catch (error) {
  app.log.error(error, "falha ao iniciar o servidor");
  process.exit(1);
}
