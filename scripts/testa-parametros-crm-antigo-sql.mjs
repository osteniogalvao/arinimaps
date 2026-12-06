import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import pg from "pg";
import {gravarParametros} from "./importa-parametros-crm-antigo.mjs";
const url=process.env.ARINI_TESTE_CARTEIRA_DB;
test("Categoria real classifica só despesas com elo documental e o contador de imóveis oficiais permanece intacto",{skip:!url},async()=>{
  assert.ok(["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname));
  const server=new pg.Client({connectionString:url});await server.connect();
  const n="arini_test_"+randomUUID().replaceAll("-","");await server.query("create database "+n);
  const target=new URL(url);target.pathname="/"+n;const db=new pg.Client({connectionString:target.href});await db.connect();
  const q=(s,a)=>db.query(s,a);
  try {
    for(const r of ["anon","authenticated","service_role"]) if(!(await q("select from pg_roles where rolname=$1",[r])).rowCount)await q("create role "+r);
    await q(`create table _migrations(name text primary key);create sequence property_codigo_seq start 18;
      create table despesas(id uuid primary key);create table lancamentos_contabeis(id uuid primary key);
      create table crm_antigo_registros(tabela text,despesa_id uuid,dados jsonb);`);
    const a=randomUUID(),inativa=randomUUID(),d=randomUUID(),outro=randomUUID();
    await q("insert into despesas values ($1),($2)",[d,outro]);
    await q("insert into crm_antigo_registros values ('expenses',$1,$2)",[d,{categoria_id:a}]);
    const snapshot={categorias:[{id:a,nome:"Exemplo",ativo:true},{id:inativa,nome:"Antiga",ativo:false}],
      sequencias:[{tipo:"venda",categoria:"exemplo",prefixo:"VX",proximo_numero:13}]};
    const aplicado=await gravarParametros(db,snapshot,true);assert.equal(aplicado.despesas_classificadas,1);
    const segunda=await gravarParametros(db,snapshot,true);assert.equal(segunda.despesas_classificadas,0);assert.equal(segunda.imovel_sequencias_antigas.inseridos,0);
    assert.equal((await q("select categoria_id from despesas where id=$1",[d])).rows[0].categoria_id,a);
    assert.equal((await q("select categoria_id from despesas where id=$1",[outro])).rows[0].categoria_id,null);
    await assert.rejects(q("update despesas set categoria_id=$1 where id=$2",[inativa,outro]),e=>e.code==="22023");
    await q("update despesas set categoria_id=$1 where id=$2",[a,outro]);
    assert.equal((await q("select nextval('property_codigo_seq') n")).rows[0].n,"18");
    assert.equal((await q("select from lancamentos_contabeis")).rowCount,0);
    const mudada=structuredClone(snapshot);mudada.sequencias[0].proximo_numero++;await assert.rejects(gravarParametros(db,mudada));
    assert.equal((await q("select proximo_numero from imovel_sequencias_antigas")).rows[0].proximo_numero,13);
  }finally{await db.end();try{await server.query("drop database "+n+" with(force)")}finally{await server.end()}}
});
