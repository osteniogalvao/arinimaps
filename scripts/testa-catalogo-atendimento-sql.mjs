import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { gravarCatalogo, passosAntigos } from "./importa-catalogo-atendimento.mjs";

test("A macro mantém todos os passos, na ordem original, ou é rejeitada",()=>{
  assert.deepEqual(passosAntigos([{tipo:"enviar_mensagem",valor:"Olá"},{tipo:"adicionar_etiqueta",valor:"antiga"},{tipo:"mudar_status",valor:"resolvida"}],new Map([["antiga","atual"]])),[{tipo:"mensagem",texto:"Olá"},{tipo:"etiqueta",texto:"atual"},{tipo:"resolver"}]);
  assert.deepEqual(passosAntigos([{tipo:"adicionar_etiqueta",valor:"Em análise"}],new Map()),[{tipo:"etiqueta",texto:"em-análise"}]);
  assert.throws(()=>passosAntigos([{tipo:"acionar_webhook",valor:"teste"}],new Map()));
});
const url=process.env.ARINI_TESTE_CARTEIRA_DB;
test("Portal respeita publicação e visibilidade; resposta conflitante mantém as duas versões", {skip:!url},async()=>{
  assert.ok(["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname));
  const server=new pg.Client({connectionString:url});await server.connect();
  const name="arini_test_"+randomUUID().replaceAll("-","");await server.query("create database "+name);
  const u=new URL(url);u.pathname="/"+name;const db=new pg.Client({connectionString:u.href});await db.connect();
  const q=(s,a)=>db.query(s,a);
  try {
    for(const role of ["anon","authenticated","service_role"]) if(!(await q("select from pg_roles where rolname=$1",[role])).rowCount) await q("create role "+role);
    await q(`create table _migrations(name text primary key);
      create table kb_artigos(id uuid primary key,slug text unique,titulo text,conteudo text,fonte text,data_referencia date,status text,created_at timestamptz,updated_at timestamptz);
      create table atendimento_macros(id uuid primary key,nome text,passos jsonb,publica boolean,ativo boolean,created_at timestamptz);
      create table atendimento_etiquetas(nome text primary key,cor text,created_at timestamptz);
      create table atendimento_respostas(id uuid primary key,atalho text unique,titulo text,texto text,setor text,created_at timestamptz);`);
    const agora=new Date().toISOString(),portal=randomUUID(),cat=randomUUID(), outro=randomUUID();
    const art=(slug,status,portal_id,category_id)=>({id:randomUUID(),titulo:"Artigo "+slug,slug,portal_id,category_id,status,ordem:0,conteudo:"Conteúdo sintético",resumo:null,created_at:agora,updated_at:agora,published_at:agora});
    const dados={portais:[{id:portal,nome:"Portal",slug:"aberto",descricao:null,ativo:true},{id:outro,nome:"Interno",slug:"fechado",descricao:null,ativo:false}],
      categorias:[{id:cat,portal_id:portal,nome:"Atendimento",slug:"atendimento",descricao:null,ordem:0}],
      artigos:[art("aberto","publicado",portal,cat),art("privado","rascunho",portal,cat),art("sem-portal","publicado",outro,null)],
      respostas:[{id:randomUUID(),atalho:"ola",titulo:"Olá antigo",conteudo:"Texto anterior",created_at:agora}],
      etiquetas:[{id:randomUUID(),nome:"cliente",cor:"#ff0000",created_at:agora}],
      macros:[{id:randomUUID(),nome:"Encerrar",descricao:"Finaliza",visibilidade:"global",acoes:[{tipo:"adicionar_etiqueta",valor:"cliente"},{tipo:"mudar_status",valor:"resolvida"}],created_at:agora}]};
    await q("insert into atendimento_respostas(id,atalho,titulo,texto) values($1,'ola','Olá Brasil','Nativo')",[randomUUID()]);
    const primeiro=await gravarCatalogo(db,dados,true);assert.deepEqual(primeiro.inseridosOuConciliados,{artigo:3,resposta:1,etiqueta:1,macro:1});
    assert.deepEqual((await gravarCatalogo(db,dados,true)).inseridosOuConciliados,{});
    const disponiveis=await q("select titulo from ajuda_portal_artigos_publicados('aberto')");assert.deepEqual(disponiveis.rows,[{titulo:"Artigo aberto"}]);
    assert.equal((await q("select from ajuda_portal_artigos_publicados('fechado')")).rowCount,0);
    assert.equal((await q("select from kb_artigos where status='publicado'")).rowCount,1);
    assert.equal((await q("select from atendimento_respostas where atalho='negocios-ola' and texto='Texto anterior'")).rowCount,1);
    assert.equal((await q("select from atendimento_respostas where atalho='ola' and texto='Nativo'")).rowCount,1);
    for(const role of ["anon","authenticated"]) assert.equal((await q("select has_table_privilege($1,'ajuda_artigos_antigos','select') ok",[role])).rows[0].ok,false);
    await q("update kb_artigos set status='arquivado' where slug='aberto'");
    assert.equal((await q("select from ajuda_portal_artigos_publicados('aberto')")).rowCount,0);
    const incompleto=structuredClone(dados);incompleto.macros.push({...dados.macros[0],id:randomUUID(),visibilidade:"pessoal"});await assert.rejects(gravarCatalogo(db,incompleto));
    assert.equal((await q("select from atendimento_macros")).rowCount,1);
  } finally {await db.end();try{await server.query("drop database "+name+" with(force)")}finally{await server.end()}}
});
