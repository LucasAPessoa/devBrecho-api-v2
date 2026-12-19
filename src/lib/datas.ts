/** Regra do prazo: a fornecedora tem PRAZO_DIAS a partir da data da mensagem. */
export const PRAZO_DIAS = 15;
/** Faltando esse número de dias ou menos, a bolsa "vence em breve". */
export const DIAS_ALERTA = 3;
export const FUSO_NEGOCIO = "America/Sao_Paulo";

export type SituacaoPrazo = "SEM_MENSAGEM" | "NO_PRAZO" | "VENCE_EM_BREVE" | "VENCIDA";

const DIA_MS = 86_400_000;
const formatoDia = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO_NEGOCIO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** "Hoje" (YYYY-MM-DD) no fuso America/Sao_Paulo. */
export function hojeNegocio(agora: Date = new Date()): string {
  return formatoDia.format(agora);
}

/** Converte "YYYY-MM-DD" para o Date que o Prisma usa em colunas @db.Date (meia-noite UTC). */
export function paraDataDb(dia: string): Date {
  return new Date(`${dia}T00:00:00.000Z`);
}

/** Converte um Date de coluna @db.Date para "YYYY-MM-DD". */
export function deDataDb(data: Date): string {
  return data.toISOString().slice(0, 10);
}

export function somarDias(dia: string, dias: number): string {
  return deDataDb(new Date(paraDataDb(dia).getTime() + dias * DIA_MS));
}

export function diferencaEmDias(de: string, ate: string): number {
  return Math.round((paraDataDb(ate).getTime() - paraDataDb(de).getTime()) / DIA_MS);
}

export interface InfoPrazo {
  prazo: string | null;
  diasParaPrazo: number | null;
  situacaoPrazo: SituacaoPrazo;
}

export function calcularPrazo(dataMensagem: string | null, agora: Date = new Date()): InfoPrazo {
  if (!dataMensagem) {
    return { prazo: null, diasParaPrazo: null, situacaoPrazo: "SEM_MENSAGEM" };
  }
  const prazo = somarDias(dataMensagem, PRAZO_DIAS);
  const diasParaPrazo = diferencaEmDias(hojeNegocio(agora), prazo);
  let situacaoPrazo: SituacaoPrazo = "NO_PRAZO";
  if (diasParaPrazo < 0) situacaoPrazo = "VENCIDA";
  else if (diasParaPrazo <= DIAS_ALERTA) situacaoPrazo = "VENCE_EM_BREVE";
  return { prazo, diasParaPrazo, situacaoPrazo };
}
