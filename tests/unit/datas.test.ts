import { describe, expect, it } from "vitest";
import { calcularPrazo, deDataDb, hojeNegocio, PRAZO_DIAS, paraDataDb, somarDias } from "../../src/lib/datas.js";

describe("hojeNegocio (America/Sao_Paulo)", () => {
  it("antes da meia-noite em SP ainda é o dia anterior ao UTC", () => {
    // 02:30 UTC de 19/12 = 23:30 de 18/12 em São Paulo (UTC-3).
    expect(hojeNegocio(new Date("2026-12-19T02:30:00Z"))).toBe("2026-12-18");
  });

  it("vira o dia às 03:00 UTC", () => {
    expect(hojeNegocio(new Date("2026-12-19T02:59:59Z"))).toBe("2026-12-18");
    expect(hojeNegocio(new Date("2026-12-19T03:00:00Z"))).toBe("2026-12-19");
  });
});

describe("datas de negócio", () => {
  it("ida e volta YYYY-MM-DD sem fuso", () => {
    expect(deDataDb(paraDataDb("2026-02-28"))).toBe("2026-02-28");
  });

  it("soma dias atravessando mês e ano", () => {
    expect(somarDias("2026-12-20", PRAZO_DIAS)).toBe("2027-01-04");
    expect(somarDias("2028-02-20", 15)).toBe("2028-03-06"); // ano bissexto
  });
});

describe("calcularPrazo", () => {
  const agora = new Date("2026-12-18T15:00:00Z"); // 12:00 em SP, dia 18/12

  it("sem mensagem", () => {
    expect(calcularPrazo(null, agora)).toEqual({ prazo: null, diasParaPrazo: null, situacaoPrazo: "SEM_MENSAGEM" });
  });

  it("prazo = mensagem + 15 dias, no prazo com mais de 3 dias", () => {
    expect(calcularPrazo("2026-12-10", agora)).toEqual({
      prazo: "2026-12-25",
      diasParaPrazo: 7,
      situacaoPrazo: "NO_PRAZO",
    });
  });

  it("vence em breve com 3 dias ou menos, inclusive hoje", () => {
    expect(calcularPrazo("2026-12-06", agora)).toMatchObject({ diasParaPrazo: 3, situacaoPrazo: "VENCE_EM_BREVE" });
    expect(calcularPrazo("2026-12-07", agora).situacaoPrazo).toBe("NO_PRAZO"); // 4 dias
    expect(calcularPrazo("2026-12-03", agora)).toMatchObject({ prazo: "2026-12-18", diasParaPrazo: 0 });
    expect(calcularPrazo("2026-12-03", agora).situacaoPrazo).toBe("VENCE_EM_BREVE");
  });

  it("vencida quando o prazo é antes de hoje", () => {
    expect(calcularPrazo("2026-12-02", agora)).toMatchObject({ diasParaPrazo: -1, situacaoPrazo: "VENCIDA" });
  });

  it("usa o dia de SP na virada: 23:30 em SP ainda não venceu", () => {
    // Prazo 18/12. Às 23:30 de 18/12 em SP (02:30 UTC de 19/12) ainda vence hoje.
    expect(calcularPrazo("2026-12-03", new Date("2026-12-19T02:30:00Z"))).toMatchObject({
      diasParaPrazo: 0,
      situacaoPrazo: "VENCE_EM_BREVE",
    });
    // Às 00:00 de 19/12 em SP (03:00 UTC) já venceu.
    expect(calcularPrazo("2026-12-03", new Date("2026-12-19T03:00:00Z"))).toMatchObject({
      diasParaPrazo: -1,
      situacaoPrazo: "VENCIDA",
    });
  });
});
