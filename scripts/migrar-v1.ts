// Migra os dados do banco da v1 (devBrecho-api) para o banco da v2.
//
// Uso:
//   DATABASE_URL_ANTIGA=... DIRECT_URL=... npm run migrar:v1              # simulação: roda tudo e desfaz
//   DATABASE_URL_ANTIGA=... DIRECT_URL=... npm run migrar:v1 -- --gravar  # grava de verdade
//   Opcional: --com-usuarios traz também os usuários da v1 (mesmo hash bcrypt).
//
// O banco antigo é lido numa transação somente leitura. No banco novo, tudo acontece
// numa transação só: se qualquer conferência falhar, nada é gravado.
//
// Regras de conversão (v1 -> v2):
// - IDs de setor, fornecedora, bolsa e peça são mantidos; as sequences são ajustadas.
// - Textos levam trim; telefone e observações vazios viram null.
// - status: statusDevolvida -> DEVOLVIDA, statusDoada -> DOADA, senão ATIVA.
// - arquivadaEm: se isArchived, usa updatedAt (ou dataDeEntrada, se nulo).
// - dataEntrada: dia de dataDeEntrada (gravada em UTC) no fuso America/Sao_Paulo.
// - dataMensagem: a v1 grava só o dia, à meia-noite UTC; vale o dia como está.
//   Datas antes de 2000 (lixo "1969-12-31" de data vazia) viram null.
// - A tabela BolsaBackup da v1 é ignorada (só tem cópias de bolsas que já existem).
import { parseArgs } from "node:util";
import pg from "pg";

const { values } = parseArgs({
  options: { gravar: { type: "boolean", default: false }, "com-usuarios": { type: "boolean", default: false } },
});

const urlAntiga = process.env.DATABASE_URL_ANTIGA;
const urlNova = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!urlAntiga || !urlNova) {
  console.error("Defina DATABASE_URL_ANTIGA e DIRECT_URL (ou DATABASE_URL) do banco novo.");
  process.exit(1);
}

const antigo = new pg.Client({ connectionString: urlAntiga });
const novo = new pg.Client({ connectionString: urlNova });

type Linha = Record<string, unknown>;
const col = <T>(linhas: Linha[], k: string) => linhas.map((l) => l[k] as T);

async function lerAntigo() {
  await antigo.query("BEGIN TRANSACTION READ ONLY");
  const setores = await antigo.query(`select "setorId" id, trim(nome) nome from "Setor" order by 1`);
  const fornecedoras = await antigo.query(`
    select "fornecedoraId" id, trim(codigo) codigo, trim(nome) nome, nullif(trim(telefone), '') telefone
    from "Fornecedora" order by 1`);
  const bolsas = await antigo.query(`
    select "bolsaId" id, "fornecedoraId" fornecedora_id, "setorId" setor_id,
      to_char((("dataDeEntrada" at time zone 'UTC') at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') data_entrada,
      case when "dataMensagem" < '2000-01-01' then null else to_char("dataMensagem"::date, 'YYYY-MM-DD') end data_mensagem,
      "quantidadeDePecasSemCadastro" qtd,
      nullif(trim(observacoes), '') observacoes,
      case when "statusDevolvida" then 'DEVOLVIDA' when "statusDoada" then 'DOADA' else 'ATIVA' end status,
      case when "isArchived" then to_char(coalesce("updatedAt", "dataDeEntrada"), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end arquivada_em,
      to_char("dataDeEntrada", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') criado,
      to_char(coalesce("updatedAt", "dataDeEntrada"), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') atualizado
    from "Bolsa" order by 1`);
  const pecas = await antigo.query(
    `select "pecaCadastradaId" id, trim("codigoDaPeca") codigo, "bolsaId" bolsa_id from "PecaCadastrada" order by 1`,
  );
  const usuarios = values["com-usuarios"]
    ? await antigo.query(`
        select "userId" id, trim("firstName" || ' ' || "lastName") nome, lower(trim(email)) email, "passwordHash" hash
        from "User" where "deletedAt" is null order by "createdAt"`)
    : { rows: [] as Linha[] };
  await antigo.query("COMMIT");
  return {
    setores: setores.rows,
    fornecedoras: fornecedoras.rows,
    bolsas: bolsas.rows,
    pecas: pecas.rows,
    usuarios: usuarios.rows,
  };
}

async function contar(tabela: string): Promise<number> {
  const r = await novo.query(`select count(*)::int n from "${tabela}"`);
  return r.rows[0].n;
}

let novoConectado = false;

async function main() {
  await antigo.connect();
  await novo.connect();
  novoConectado = true;
  const dados = await lerAntigo();
  console.log(
    `Lido da v1: ${dados.setores.length} setores, ${dados.fornecedoras.length} fornecedoras, ` +
      `${dados.bolsas.length} bolsas, ${dados.pecas.length} peças, ${dados.usuarios.length} usuários.`,
  );

  await novo.query("BEGIN");
  for (const t of ["Setor", "Fornecedora", "Bolsa", "Peca"]) {
    if ((await contar(t)) > 0) throw new Error(`O banco novo já tem dados em "${t}". Abortei sem gravar nada.`);
  }

  const { setores, fornecedoras, bolsas, pecas, usuarios } = dados;
  await novo.query(`insert into "Setor"(id, nome) select * from unnest($1::int[], $2::text[])`, [
    col(setores, "id"),
    col(setores, "nome"),
  ]);
  await novo.query(
    `insert into "Fornecedora"(id, codigo, nome, telefone) select * from unnest($1::int[], $2::text[], $3::text[], $4::text[])`,
    [col(fornecedoras, "id"), col(fornecedoras, "codigo"), col(fornecedoras, "nome"), col(fornecedoras, "telefone")],
  );
  await novo.query(
    `insert into "Bolsa"(id, "fornecedoraId", "setorId", "dataEntrada", "dataMensagem", "quantidadeSemCadastro",
       observacoes, status, "arquivadaEm", "createdAt", "updatedAt")
     select id, f, s, de::date, dm::date, q, o, st::"BolsaStatus", ae::timestamptz, c::timestamptz, u::timestamptz
     from unnest($1::int[], $2::int[], $3::int[], $4::text[], $5::text[], $6::int[], $7::text[], $8::text[],
                 $9::text[], $10::text[], $11::text[]) as x(id, f, s, de, dm, q, o, st, ae, c, u)`,
    [
      col(bolsas, "id"),
      col(bolsas, "fornecedora_id"),
      col(bolsas, "setor_id"),
      col(bolsas, "data_entrada"),
      col(bolsas, "data_mensagem"),
      col(bolsas, "qtd"),
      col(bolsas, "observacoes"),
      col(bolsas, "status"),
      col(bolsas, "arquivada_em"),
      col(bolsas, "criado"),
      col(bolsas, "atualizado"),
    ],
  );
  await novo.query(`insert into "Peca"(id, codigo, "bolsaId") select * from unnest($1::int[], $2::text[], $3::int[])`, [
    col(pecas, "id"),
    col(pecas, "codigo"),
    col(pecas, "bolsa_id"),
  ]);

  let usuariosNovos = 0;
  for (const u of usuarios) {
    const r = await novo.query(
      `insert into "User"(id, nome, email, "passwordHash", "updatedAt") values ($1::uuid, $2, $3, $4, now())
       on conflict (email) do nothing`,
      [u.id, u.nome, u.email, u.hash],
    );
    usuariosNovos += r.rowCount ?? 0;
    if (!r.rowCount) console.log(`Usuário ${u.email} já existe na v2: mantido o da v2.`);
  }

  for (const t of ["Setor", "Fornecedora", "Bolsa", "Peca"]) {
    await novo.query(
      `select setval(pg_get_serial_sequence('"${t}"', 'id'), coalesce((select max(id) from "${t}"), 1))`,
    );
  }

  // Conferência: contagens e totais batem com a v1.
  const esperado: Record<string, number> = {
    Setor: setores.length,
    Fornecedora: fornecedoras.length,
    Bolsa: bolsas.length,
    Peca: pecas.length,
  };
  for (const [t, n] of Object.entries(esperado)) {
    const obtido = await contar(t);
    if (obtido !== n) throw new Error(`Conferência falhou em "${t}": esperado ${n}, gravado ${obtido}.`);
  }
  const porStatus = await novo.query(
    `select status::text, ("arquivadaEm" is not null) arquivada, count(*)::int n from "Bolsa" group by 1, 2 order by 3 desc`,
  );
  const semCad = await novo.query(`select coalesce(sum("quantidadeSemCadastro"), 0)::int n from "Bolsa"`);
  const semCadV1 = bolsas.reduce((s, b) => s + Number(b.qtd), 0);
  if (semCad.rows[0].n !== semCadV1) throw new Error("Conferência falhou na soma de peças sem cadastro.");

  console.log("Conferência ok: contagens e soma de peças sem cadastro batem com a v1.");
  console.log(`Usuários trazidos: ${usuariosNovos}.`);
  console.log("Bolsas por status:");
  for (const r of porStatus.rows) console.log(`  ${r.status}${r.arquivada ? " (arquivada)" : ""}: ${r.n}`);
  const nulas = bolsas.filter((b) => b.data_mensagem === null).length;
  console.log(`Bolsas sem data de mensagem: ${nulas}.`);

  if (values.gravar) {
    await novo.query("COMMIT");
    console.log("GRAVADO no banco novo.");
  } else {
    await novo.query("ROLLBACK");
    console.log("Simulação: nada foi gravado. Rode com --gravar para valer.");
  }
}

try {
  await main();
} catch (erro) {
  if (novoConectado) await novo.query("ROLLBACK").catch(() => {});
  console.error(erro instanceof Error ? erro.message : erro);
  process.exitCode = 1;
} finally {
  await antigo.end().catch(() => {});
  await novo.end().catch(() => {});
}
