import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { z } from "zod";
import { authRoutes } from "./features/auth/auth.routes.js";
import { bolsaRoutes } from "./features/bolsas/bolsa.routes.js";
import { dashboardRoutes } from "./features/dashboard/dashboard.routes.js";
import { fornecedoraRoutes } from "./features/fornecedoras/fornecedora.routes.js";
import { healthRoutes } from "./features/health/health.routes.js";
import { prazoRoutes } from "./features/prazos/prazo.routes.js";
import { setorRoutes } from "./features/setores/setor.routes.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { getEnv, parseCorsOrigins } from "./lib/env.js";
import { getPrisma } from "./lib/prisma.js";
import { criarExigirAutenticacao } from "./plugins/auth.js";
import { registrarTratamentoDeErros } from "./plugins/error-handler.js";

// Mensagens de validação do Zod em português.
z.config(z.locales.ptBR());

export interface OpcoesApp {
  prisma?: PrismaClient;
  logger?: boolean;
}

/** Monta a aplicação sem abrir porta (usada pelo server.ts e pelos testes via app.inject). */
export async function buildApp(opcoes: OpcoesApp = {}): Promise<FastifyInstance> {
  const env = getEnv();
  const prisma = opcoes.prisma ?? getPrisma();
  const producao = env.NODE_ENV === "production";

  const app = Fastify({
    logger: opcoes.logger ?? env.NODE_ENV !== "test",
    // Atrás do proxy da Vercel: o IP real vem em X-Forwarded-For (usado pelo rate limit).
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registrarTratamentoDeErros(app);

  // Swagger só fora de produção; em dev a UI precisa de CSP mais solta.
  await app.register(helmet, { contentSecurityPolicy: producao ? undefined : false });

  const origens = parseCorsOrigins(env.CORS_ORIGINS);
  await app.register(cors, {
    origin: origens,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  });

  await app.register(rateLimit, { global: false });

  if (!producao) {
    const { default: swagger } = await import("@fastify/swagger");
    const { default: swaggerUi } = await import("@fastify/swagger-ui");
    await app.register(swagger, {
      openapi: {
        info: { title: "DevBrecho API", version: "2.0.0" },
        components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } },
        security: [{ bearer: [] }],
      },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: "/docs" });
  }

  await app.register(healthRoutes, { prefix: "/api/health", prisma });
  await app.register(authRoutes, { prefix: "/api/auth", prisma });

  await app.register(async (privadas) => {
    privadas.addHook("onRequest", criarExigirAutenticacao(prisma));
    await privadas.register(dashboardRoutes, { prefix: "/api/dashboard", prisma });
    await privadas.register(setorRoutes, { prefix: "/api/setores", prisma });
    await privadas.register(fornecedoraRoutes, { prefix: "/api/fornecedoras", prisma });
    await privadas.register(bolsaRoutes, { prefix: "/api/bolsas", prisma });
    await privadas.register(prazoRoutes, { prefix: "/api/prazos", prisma });
  });

  return app;
}
