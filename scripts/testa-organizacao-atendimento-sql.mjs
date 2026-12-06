import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { gravarOrganizacao } from "./importa-organizacao-atendimento.mjs";

const url=process.env.ARINI_TESTE_CARTEIRA_DB;
const local=url&&["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname);
test("equipes, caixas, SLA, atributos e preservação das associações importadas",{skip:!local},async()=>{
  const server=new pg.Client({connectionString:url});await server.connect();
  const nome="arini_test_"+randomUUID().replaceAll("-","");await server.query("create database "+nome);
  const d=new URL(url);d.pathname="/"+nome;
  const db=new pg.Client({connectionString:d.href});await db.connect();
  const q=(s,a=[])=>db.query(s,a),um=async(s,a=[])=> (await q(s,a)).rows[0];
  try{
    for(const role of ["anon","authenticated","service_role"])if(!(await q("select from pg_roles where rolname=$1",[role])).rowCount)await q("create role "+role);
    await q(`create schema auth;create table auth.users(id uuid primary key,email text);
      create table profiles(user_id uuid primary key,role text,ativo boolean default true,setores text[] default '{}',atendimento_recepcao boolean default false);
      create table atendimento_conversas(id uuid primary key,telefone text unique,setor text,responsavel uuid,status text,etiquetas text[],
        ultima_entrada_em timestamptz, created_at timestamptz default now());
      create table whatsapp_mensagens(conversa_id uuid,direcao text,enviado_por uuid,status text,created_at timestamptz);
      create view atendimento_fila_consulta as select * from atendimento_conversas`);
    for(const arquivo of ["0198_administradores_atendimento","0200_filas_atendimento"]){
      const s=readFileSync(new URL("../supabase/migrations/"+arquivo+".sql",import.meta.url),"utf8");await q(s);await q(s);
    }
    const [equipe,caixa,sla,attr,pessoa,perfilAntigo,semMapa,conv]=Array.from({length:8},randomUUID);
    const horas=[{dia_semana:1,aberto:true,abre:"08:00",fecha:"18:00"},{dia_semana:5,aberto:true,abre:"08:00",fecha:"18:00"}];
    const base={descricao:null,ativo:true,fuso:"America/Sao_Paulo",configuracao_origem:{}};
    const dados={politicas:[{id:sla,nome:"Prazo",descricao:null,primeira_resposta_min:30,proxima_resposta_min:15,resolucao_min:60,apenas_horario_comercial:true}],
      filas:[{...base,id:equipe,tipo:"equipe",nome:"Equipe",canal:null,politica_id:null,horarios:[]},{...base,id:caixa,tipo:"caixa",nome:"Caixa",canal:"site",politica_id:sla,horarios:horas}],
      atributos:[{id:attr,chave:"tipo",nome:"Tipo",descricao:null,tipo:"lista",aplica_a:"conversa",opcoes:["A","B"]}],
      membros:[{fila_id:equipe,perfil_antigo:perfilAntigo},{fila_id:caixa,perfil_antigo:semMapa}],
      perfis:[{id:perfilAntigo,email:"qa@example.invalid",ativo:true},{id:semMapa,email:"outro@example.invalid",ativo:true}],
      conversas:[{id_antigo:randomUUID(),telefone:"551100000012",equipe_id:equipe,caixa_id:caixa,atributos_conversa:{},atributos_contato:{}}]};
    await q("insert into auth.users values($1,'QA@example.invalid')",[pessoa]);await q("insert into profiles(user_id,role) values($1,'analista_arini')",[pessoa]);
    await q("insert into atendimento_conversas(id,telefone,status,etiquetas,created_at) values($1,'551100000012','resolvida','{crm-antigo}','2026-12-04 17:50-03')",[conv]);
    const pre=await gravarOrganizacao(db,dados);assert.equal(pre.conversas_historicas_associadas,1);
    assert.equal((await um("select count(*)::int n from atendimento_filas")).n,0);
    const feito=await gravarOrganizacao(db,dados,true);assert.equal(feito.vinculos_sem_identidade,1);
    assert.equal((await um("select fila_equipe_id,fila_caixa_id from atendimento_conversas where id=$1",[conv])).fila_caixa_id,caixa);
    assert.equal((await um("select fn_atendimento_recebe_aviso($1,$2) ok",[pessoa,conv])).ok,true);
    await q("insert into atendimento_permissoes(user_id,papel) values($1,'bloqueado')",[pessoa]);
    assert.equal((await um("select fn_atendimento_recebe_aviso($1,$2) ok",[pessoa,conv])).ok,false);
    await q("update atendimento_conversas set status='aberta' where id=$1",[conv]);
    const prazo=await um("select * from fn_atendimento_sla_fila($1)",[conv]);assert.equal(prazo.primeira_ate.toISOString(),"2026-12-07T11:20:00.000Z");
    assert.equal(prazo.resolucao_ate.toISOString(),"2026-12-07T11:50:00.000Z");
    await q("select fn_atendimento_valor_atributo($1,$2,$3::jsonb)",[conv,attr,'"A"']);
    await assert.rejects(q("select fn_atendimento_valor_atributo($1,$2,$3::jsonb)",[conv,attr,'"C"']),/incompatível/);
    assert.equal((await um("select atributos_conversa->>'tipo' v from atendimento_conversas where id=$1",[conv])).v,"A");
    await q("delete from atendimento_filas_membros where user_id=$1",[pessoa]);await gravarOrganizacao(db,dados,true);
    assert.equal((await um("select count(*)::int n from atendimento_filas_membros")).n,0);
    assert.equal((await um("select has_table_privilege('authenticated','atendimento_conversas_origem','select') ok")).ok,false);
  }finally{await db.end();try{await server.query("drop database "+nome+" with(force)");}finally{await server.end();}}
});
