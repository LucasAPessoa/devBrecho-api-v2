import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";

// Reproduz o que o runtime da Vercel faz com um entrypoint que chama listen()
// (@vercel/node bundling-handler, compileUserCode): troca http.Server#listen por uma
// versão que só captura o servidor, importa o módulo e depois sobe o servidor
// capturado numa porta aleatória. Se o entrypoint fizer `await app.listen()`, o
// import nunca termina e toda requisição estoura o tempo da função.
describe("entrypoint no runtime da Vercel", () => {
  const original = http.Server.prototype.listen;
  let capturado: http.Server | null = null;

  afterAll(async () => {
    http.Server.prototype.listen = original;
    await new Promise((r) => capturado?.close(r) ?? r(undefined));
  });

  it("o import termina, o servidor é capturado e responde", async () => {
    http.Server.prototype.listen = function (this: http.Server) {
      capturado = this;
      http.Server.prototype.listen = original;
      return this;
    } as typeof original;

    const importar = import("../../src/server.js");
    const limite = new Promise((_, rej) => setTimeout(() => rej(new Error("import do entrypoint travou")), 5000));
    await Promise.race([importar, limite]);

    for (let i = 0; i < 20 && !capturado; i++) await new Promise((r) => setTimeout(r, 50));
    expect(capturado).not.toBeNull();

    const servidor = capturado as unknown as http.Server;
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", () => r()));
    const { port } = servidor.address() as AddressInfo;
    const resposta = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(resposta.status).toBe(200);
  });
});
