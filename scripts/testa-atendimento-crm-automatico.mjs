import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

// 0183 (áudios do Carlos, 01/12/2026): autoatendimento no menu e item automático no CRM do setor.
const url = process.env.ARINI_TESTE_CARTEIRA_DB;
const ler = (p) => readFileSync(new URL("../supabase/migrations/" + p, import.meta.url), "utf8");

test("0183: opções de autoatendimento e CRM automático do setor", { skip: !url }, async () => {
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname));
  const servidor = new pg.Client({ connectionString: url }); await servidor.connect();
  const nome = "arini_test_" + randomUUID().replaceAll("-", ""); await servidor.query("create database " + nome);
  const dst = new URL(url); dst.pathname = "/" + nome; const db = new pg.Pool({ connectionString: dst.href });
  const q = (sql, args) => db.query(sql, args), uma = async (sql, args) => (await q(sql, args)).rows[0];
  try {
    for (const role of ["anon", "authenticated", "service_role"]) if (!(await q("select from pg_roles where rolname=$1", [role])).rowCount) await q("create role " + role);
    await q(`create table profiles(user_id uuid primary key,role text,setores text[],ativo boolean default true,atendimento_recepcao boolean default false);
      create table properties(id uuid primary key);create table opportunities(id uuid primary key);
      create table settings(chave text primary key, valor jsonb, updated_at timestamptz);
      create function fn_notificar(uuid,text,text,text,text,text) returns void language sql as $$select$$;
      create function fn_touch_updated_at() returns trigger language plpgsql as $$begin new.updated_at=clock_timestamp();return new;end$$;`);
    await q(ler("0069_central_crm_setores.sql").split("-- modelos iniciais")[0]);
    await q(`create table atendimento_conversas(id uuid primary key default gen_random_uuid(),codigo text default 'AT-QA',telefone text,nome text,setor text,responsavel uuid,
        crm_item_id uuid references crm_itens(id),opportunity_id uuid,ultimo_texto text);
      create table atendimento_eventos(id uuid primary key default gen_random_uuid(),conversa_id uuid references atendimento_conversas(id),acao text,autor uuid,texto text);
      create table atendimento_menu_opcoes(id uuid primary key default gen_random_uuid(),ordem int not null default 0,chave text not null unique,rotulo text not null,
        setor text,responsavel uuid,etiqueta text,confirmacao text,ativo boolean not null default true,acao text not null default 'setor');
      insert into atendimento_menu_opcoes(ordem,chave,rotulo,setor) values (1,'1','Comprar','comercial'),(2,'2','Vender','operacoes'),(3,'0','Atendente',null);
      insert into atendimento_menu_opcoes(ordem,chave,rotulo,acao) values (7,'7','Imóveis à venda','ari');`);
    const migracao = ler("0183_atendimento_autoatendimento_crm.sql");
    await q(migracao); await q(migracao); // idempotente

    const ops = (await q("select chave, acao from atendimento_menu_opcoes order by ordem")).rows;
    assert.deepEqual(ops.filter((o) => ["localizacao", "cotacao"].includes(o.acao)).map((o) => o.chave), ["3", "4"]);
    assert.equal(ops.at(-1).chave, "0", "atendente continua por último");
    await assert.rejects(q("update atendimento_menu_opcoes set acao='outra' where chave='1'"));
    assert.equal((await uma("select valor from settings where chave='atendimento_crm_automatico'")).valor, true);

    const pessoa = randomUUID();
    await q("insert into profiles(user_id,role,setores) values ($1,'analista_arini','{juridico}')", [pessoa]);
    const conversa = async (setor) => (await uma("insert into atendimento_conversas(telefone,setor,nome,ultimo_texto) values ('5534999990000',$1,'Cliente','Preciso da matrícula') returning id", [setor])).id;

    // Comercial fica de fora (leads pelo rodízio)
    assert.equal((await uma("select fn_atendimento_crm_automatico($1) r", [await conversa("comercial")])).r, null);
    assert.equal((await uma("select count(*)::int n from crm_itens")).n, 0);

    // Jurídico: cria o funil "Atendimento" e o item, uma vez só
    const c = await conversa("juridico");
    const r1 = (await uma("select fn_atendimento_crm_automatico($1) r", [c])).r;
    assert.equal(r1.novo, true);
    const r2 = (await uma("select fn_atendimento_crm_automatico($1) r", [c])).r;
    assert.equal(r2.novo, false); assert.equal(r2.id, r1.id);
    const item = await uma("select i.*, p.setor, p.nome funil, e.nome etapa from crm_itens i join crm_pipelines p on p.id=i.pipeline_id join crm_etapas e on e.id=i.etapa_id where i.id=$1", [r1.id]);
    assert.equal(item.setor, "juridico"); assert.equal(item.funil, "Atendimento"); assert.equal(item.etapa, "Novo");
    assert.ok(item.prazo_etapa); assert.equal(item.responsavel, null);
    assert.equal((await uma("select crm_item_id from atendimento_conversas where id=$1", [c])).crm_item_id, r1.id);

    // alguém assume: o item acompanha o responsável
    await q("update atendimento_conversas set responsavel=$2 where id=$1", [c, pessoa]);
    await q("select fn_atendimento_crm_automatico($1)", [c]);
    assert.equal((await uma("select responsavel from crm_itens where id=$1", [r1.id])).responsavel, pessoa);

    // transferida para outro setor: novo item no CRM do novo setor; o antigo fica com o histórico
    await q("update atendimento_conversas set setor='financeiro', responsavel=null where id=$1", [c]);
    const r3 = (await uma("select fn_atendimento_crm_automatico($1) r", [c])).r;
    assert.equal(r3.novo, true); assert.notEqual(r3.id, r1.id);
    assert.equal((await uma("select count(*)::int n from crm_pipelines where nome='Atendimento'")).n, 2);
    assert.equal((await uma("select count(*)::int n from atendimento_eventos where conversa_id=$1 and acao='crm'", [c])).n, 2);

    // só o servidor executa
    assert.equal((await uma("select has_function_privilege('authenticated','fn_atendimento_crm_automatico(uuid)','execute') ok")).ok, false);
  } finally {
    await db.end(); await servidor.query("drop database " + nome + " with (force)"); await servidor.end();
  }
});
