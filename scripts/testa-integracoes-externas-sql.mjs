import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import pg from "pg";

const dsn = process.env.ARINI_TESTE_CARTEIRA_DB;
test("Bot e webhook ficam na caixa, respeitam bloqueio e transferência, e reservam cada entrega uma vez", {skip: !dsn}, async () => {
  const url = new URL(dsn);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  const base = new pg.Client({connectionString:url.href});
  await base.connect();
  const nome = "arini_test_" + randomUUID().replaceAll("-","");
  await base.query("create database " + nome);
  url.pathname = "/" + nome;
  const db = new pg.Client({connectionString:url.href});
  await db.connect();
  const q = (sql, vals) => db.query(sql, vals);
  try {
    for (const role of ["anon","authenticated","service_role"]) {
      if (!(await q("select from pg_roles where rolname=$1",[role])).rowCount) await q("create role " + role);
    }
    await q(`create table atendimento_filas(id uuid primary key);
      create table atendimento_conversas(id uuid primary key,fila_caixa_id uuid references atendimento_filas,status text default 'aberta',responsavel uuid,telefone text,setor text,prioridade text,etiquetas text[],created_at timestamptz default now());
      create table whatsapp_mensagens(id uuid primary key,conversa_id uuid references atendimento_conversas,telefone text,created_at timestamptz default now(),direcao text,status text);
      create table atendimento_bloqueados(telefone text primary key);
      create table atendimento_eventos(conversa_id uuid, acao text,de_setor text,para_setor text,texto text);`);
    await q(readFileSync(new URL("../supabase/migrations/0209_integracoes_externas_atendimento.sql",import.meta.url),"utf8"));
    const [caixa,bot,webhook,conv,fora,ant,m1,m2] = Array.from({length:8},()=>randomUUID());
    await q("insert into atendimento_filas values ($1)",[caixa]);
    await q("insert into atendimento_integracoes_externas(id,tipo,nome,url,caixa_id,eventos,token_hash,segredo_cifrado) values ($1,'bot','Teste','https://bot.example.invalid',$2,'{}','hash','teste'),($3,'webhook','Teste','https://webhook.example.invalid',$2,'{mensagem_criada}',null,'teste')",[bot,caixa,webhook]);
    await q("insert into atendimento_conversas(id,fila_caixa_id,telefone) values ($1,null,'fixture-a'),($2,null,'fixture-b')",[conv,fora]);
    const inserir=(id,c,status,dir="entrada")=>q("insert into whatsapp_mensagens(id,conversa_id,telefone,direcao,status) values($1,$2,'fixture-a',$3,$4)",[id,c,dir,status]);
    await inserir(ant,conv,"sent");
    await q("update atendimento_integracoes_externas set ativa=true,ligada_em=clock_timestamp()");
    await inserir(m1,conv,"sent");
    assert.equal((await q("select from atendimento_entregas_externas")).rowCount,0);
    await q("update atendimento_conversas set fila_caixa_id=$1 where id=$2",[caixa,conv]);
    await q("update whatsapp_mensagens set status='delivered' where id=$1",[m1]);
    assert.equal((await q("select from atendimento_entregas_externas where mensagem_id=$1",[ant])).rowCount,0);
    assert.equal((await q("select from atendimento_entregas_externas where mensagem_id=$1",[m1])).rowCount,2);
    await inserir(m2,conv,"preparando","saida");
    assert.equal((await q("select from atendimento_entregas_externas where mensagem_id=$1",[m2])).rowCount,0);
    await q("update whatsapp_mensagens set status='sent' where id=$1",[m2]);
    assert.equal((await q("select destino_id from atendimento_entregas_externas where mensagem_id=$1",[m2])).rows[0].destino_id,webhook);
    await q("insert into atendimento_bloqueados values('fixture-a')");
    await inserir(randomUUID(),conv,"sent");
    await q("delete from atendimento_bloqueados");
    const acao=(c,op)=>q("select fn_bot_alterar_conversa($1,$2,$3,'{lead}','{}',null) as r",[bot,c,op]);
    await assert.rejects(acao(fora,"etiquetas"),e=>e.code==="42501");
    assert.deepEqual((await acao(conv,"etiquetas")).rows[0].r.etiquetas,["lead"]);
    await acao(conv,"transferir");
    await assert.rejects(acao(conv,"etiquetas"),e=>e.code==="42501");
    await inserir(randomUUID(),conv,"sent");
    assert.equal((await q("select from atendimento_entregas_externas where destino_id=$1",[bot])).rowCount,1);
    assert.equal((await q("select from fn_reservar_entregas_caixa()")).rowCount,4);
    assert.equal((await q("select from fn_reservar_entregas_caixa()")).rowCount,0);
    const {rows:[acl]}=await q("select has_table_privilege('authenticated','atendimento_integracoes_externas','select') leitura,has_function_privilege('anon','fn_reservar_entregas_caixa()','execute') reserva");
    assert.deepEqual(acl,{leitura:false,reserva:false});
  } finally {
    await db.end();
    try {await base.query("drop database "+nome+" with(force)");} finally {await base.end();}
  }
});
