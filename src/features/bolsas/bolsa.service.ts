import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { hojeNegocio, paraDataDb } from "../../lib/datas.js";
import { conflito, invalido, naoEncontrado } from "../../lib/errors.js";
import { type BolsaDto, bolsaInclude, ordenarPorPrazo, paraBolsaDto } from "./bolsa.mapper.js";
import type { BolsaCreate, BolsaQuery, BolsaUpdate } from "./bolsa.schema.js";

type Tx = Prisma.TransactionClient;

const MSG_SETOR_DESATIVADO = "Esse setor está desativado. Escolha outro setor.";
const MSG_JA_TEM_ATIVA = "Essa fornecedora já tem uma bolsa ativa. Arquive a bolsa atual antes de abrir outra.";

function semDuplicadas(pecas: string[]): string[] {
  const vistos = new Set<string>();
  const repetidas = new Set<string>();
  for (const p of pecas) {
    if (vistos.has(p)) repetidas.add(p);
    vistos.add(p);
  }
  if (repetidas.size > 0) {
    throw invalido(`Peça repetida na lista: ${[...repetidas].join(", ")}.`, { pecasRepetidas: [...repetidas] });
  }
  return [...vistos];
}

/** Erro de unicidade do Prisma (P2002). */
function ehUnicidade(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export class BolsaService {
  constructor(private readonly prisma: PrismaClient) {}

  async listar(query: BolsaQuery, agora = new Date()): Promise<BolsaDto[]> {
    const where: Prisma.BolsaWhereInput = {
      arquivadaEm: query.arquivadas === "true" ? { not: null } : null,
    };
    if (query.status) where.status = query.status;
    if (query.setorId) where.setorId = query.setorId;
    if (query.busca) {
      const busca = { contains: query.busca, mode: "insensitive" as const };
      where.OR = [
        { fornecedora: { nome: busca } },
        { fornecedora: { codigo: busca } },
        { fornecedora: { telefone: busca } },
        { pecas: { some: { codigo: busca } } },
      ];
    }
    const bolsas = await this.prisma.bolsa.findMany({ where, include: bolsaInclude });
    const dtos = bolsas.map((b) => paraBolsaDto(b, agora));
    const filtradas = query.situacao ? dtos.filter((b) => b.situacaoPrazo === query.situacao) : dtos;
    return ordenarPorPrazo(filtradas);
  }

  async buscar(id: number, agora = new Date()): Promise<BolsaDto> {
    const bolsa = await this.prisma.bolsa.findUnique({ where: { id }, include: bolsaInclude });
    if (!bolsa) throw naoEncontrado("Bolsa não encontrada.");
    return paraBolsaDto(bolsa, agora);
  }

  async criar(dados: BolsaCreate): Promise<BolsaDto> {
    const pecas = semDuplicadas(dados.pecas);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        await this.garantirFornecedoraESetor(tx, dados.fornecedoraId, dados.setorId, true);
        await this.garantirSemBolsaAtiva(tx, dados.fornecedoraId);
        await this.garantirPecasLivres(tx, pecas, null);
        const criada = await tx.bolsa.create({
          data: {
            fornecedoraId: dados.fornecedoraId,
            setorId: dados.setorId,
            dataEntrada: paraDataDb(dados.dataEntrada ?? hojeNegocio()),
            dataMensagem: dados.dataMensagem ? paraDataDb(dados.dataMensagem) : null,
            quantidadeSemCadastro: dados.quantidadeSemCadastro,
            observacoes: dados.observacoes || null,
            pecas: { create: pecas.map((codigo) => ({ codigo })) },
          },
          select: { id: true },
        });
        return criada.id;
      });
      return this.buscar(id);
    } catch (error) {
      // Corrida entre duas requisições: o índice único parcial / unicidade de peça barra no banco.
      if (ehUnicidade(error)) {
        throw conflito("Conflito ao salvar: a fornecedora já tem bolsa ativa ou alguma peça já está cadastrada.");
      }
      throw error;
    }
  }

  async atualizar(id: number, dados: BolsaUpdate): Promise<BolsaDto> {
    const pecas = dados.pecas ? semDuplicadas(dados.pecas) : undefined;
    try {
      await this.prisma.$transaction(async (tx) => {
        const atual = await tx.bolsa.findUnique({
          where: { id },
          select: { id: true, fornecedoraId: true, setorId: true, arquivadaEm: true },
        });
        if (!atual) throw naoEncontrado("Bolsa não encontrada.");

        const fornecedoraId = dados.fornecedoraId ?? atual.fornecedoraId;
        const setorId = dados.setorId ?? atual.setorId;
        if (dados.fornecedoraId !== undefined || dados.setorId !== undefined) {
          // Setor desativado só barra quando a bolsa muda para ele; a que já está nele pode ser editada.
          await this.garantirFornecedoraESetor(tx, fornecedoraId, setorId, setorId !== atual.setorId);
        }
        if (fornecedoraId !== atual.fornecedoraId && atual.arquivadaEm === null) {
          await this.garantirSemBolsaAtiva(tx, fornecedoraId, id);
        }

        const data: Prisma.BolsaUncheckedUpdateInput = { fornecedoraId, setorId };
        if (dados.dataEntrada !== undefined) data.dataEntrada = paraDataDb(dados.dataEntrada);
        if (dados.dataMensagem !== undefined) {
          data.dataMensagem = dados.dataMensagem ? paraDataDb(dados.dataMensagem) : null;
        }
        if (dados.quantidadeSemCadastro !== undefined) data.quantidadeSemCadastro = dados.quantidadeSemCadastro;
        if (dados.observacoes !== undefined) data.observacoes = dados.observacoes || null;
        await tx.bolsa.update({ where: { id }, data });

        // `pecas` ausente: não mexe. Presente: substitui a lista (inclusive vazia).
        if (pecas) {
          await this.garantirPecasLivres(tx, pecas, id);
          await tx.peca.deleteMany({ where: { bolsaId: id, codigo: { notIn: pecas } } });
          const existentes = await tx.peca.findMany({ where: { bolsaId: id }, select: { codigo: true } });
          const jaTem = new Set(existentes.map((p) => p.codigo));
          const novas = pecas.filter((codigo) => !jaTem.has(codigo));
          if (novas.length > 0) {
            await tx.peca.createMany({ data: novas.map((codigo) => ({ codigo, bolsaId: id })) });
          }
        }
      });
    } catch (error) {
      if (ehUnicidade(error)) {
        throw conflito("Conflito ao salvar: a fornecedora já tem bolsa ativa ou alguma peça já está cadastrada.");
      }
      throw error;
    }
    return this.buscar(id);
  }

  async mudarStatus(id: number, status: BolsaDto["status"]): Promise<BolsaDto> {
    await this.garantirExiste(id);
    await this.prisma.bolsa.update({ where: { id }, data: { status } });
    return this.buscar(id);
  }

  async arquivar(id: number): Promise<BolsaDto> {
    const bolsa = await this.garantirExiste(id);
    if (bolsa.arquivadaEm === null) {
      await this.prisma.bolsa.update({ where: { id }, data: { arquivadaEm: new Date() } });
    }
    return this.buscar(id);
  }

  async desarquivar(id: number): Promise<BolsaDto> {
    const bolsa = await this.garantirExiste(id);
    if (bolsa.arquivadaEm !== null) {
      try {
        await this.prisma.$transaction(async (tx) => {
          await this.garantirSemBolsaAtiva(tx, bolsa.fornecedoraId, id);
          await tx.bolsa.update({ where: { id }, data: { arquivadaEm: null } });
        });
      } catch (error) {
        if (ehUnicidade(error)) throw conflito(MSG_JA_TEM_ATIVA);
        throw error;
      }
    }
    return this.buscar(id);
  }

  async excluir(id: number): Promise<void> {
    await this.garantirExiste(id);
    // Peças saem junto (onDelete: Cascade).
    await this.prisma.bolsa.delete({ where: { id } });
  }

  private async garantirExiste(id: number) {
    const bolsa = await this.prisma.bolsa.findUnique({
      where: { id },
      select: { id: true, fornecedoraId: true, arquivadaEm: true },
    });
    if (!bolsa) throw naoEncontrado("Bolsa não encontrada.");
    return bolsa;
  }

  private async garantirFornecedoraESetor(tx: Tx, fornecedoraId: number, setorId: number, exigirSetorAtivo: boolean) {
    const [fornecedora, setor] = await Promise.all([
      tx.fornecedora.findUnique({ where: { id: fornecedoraId }, select: { id: true } }),
      tx.setor.findUnique({ where: { id: setorId }, select: { id: true, ativo: true } }),
    ]);
    if (!fornecedora) throw naoEncontrado("Fornecedora não encontrada.");
    if (!setor) throw naoEncontrado("Setor não encontrado.");
    if (exigirSetorAtivo && !setor.ativo) throw conflito(MSG_SETOR_DESATIVADO);
  }

  private async garantirSemBolsaAtiva(tx: Tx, fornecedoraId: number, ignorarId?: number) {
    const ativa = await tx.bolsa.findFirst({
      where: { fornecedoraId, arquivadaEm: null, ...(ignorarId ? { id: { not: ignorarId } } : {}) },
      select: { id: true },
    });
    if (ativa) throw conflito(MSG_JA_TEM_ATIVA, { bolsaAtivaId: ativa.id });
  }

  /** Peça pertence a outra bolsa: 409 com a lista (nunca move em silêncio). */
  private async garantirPecasLivres(tx: Tx, pecas: string[], bolsaId: number | null) {
    if (pecas.length === 0) return;
    const ocupadas = await tx.peca.findMany({
      where: { codigo: { in: pecas }, ...(bolsaId ? { bolsaId: { not: bolsaId } } : {}) },
      select: { codigo: true, bolsaId: true },
    });
    if (ocupadas.length > 0) {
      const codigos = ocupadas.map((p) => p.codigo);
      throw conflito(`Peça já cadastrada em outra bolsa: ${codigos.join(", ")}.`, { pecas: ocupadas });
    }
  }
}
