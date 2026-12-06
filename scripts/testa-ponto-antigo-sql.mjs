import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { abrir, cifrar, gravar, montarSnapshot } from "./importa-ponto-antigo.mjs";

const colab=randomUUID(), operador=randomUUID(), outro=randomUUID();
const antigas=[{id:colab,nome:"Pessoa teste",setor:"recepcao",cargo:null,profile_id:null,ativo:true,carga_horaria_min:480,dias_semana:[1,2,3,4,5]}];
const perfis=[{id:operador,nome:"Operador teste",sector:"financeiro",cargo:null,ativo:true}];
const marca=(origem,colaborador_id)=>({id:randomUUID(),colaborador_id,user_id:operador,tipo:"entrada",registrado_em:"2026-11-30T12:00:00-03:00",origem,observacoes:null,created_at:"2026-11-30T12:00:00-03:00"});
const registros=[marca("terminal",colab),marca("web",null)];
const snapshot=montarSnapshot(antigas,perfis,registros);
test("Cópia autenticada mantém titulares separados e rejeita adulteração e terminal órfão",()=>{
  const chave="chave-temporaria-de-teste";
  const blob=cifrar(snapshot,chave);
  assert.deepEqual(abrir(blob,chave),snapshot);
  assert.equal(blob.includes(Buffer.from("Pessoa teste")),false);
  const corrompido=Buffer.from(blob); corrompido[corrompido.length-1]^=1;
  assert.throws(()=>abrir(corrompido,chave));
  assert.throws(()=>abrir(blob,"chave-de-teste-incorreta"));
  assert.deepEqual(snapshot.marcacoes.map(x=>[x.titular_tipo,x.titular_id]),[["colaborador",colab],["perfil",operador]]);
  assert.throws(()=>montarSnapshot(antigas,perfis,[marca("terminal",null)]));
});
const url=process.env.ARINI_TESTE_CARTEIRA_DB;
test("Importação 0199 transacional, reexecução e recorte de leitura por titular/gestor", {skip:!url},async()=>{
  assert.ok(["127.0.0.1","localhost","[::1]"].includes(new URL(url).hostname));
  const server=new pg.Client({connectionString:url}); await server.connect();
  const nome="arini_test_"+randomUUID().replaceAll("-","");
  await server.query("create database "+nome);
  const alvo=new URL(url); alvo.pathname="/"+nome;
  const db=new pg.Client({connectionString:alvo.href}); await db.connect();
  try {
    for(const role of ["anon","authenticated","service_role"]) if(!(await db.query("select from pg_roles where rolname=$1",[role])).rowCount) await db.query("create role "+role);
    await db.query("create table profiles(user_id uuid primary key,role text,ativo boolean,setores_gestor text[]);create table _migrations(name text primary key);create table ponto_marcacoes(id uuid primary key);");
    const papel=async(role,setor,ativo=true)=>{const id=randomUUID();await db.query("insert into profiles values ($1,$2,$3,$4)",[id,role,ativo,setor]);return id};
    const chefe=await papel("admin_central",[]),gerente=await papel("analista_arini",["recepcao"]), membro=await papel("analista_arini",[]), titular=await papel("analista_arini",[]),inativo=await papel("admin_central",[],false);
    await gravar(db,snapshot,true);
    const segunda=await gravar(db,snapshot,true);
    assert.equal(segunda.ponto_antigo_marcacoes.inseridos,0); assert.equal(segunda.ponto_antigo_marcacoes.conferidos,2);
    const mudada=structuredClone(snapshot); mudada.marcacoes[0].origem="conflitante"; mudada.pessoas.push({...mudada.pessoas[0], id_antigo:outro});
    await assert.rejects(gravar(db,mudada)); assert.equal((await db.query("select from ponto_antigo_pessoas")).rowCount,2);
    assert.equal((await db.query("select from ponto_marcacoes")).rowCount,0);
    await db.query("insert into ponto_antigo_vinculos(titular_tipo,titular_id,user_id,verificado_por) values ('perfil',$1,$2,$3)",[operador,titular,chefe]);
    const lerPessoas=async a=>(await db.query("select tipo,id_antigo from ponto_antigo_pessoas_visiveis($1)",[a])).rows;
    const lerBatidas=async(a,t,id)=>(await db.query("select from ponto_antigo_espelho($1,$2,$3)",[a,t,id])).rowCount;
    assert.equal((await lerPessoas(chefe)).length,2); assert.equal((await lerPessoas(membro)).length,0); assert.equal((await lerPessoas(inativo)).length,0);
    assert.deepEqual(await lerPessoas(gerente),[{tipo:"colaborador",id_antigo:colab}]);
    assert.deepEqual(await lerPessoas(titular),[{tipo:"perfil",id_antigo:operador}]);
    assert.equal(await lerBatidas(gerente,"perfil",operador),0); assert.equal(await lerBatidas(membro,"colaborador",colab),0); assert.equal(await lerBatidas(titular,"perfil",operador),1);
    assert.equal(await lerBatidas(titular,"colaborador",colab),0);
    for(const role of ["anon","authenticated"]) {
      assert.equal((await db.query("select has_function_privilege($1,'ponto_antigo_espelho(uuid,text,uuid)','execute') ok",[role])).rows[0].ok,false);
      assert.equal((await db.query("select has_table_privilege($1,'ponto_antigo_marcacoes','select') ok",[role])).rows[0].ok,false);
    }
  } finally {await db.end();try{await server.query("drop database "+nome+" with (force)")}finally{await server.end()}}
});
