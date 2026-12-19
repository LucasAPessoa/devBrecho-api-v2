export type ErrorCode = "VALIDATION" | "UNAUTHORIZED" | "NOT_FOUND" | "CONFLICT" | "RATE_LIMIT" | "INTERNAL";

const STATUS_POR_CODIGO: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMIT: 429,
  INTERNAL: 500,
};

/** Erro de negócio com código e status HTTP. A mensagem vai para o usuário (pt-BR). */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS_POR_CODIGO[code];
    this.details = details;
  }
}

export const naoEncontrado = (message: string) => new AppError("NOT_FOUND", message);
export const conflito = (message: string, details?: unknown) => new AppError("CONFLICT", message, details);
export const naoAutorizado = (message = "Sessão inválida ou expirada. Entre novamente.") =>
  new AppError("UNAUTHORIZED", message);
export const invalido = (message: string, details?: unknown) => new AppError("VALIDATION", message, details);

export interface ErrorBody {
  error: { code: ErrorCode; message: string; details?: unknown };
}

export function corpoDeErro(code: ErrorCode, message: string, details?: unknown): ErrorBody {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}
