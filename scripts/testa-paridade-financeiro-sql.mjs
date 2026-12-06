// Exercita as tabelas, gatilho de despesa e função do produto em um banco exclusivo de teste.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

const url = process.env.ARINI_TESTE_CARTEIRA_DB;
const migration = (nome) => readFileSync(new URL("../supabase/migrations/" + nome, import.meta.url), "utf8");

test("Despesas antigas: alçadas, tentativas repetidas e concorrência sem duplicar caixa", { skip: !url }, async () => {
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname));
  const servidor = new pg.Client({ connectionString: url });
  await servidor.connect();
  const nome = "arini_test_" + randomUUID().replaceAll("-", "");
  await servidor.query("create database " + nome);
  const alvo = new URL(url); alvo.pathname = "/" + nome;
  const db = new pg.Pool({ connectionString: alvo.href });
  db.on("error", () => {});
  const q = (sql, args) => db.query(sql, args);
  const valor = async (sql, args) => Object.values((await q(sql, args)).rows[0])[0];
  try {
    for (const role of ["anon","authenticated","service_role"]) if (!(await q("select from pg_roles where rolname=$1", [role])).rowCount) await q("create role " + role);
    await q(`create table profiles(user_id uuid primary key, role text, ativo boolean, equipe_acesso text, setores text[]);
      create table settings(chave text primary key, valor jsonb);
      create table audit_log(user_id uuid, acao text, entidade text, entidade_id uuid, dados_depois jsonb);
      create function fn_touch_updated_at() returns trigger language plpgsql as $$begin new.updated_at=clock_timestamp();return new;end$$;
      create sequence property_codigo_seq;`);
    await q(migration("0066_central_financeiro.sql").split("create or replace function trg_comissao_lancamento()")[0]);
    await q(migration("0180_crm_antigo_registros.sql"));
    const sql = migration("0196_conciliar_despesas_crm.sql"); await q(sql); await q(sql);
    for (const role of ["anon","authenticated"]) {
      assert.equal(await valor("select has_function_privilege($1,'conciliar_despesa_antiga(uuid,uuid,text,text)','execute')", [role]), false);
      assert.equal(await valor("select has_function_privilege($1,'proximo_numero_imovel()','execute')", [role]), false);
    }
    for (const role of ["service_role","authenticated","anon"]) assert.equal(await valor("select has_function_privilege($1,'aplicar_conciliacao_despesa_antiga(uuid,uuid,text,text)','execute')", [role]), false);
    assert.equal(await valor("select proximo_numero_imovel()"), "1");
    assert.equal(await valor("select nextval('property_codigo_seq')"), "1");
    assert.equal(await valor("select proximo_numero_imovel()"), "2");
    const pessoa = async (setor, acesso="operador", ativo=true) => {
      const id = randomUUID();
      await q("insert into profiles values ($1,'analista_arini',$2,$3,array[$4::text])", [id,ativo,acesso,setor]); return id;
    };
    const [fin, adm, jur, leitura, inativo] = await Promise.all([
      pessoa("financeiro"), pessoa("administrativo"), pessoa("juridico"), pessoa("financeiro","leitura"), pessoa("financeiro","operador",false)
    ]);
    const origem = async (descricao, status="pendente", valor=150) => {
      const id = randomUUID();
      await q("insert into crm_antigo_registros(tabela,id_antigo,dados) values ('expenses',$1,$2)", [id, { descricao, status, valor, vencimento:"2026-01-01" }]); return id;
    };
    const conciliar = (usuario, id, acao, codigo=null) => q("select conciliar_despesa_antiga($1,$2,$3,$4)", [usuario,id,acao,codigo]);
    const verificarErro = (promessa, code) => assert.rejects(promessa, e => e.code === code);
    const aberta = await origem("Mensalidade sintética");
    for (const u of [jur,leitura,inativo]) await verificarErro(conciliar(u,aberta,"criar"), "42501");
    await Promise.all([conciliar(adm,aberta,"criar"), conciliar(fin,aberta,"criar")]);
    assert.equal(await valor("select count(*) from despesas where status='pendente'"), "1");
    assert.equal(await valor("select count(*) from audit_log"), "1");
    const outra = await origem("Mensalidade sintética");
    await verificarErro(conciliar(fin,outra,"criar"), "22023");
    const codigo = await valor("select codigo from despesas limit 1");
    await verificarErro(conciliar(fin,outra,"vincular",codigo), "23505");
    const paga = await origem("Pagamento sintético", "pago");
    await verificarErro(conciliar(adm,paga,"conferir"), "42501");
    await verificarErro(conciliar(fin,paga,"criar"), "22023");
    await verificarErro(conciliar(fin,paga,"vincular",codigo), "22023");
    await conciliar(fin,paga,"conferir"); await conciliar(fin,paga,"conferir");
    assert.equal(await valor("select count(*) from lancamentos_contabeis"), "0");
    const duplicadas = await Promise.all([origem("Outras duas"),origem("Outras duas")]);
    const corridas = await Promise.allSettled(duplicadas.map(id=>conciliar(fin,id,"criar")));
    assert.equal(corridas.filter(r=>r.status === "fulfilled").length,1);
    const existente = await valor("insert into despesas(descricao,valor) values ('Terceira',175) returning codigo");
    const vinculo = await origem("Terceira","pendente",175);
    await conciliar(fin,vinculo,"vincular",existente); await conciliar(fin,vinculo,"vincular",existente);
    assert.equal(await valor("select count(*) from despesas"), "3");
    assert.equal(await valor("select count(*) from audit_log"), "4");
    const mensal = await origem(null);
    await q("update crm_antigo_registros set dados=dados||$2::jsonb where id_antigo=$1",[mensal,{fornecedor:"Credor sintético",recorrencia:"mensal"}]);
    await q("select aplicar_conciliacao_despesa_antiga(null,$1,'criar',null)",[mensal]);
    assert.equal(await valor("select count(*) from despesas where descricao='Credor sintético' and not recorrente"),"1");
    assert.equal(await valor("select count(*) from audit_log where user_id is null and acao='importacao_despesa_antiga_criar'"),"1");
    assert.equal(await valor("select count(*) from lancamentos_contabeis"), "0");
  } finally {
    await db.end();
    try { await servidor.query("drop database " + nome + " with (force)"); } finally { await servidor.end(); }
  }
});
