import { z } from "zod";

export const statusSchema = z.enum(["ATIVA", "DEVOLVIDA", "DOADA"], { error: "Status inválido." });
export const situacaoSchema = z.enum(["SEM_MENSAGEM", "NO_PRAZO", "VENCE_EM_BREVE", "VENCIDA"], {
  error: "Situação inválida.",
});

const data = z.iso.date({ error: "Use uma data no formato AAAA-MM-DD." });
const id = z.number({ error: "Informe um id numérico." }).int().positive();
const codigoPeca = z.string().trim().min(1, "Código de peça vazio.").max(60, "Código de peça muito longo.");

export const idParamSchema = z.object({ id: z.coerce.number().int().positive({ error: "Id inválido." }) });

export const bolsaCreateSchema = z.object({
  fornecedoraId: id,
  setorId: id,
  dataEntrada: data.optional(),
  dataMensagem: data.nullable().optional(),
  quantidadeSemCadastro: z
    .number({ error: "Informe a quantidade de peças sem cadastro." })
    .int("Use um número inteiro.")
    .min(0, "A quantidade não pode ser negativa."),
  observacoes: z.string().trim().max(2000, "Observações muito longas.").nullable().optional(),
  pecas: z.array(codigoPeca).max(2000, "Peças demais numa bolsa."),
});

export const bolsaUpdateSchema = bolsaCreateSchema.partial();

export const bolsaStatusSchema = z.object({ status: statusSchema });

export const bolsaQuerySchema = z.object({
  busca: z.string().trim().max(100).optional(),
  status: statusSchema.optional(),
  situacao: situacaoSchema.optional(),
  setorId: z.coerce.number().int().positive().optional(),
  arquivadas: z.enum(["true", "false"]).default("false"),
});

export type BolsaCreate = z.infer<typeof bolsaCreateSchema>;
export type BolsaUpdate = z.infer<typeof bolsaUpdateSchema>;
export type BolsaQuery = z.infer<typeof bolsaQuerySchema>;
