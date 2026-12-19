import type { BolsaStatus } from "../../generated/prisma/enums.js";
import { calcularPrazo, deDataDb, type SituacaoPrazo } from "../../lib/datas.js";

/** include padrão para montar o shape `Bolsa` do contrato. */
export const bolsaInclude = {
  fornecedora: { select: { id: true, codigo: true, nome: true, telefone: true } },
  setor: { select: { id: true, nome: true } },
  pecas: { select: { codigo: true }, orderBy: { id: "asc" } },
} as const;

export interface BolsaDb {
  id: number;
  dataEntrada: Date;
  dataMensagem: Date | null;
  quantidadeSemCadastro: number;
  observacoes: string | null;
  status: BolsaStatus;
  arquivadaEm: Date | null;
  createdAt: Date;
  updatedAt: Date;
  fornecedora: { id: number; codigo: string; nome: string; telefone: string | null };
  setor: { id: number; nome: string };
  pecas: { codigo: string }[];
}

export interface BolsaDto {
  id: number;
  fornecedora: { id: number; codigo: string; nome: string; telefone: string | null };
  setor: { id: number; nome: string };
  dataEntrada: string;
  dataMensagem: string | null;
  prazo: string | null;
  diasParaPrazo: number | null;
  situacaoPrazo: SituacaoPrazo;
  quantidadeSemCadastro: number;
  pecas: string[];
  totalPecas: number;
  observacoes: string | null;
  status: BolsaStatus;
  arquivadaEm: string | null;
  createdAt: string;
  updatedAt: string;
}

export function paraBolsaDto(b: BolsaDb, agora: Date = new Date()): BolsaDto {
  const dataMensagem = b.dataMensagem ? deDataDb(b.dataMensagem) : null;
  const pecas = b.pecas.map((p) => p.codigo);
  return {
    id: b.id,
    fornecedora: b.fornecedora,
    setor: b.setor,
    dataEntrada: deDataDb(b.dataEntrada),
    dataMensagem,
    ...calcularPrazo(dataMensagem, agora),
    quantidadeSemCadastro: b.quantidadeSemCadastro,
    pecas,
    totalPecas: pecas.length + b.quantidadeSemCadastro,
    observacoes: b.observacoes,
    status: b.status,
    arquivadaEm: b.arquivadaEm ? b.arquivadaEm.toISOString() : null,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

/** Ordena por prazo ascendente, com as sem prazo no fim (desempate por id). */
export function ordenarPorPrazo(bolsas: BolsaDto[]): BolsaDto[] {
  return [...bolsas].sort((a, b) => {
    if (a.prazo === b.prazo) return a.id - b.id;
    if (a.prazo === null) return 1;
    if (b.prazo === null) return -1;
    return a.prazo < b.prazo ? -1 : 1;
  });
}
