import type { FastifyError, FastifyInstance } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { Prisma } from "../generated/prisma/client.js";
import { AppError, corpoDeErro, type ErrorCode } from "../lib/errors.js";

const MENSAGEM_INTERNA = "Algo deu errado no servidor. Tente de novo em instantes.";

function campoDoErro(instancePath: string | undefined, contexto: string | undefined): string {
  const caminho = (instancePath ?? "").replace(/^\//, "").replaceAll("/", ".");
  return caminho || contexto || "corpo";
}

/** Converte erros do Prisma conhecidos em erros de negócio. Retorna null se não reconhecer. */
function traduzirErroPrisma(error: unknown): AppError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  switch (error.code) {
    case "P2002":
      return new AppError("CONFLICT", "Já existe um registro com esse valor.");
    case "P2003":
      return new AppError("CONFLICT", "Esse registro está em uso e não pode ser removido.");
    case "P2025":
      return new AppError("NOT_FOUND", "Registro não encontrado.");
    default:
      return null;
  }
}

function codigoPorStatus(status: number): ErrorCode {
  if (status === 401) return "UNAUTHORIZED";
  if (status === 404) return "NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status === 429) return "RATE_LIMIT";
  return "VALIDATION";
}

export function registrarTratamentoDeErros(app: FastifyInstance): void {
  app.setNotFoundHandler((req, reply) => {
    reply.status(404).send(corpoDeErro("NOT_FOUND", `Rota não encontrada: ${req.method} ${req.url.split("?")[0]}`));
  });

  app.setErrorHandler((error: FastifyError | AppError | Error, req, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send(corpoDeErro(error.code, error.message, error.details));
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map((v) => ({
        campo: campoDoErro(v.instancePath, error.validationContext),
        mensagem: v.message,
      }));
      return reply
        .status(400)
        .send(corpoDeErro("VALIDATION", "Dados inválidos. Confira os campos informados.", details));
    }

    const prisma = traduzirErroPrisma(error);
    if (prisma) {
      return reply.status(prisma.status).send(corpoDeErro(prisma.code, prisma.message));
    }

    const status = "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;

    if (status === 429) {
      return reply
        .status(429)
        .send(corpoDeErro("RATE_LIMIT", "Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo."));
    }

    if (status >= 400 && status < 500) {
      // Erros do próprio Fastify (JSON malformado, content-type, corpo grande demais).
      const code = codigoPorStatus(status);
      const message = code === "VALIDATION" ? "Requisição inválida. Confira os dados enviados." : error.message;
      return reply.status(status).send(corpoDeErro(code, message));
    }

    req.log.error({ err: error }, "erro não tratado");
    return reply.status(500).send(corpoDeErro("INTERNAL", MENSAGEM_INTERNA));
  });
}
