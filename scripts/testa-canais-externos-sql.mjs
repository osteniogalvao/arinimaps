import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import pg from "pg";

const teste = process.env.ARINI_TESTE_CARTEIRA_DB;
test("Entrada por caixa respeita setor, bloqueio, duplicação concorrente e reabertura", { skip: !teste }, async () => {
  const url = new URL(teste);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  const server = new pg.Client({connectionString: url.href});
  await server.connect();
  const nome = "arini_test_" + randomUUID().replaceAll("-", "");
  await server.query("create database " + nome);
  url.pathname = "/" + nome;
  const db = new pg.Pool({connectionString:url.href});
  const q = (sql, values) => db.query(sql, values);
  try {
    for (const role of ["anon","authenticated","service_role"]) {
      if (!(await q("select from pg_roles where rolname=$1",[role])).rowCount) await q("create role " + role);
    }
    await q(`create function setores_da_matriz() returns text[] language sql immutable as $$ select array['diretoria','locacao','comercial','suporte']; $$;
      create table atendimento_conversas (id uuid primary key default gen_random_uuid(),telefone text unique,canal text,nome text,setor text,status text,
        nao_lidas int,ultima_entrada_em timestamptz,ultima_mensagem_em timestamptz,ultimo_texto text,resolvida_em timestamptz);
      create table whatsapp_mensagens (id uuid primary key default gen_random_uuid(),wa_id text unique,telefone text,direcao text,tipo text,texto text,canal text,recebida_em timestamptz,conversa_id uuid references atendimento_conversas);
      create table atendimento_bloqueados(telefone text primary key);`);
    const migration = readFileSync(new URL("../supabase/migrations/0208_canais_externos_atendimento.sql",import.meta.url),"utf8");
    await q(migration);
    await q(migration);
    assert.equal((await q("select id from atendimento_canais_externos")).rowCount, 0);
    const ro = (await q("select has_table_privilege('authenticated','atendimento_contatos_externos','select') as leitura, has_function_privilege('anon','fn_entrada_canal_externo(uuid,text,text,text,text,text,timestamptz)','execute') as grava")).rows[0];
    assert.deepEqual(ro,{leitura:false,grava:false});
    const c1=randomUUID(), c2=randomUUID(), c3=randomUUID();
    await q("insert into atendimento_canais_externos(id,tipo,nome,setor,ativo) values ($1,'api','Primeira','comercial',true),($2,'api','Segunda','suporte',true),($3,'sms','Pausada','locacao',false)",[c1,c2,c3]);
    const entrar=async (canal, evento, destinatario="contato-fixture", msg="Mensagem sintética", tipo="api") =>
      (await q("select fn_entrada_canal_externo($1,$2,$3,$4,'Exemplo',$5,null) v",[canal,tipo,destinatario,evento,msg])).rows[0].v;
    const {conversation_id:first} = await entrar(c1,"primeiro");
    const corrida = await Promise.all([entrar(c1,"mesmo"),entrar(c1,"mesmo")]);
    assert.deepEqual(corrida.map(r=>r.duplicate).sort(),[false,true]);
    assert.ok(corrida.every(r=>r.conversation_id===first));
    await assert.rejects(entrar(c1,"mesmo","outro"),e=>e.code==="22023");
    await assert.rejects(entrar(c1,"mesmo","contato-fixture","Conteúdo divergente"),e=>e.code==="22023");
    await assert.rejects(entrar(c3,"primeiro","+555555555555","Sintética","sms"),e=>e.code==="42501");
    const {conversation_id:second}=await entrar(c2,"primeiro");
    assert.notEqual(first,second);
    const contatos=(await q("select telefone,setor,nao_lidas from atendimento_conversas where id in ($1,$2) order by setor",[first,second])).rows;
    assert.deepEqual(contatos.map(c=>[c.setor,c.nao_lidas]),[["comercial",2],["suporte",1]]);
    assert.notEqual(contatos[0].telefone,contatos[1].telefone);
    assert.ok(contatos.every(c=>c.telefone.length<=80&&c.telefone.startsWith("api:")));
    await q("update atendimento_conversas set setor='locacao',status='resolvida',resolvida_em=now() where id=$1",[first]);
    await entrar(c1,"terceira");
    assert.deepEqual((await q("select setor,status,resolvida_em from atendimento_conversas where id=$1",[first])).rows[0],{setor:"locacao",status:"aberta",resolvida_em:null});
    await q("insert into atendimento_bloqueados values($1)",[contatos[0].telefone]);
    assert.deepEqual(await entrar(c1,"bloqueada"),{bloqueado:true});
    assert.equal((await q("select id from whatsapp_mensagens")).rowCount,4);
  } finally {
    await db.end();
    try { await server.query("drop database " + nome + " with(force)"); } finally { await server.end(); }
  }
});
