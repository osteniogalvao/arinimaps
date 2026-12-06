import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

const dsn=process.env.ARINI_TESTE_CARTEIRA_DB;
test("Menções são individuais e as respostas humanas conciliam filas antigas e novas", {skip:!dsn}, async()=>{
  const url=new URL(dsn);
  assert.ok(["127.0.0.1","localhost","[::1]"].includes(url.hostname));
  const server=new pg.Client({connectionString:url.href});await server.connect();
  const nome="crm_teste_"+randomUUID().replaceAll("-","");
  await server.query("create database "+nome);url.pathname="/"+nome;
  const db=new pg.Client({connectionString:url.href});await db.connect();
  const q=(s,v)=>db.query(s,v);
  try {
    for(const role of ["anon","authenticated","service_role"]){
      if(!(await q("select from pg_roles where rolname=$1",[role])).rowCount)await q("create role "+role);
    }
    await q(`create table atendimento_conversas (id uuid primary key,status text);
      create view atendimento_fila_operacional as select * from atendimento_conversas;
      create table atendimento_conversas_origem (conversa_id uuid);
      create table whatsapp_mensagens (conversa_id uuid,direcao text,enviado_por uuid,status text);
      create table atendimento_eventos (conversa_id uuid);`);
    await q(readFileSync(new URL("../supabase/migrations/0218_filas_mencoes_e_primeira_resposta.sql",import.meta.url),"utf8"));
    const [pessoa,outra,ant,nova,aberta,resolvida]=Array.from({length:6},()=>randomUUID());
    await q("insert into atendimento_conversas values ($1,'aberta'),($2,'aberta'),($3,'aberta'),($4,'resolvida')",[ant,nova,aberta,resolvida]);
    await q("insert into atendimento_conversas_origem values ($1,now())",[ant]);
    await q("insert into whatsapp_mensagens values ($1,'saida',$2,'sent'),($3,'saida',$2,'falha'),($3,'saida',null,'sent')",[nova,pessoa,aberta]);
    await q("insert into atendimento_eventos values($1,$2),($1,$2),($3,$4)",[nova,[pessoa],resolvida,[outra]]);
    assert.deepEqual((await q("select id from atendimento_fila_sem_resposta")).rows,[{id:aberta}]);
    assert.deepEqual((await q("select id from atendimento_fila_mencoes where mencionado=$1",[pessoa])).rows,[{id:nova}]);
    assert.deepEqual((await q("select id from atendimento_fila_mencoes where mencionado=$1",[outra])).rows,[{id:resolvida}]);
    assert.equal((await q("select has_table_privilege('authenticated','atendimento_fila_mencoes','select') as liberada")).rows[0].liberada,false);
  } finally {
    await db.end();
    try{await server.query("drop database "+nome+" with(force)");}finally{await server.end();}
  }
});
