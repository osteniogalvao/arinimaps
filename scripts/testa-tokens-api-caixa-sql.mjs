import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import pg from "pg";
const teste=process.env.ARINI_TESTE_CARTEIRA_DB;
test("Token só opera na caixa indicada, com escopo, expiração e revogação auditados",{skip:!teste},async()=>{
  const u=new URL(teste);assert.ok(["localhost","127.0.0.1","[::1]"].includes(u.hostname));
  const server=new pg.Client({connectionString:u.href});await server.connect();
  const nome="arini_test_"+randomUUID().replaceAll("-","");await server.query("create database "+nome);u.pathname="/"+nome;
  const db=new pg.Client({connectionString:u.href});await db.connect();
  const q=(s,a)=>db.query(s,a), item=async(s,a)=>(await q(s,a)).rows[0];
  try {
    for(const r of ["anon","authenticated","service_role"])if(!(await q("select from pg_roles where rolname=$1",[r])).rowCount)await q("create role "+r);
    await q(`create table profiles(user_id uuid primary key,ativo boolean,role text,setores text[],equipe_acesso text);
      create table atendimento_filas(id uuid primary key,tipo text,ativo boolean);
      create table atendimento_conversas(id uuid primary key,codigo text,canal text,status text,fila_caixa_id uuid,nao_lidas integer,resolvida_em timestamptz);
      create table atendimento_eventos(conversa_id uuid,acao text,texto text);create table audit_log(user_id uuid,acao text,entidade text,entidade_id uuid,dados_depois jsonb);`);
    const mig=readFileSync(new URL("../supabase/migrations/0214_tokens_api_caixa.sql",import.meta.url),"utf8");
    await q(mig);await q(mig);
    assert.equal((await q("select * from atendimento_api_tokens")).rowCount,0);
    assert.deepEqual(await item("select has_table_privilege('authenticated','atendimento_api_tokens','select') ler,has_function_privilege('anon','fn_atendimento_api_caixa(text,text,uuid,text,uuid)','execute') operar"),{ler:false,operar:false});
    const chefe=randomUUID(),outro=randomUUID(),caixa=randomUUID(),estranha=randomUUID(),conversa=randomUUID(),alheia=randomUUID();
    await q("insert into profiles values($1,true,'admin_central','{}','operador'),($2,true,'analista_arini','{comercial}','operador')",[chefe,outro]);
    await q("insert into atendimento_filas values($1,'caixa',true),($2,'caixa',true)",[caixa,estranha]);
    await q("insert into atendimento_conversas values($1,'A','api','aberta',$2,1,null),($3,'B','sms','pendente',$4,1,null)",[conversa,caixa,alheia,estranha]);
    const emitir=async(leitura,escrita,criador=chefe,expirado=false)=>{
      const hash=createHash("sha256").update(randomUUID()).digest("hex");
      await q(`insert into atendimento_api_tokens(caixa_id,destinatario,token_hash,prefixo,leitura,escrita,criado_por,criado_em,expira_em)
        values($1,'Sistema sintético',$2,'prefixo',$3,$4,$5,now()-interval '2 days',case when $6 then now()-interval '1 day' else now()+interval '1 day' end)`,[caixa,hash,leitura,escrita,criador,expirado]);return hash;};
    const ler=await emitir(true,false),escrever=await emitir(false,true),vencido=await emitir(true,true,chefe,true);
    await assert.rejects(emitir(true,false,outro),e=>e.code==="42501");
    const usar=async(hash,op,id=null,status=null,apos=null)=>(await item("select fn_atendimento_api_caixa($1,$2,$3,$4,$5) r",[hash,op,id,status,apos])).r;
    const primeira=await usar(ler,"ler");assert.deepEqual(primeira.conversas,[{id:conversa,codigo:"A",canal:"api",status:"aberta"}]);
    await assert.rejects(usar(ler,"ler",alheia),e=>e.code==="P0002");
    await assert.rejects(usar(ler,"situacao",conversa,"resolvida"),e=>e.code==="42501");
    await assert.rejects(usar(escrever,"ler"),e=>e.code==="42501");
    await assert.rejects(usar(escrever,"situacao",alheia,"resolvida"),e=>e.code==="P0002");
    assert.equal((await usar(escrever,"situacao",conversa,"resolvida")).alterada,true);
    assert.equal((await usar(escrever,"situacao",conversa,"resolvida")).alterada,false);
    assert.equal((await q("select from atendimento_eventos")).rowCount,1);
    await assert.rejects(usar(vencido,"ler"),e=>e.code==="28000");
    await q("insert into atendimento_conversas(id,fila_caixa_id,codigo,status,canal) select gen_random_uuid(),$1,'C'||i,'aberta','api' from generate_series(1,105) i",[caixa]);
    const p1=await usar(ler,"ler"),p2=await usar(ler,"ler",null,null,p1.proximo);
    assert.equal(new Set([...p1.conversas,...p2.conversas].map(v=>v.id)).size,106);
    assert.equal(p1.conversas.length,100);assert.equal(p2.proximo,null);
    await q("update atendimento_conversas set fila_caixa_id=$1 where id=$2",[estranha,conversa]);
    await assert.rejects(usar(escrever,"situacao",conversa,"aberta"),e=>e.code==="P0002");
    await q("update atendimento_filas set ativo=false where id=$1",[caixa]);
    await assert.rejects(usar(ler,"ler"),e=>e.code==="28000");
    await q("update atendimento_filas set ativo=true where id=$1",[caixa]);
    await q("update atendimento_api_tokens set revogado_em=now(),revogado_por=$2 where token_hash=$1",[ler,chefe]);
    await assert.rejects(usar(ler,"ler"),e=>e.code==="28000");
    assert.equal((await q("select from audit_log")).rowCount,4);
    assert.ok(!(await q("select from audit_log where dados_depois::text like '%'||$1||'%' ",[ler])).rowCount);
  }finally{await db.end();try{await server.query("drop database "+nome+" with(force)")}finally{await server.end()}}
});
