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
    await q(`create table atendimento_atendentes(user_id uuid primary key,disponibilidade text default 'disponivel'); alter table profiles add column nome text;
      create table organizations(id uuid primary key);create table opportunities(id uuid primary key,etapa text,lead_id uuid);
      create table leads(id uuid primary key,origem text); create table crm_antigo_registros(id_antigo uuid,tabela text,dados jsonb);
      create table atendimento_bloqueados(telefone text primary key);
      create table atendimento_eventos(id uuid primary key default gen_random_uuid(),conversa_id uuid,acao text,texto text);
      alter table atendimento_conversas add column codigo text,add column nome text,add column canal text default 'whatsapp',
        add column opportunity_id uuid,add column prioridade text default 'normal' check(prioridade in ('baixa','normal','alta','urgente')),add column perfil_tipo text,add column resolvida_em timestamptz;
      alter table whatsapp_mensagens add column id uuid default gen_random_uuid(),add column texto text;`);
    const relacionamento=readFileSync(new URL("../supabase/migrations/0210_atendimento_relacionamento.sql",import.meta.url),"utf8");
    await q(relacionamento);await q(relacionamento);
    const operacao=readFileSync(new URL("../supabase/migrations/0215_presenca_automacao_avatar.sql",import.meta.url),"utf8");await q(operacao);await q(operacao);
    await q(`alter table auth.users add column email_confirmed_at timestamptz,add column deleted_at timestamptz,add column banned_until timestamptz,add column raw_app_meta_data jsonb default '{}';
      alter table profiles add column equipe_acesso text default 'operador',add column setores_gestor text[];
      create table audit_log(user_id uuid,acao text,entidade text,entidade_id uuid,dados_depois jsonb)`);
    for(const arquivo of ["0199_ponto_historico_arini_negocios","0205_auditoria_imobiliaria","0219_identidades_historicas_e_filiacoes","0223_confirmacao_pessoal_dos_convites"]){
      await q(readFileSync(new URL("../supabase/migrations/"+arquivo+".sql",import.meta.url),"utf8"));
    }
    const diretor=randomUUID();await q("insert into profiles(user_id,role) values($1,'admin_central')",[diretor]);
    const [equipe,caixa,sla,attr,pessoa,perfilAntigo,semMapa,conv]=Array.from({length:8},randomUUID);
    const horas=[{dia_semana:1,aberto:true,abre:"08:00",fecha:"18:00"},{dia_semana:5,aberto:true,abre:"08:00",fecha:"18:00"}];
    const base={descricao:null,ativo:true,fuso:"America/Sao_Paulo",configuracao_origem:{}};
    const dados={politicas:[{id:sla,nome:"Prazo",descricao:null,primeira_resposta_min:30,proxima_resposta_min:15,resolucao_min:60,apenas_horario_comercial:true}],
      filas:[{...base,id:equipe,tipo:"equipe",nome:"Equipe",canal:null,politica_id:null,horarios:[]},{...base,id:caixa,tipo:"caixa",nome:"Caixa",canal:"site",politica_id:sla,horarios:horas}],
      atributos:[{id:attr,chave:"tipo",nome:"Tipo",descricao:null,tipo:"lista",aplica_a:"conversa",opcoes:["A","B"]}],
      membros:[{fila_id:equipe,perfil_antigo:perfilAntigo},{fila_id:caixa,perfil_antigo:semMapa}],
      perfis:[{id:perfilAntigo,nome:"Pessoa QA",email:"qa@example.invalid",ativo:true},{id:semMapa,nome:"Pessoa Dois",email:"outro@example.invalid",ativo:true}],
      conversas:[{id_antigo:randomUUID(),telefone:"551100000012",equipe_id:equipe,caixa_id:caixa,atributos_conversa:{},atributos_contato:{}}]};
    await q("insert into auth.users values($1,'QA@example.invalid')",[pessoa]);await q("insert into profiles(user_id,role) values($1,'analista_arini')",[pessoa]);
    await q("insert into atendimento_conversas(id,telefone,status,etiquetas,created_at) values($1,'551100000012','resolvida','{crm-antigo}','2026-12-04 17:50-03')",[conv]);
    const pre=await gravarOrganizacao(db,dados);assert.equal(pre.conversas_historicas_associadas,1);
    assert.equal((await um("select count(*)::int n from atendimento_filas")).n,0);
    const feito=await gravarOrganizacao(db,dados,true);assert.equal(feito.vinculos_sem_identidade,2);
    assert.equal((await um("select count(*)::int n from atendimento_filas_membros")).n,0);
    const vincular=(ator,origem,mail,tipo="crm")=>q("select public.fn_crm_alterar_identidade($1,$2,$3,'vincular',$4,null) n",[ator,tipo,origem,mail]);
    const retirar=(origem,esperado,tipo="crm")=>q("select public.fn_crm_alterar_identidade($1,$2,$3,'desvincular',null,$4) n",[diretor,tipo,origem,esperado]);
    await assert.rejects(vincular(pessoa,perfilAntigo,"qa@example.invalid"),{code:"42501"});
    await assert.rejects(vincular(diretor,perfilAntigo,"qa@example.invalid"),{code:"P0002"});
    await q("update auth.users set email_confirmed_at=now() where id=$1",[pessoa]);
    await q("update auth.users set raw_app_meta_data=jsonb_build_object('primeiro_acesso',true) where id=$1",[pessoa]);
    await assert.rejects(vincular(diretor,perfilAntigo,"qa@example.invalid"),{code:"P0002"});
    await q("insert into ponto_antigo_pessoas(tipo,id_antigo,nome) values('perfil',$1,'QA')",[perfilAntigo]);
    await assert.rejects(vincular(diretor,perfilAntigo,"qa@example.invalid","perfil"),{code:"P0002"});
    assert.equal((await q("select from crm_identidades_negocios_confirmadas")).rowCount,0);
    assert.equal((await q("select from atendimento_filas_membros")).rowCount,0);
    await q("update auth.users set raw_app_meta_data='{}'::jsonb where id=$1",[pessoa]);
    const outraPessoa=randomUUID();
    await q("insert into auth.users(id,email,email_confirmed_at,banned_until) values($1,'dois@example.invalid',now(),now()+interval '1 day')",[outraPessoa]);
    await q("insert into profiles(user_id,role) values($1,'analista_arini')",[outraPessoa]);
    await assert.rejects(vincular(diretor,semMapa,"dois@example.invalid"),{code:"P0002"});
    await q("update auth.users set banned_until=null where id=$1",[outraPessoa]);
    await q("insert into atendimento_filas_membros(fila_id,user_id) values($1,$2)",[caixa,outraPessoa]);
    assert.equal((await vincular(diretor,semMapa,"dois@example.invalid")).rows[0].n,0);
    assert.equal((await retirar(semMapa,outraPessoa)).rows[0].n,0);
    assert.equal((await q("select from atendimento_filas_membros where fila_id=$1 and user_id=$2",[caixa,outraPessoa])).rowCount,1);
    await q("delete from atendimento_filas_membros where fila_id=$1 and user_id=$2",[caixa,outraPessoa]);
    assert.equal((await vincular(diretor,perfilAntigo,"qa@example.invalid")).rows[0].n,1);
    await assert.rejects(vincular(diretor,semMapa,"qa@example.invalid"),{code:"23505"});
    await assert.rejects(retirar(perfilAntigo,randomUUID()),{code:"P0002"});
    assert.equal((await q("select from crm_identidades_negocios_confirmadas")).rowCount,1);
    assert.equal((await q("select from ponto_antigo_vinculos")).rowCount,0);
    await vincular(diretor,perfilAntigo,"qa@example.invalid","perfil");
    await assert.rejects(vincular(diretor,semMapa,"qa@example.invalid"),{code:"23505"});
    const colaborador=randomUUID();await q("insert into ponto_antigo_pessoas(tipo,id_antigo,perfil_antigo,nome) values('colaborador',$1,$2,'QA')",[colaborador,perfilAntigo]);
    await assert.rejects(vincular(diretor,colaborador,"dois@example.invalid","colaborador"),{code:"23505"});
    assert.equal((await q("select from ponto_antigo_vinculos")).rowCount,1);
    await q("update auth.users set raw_app_meta_data=jsonb_build_object('primeiro_acesso',true) where id=$1",[pessoa]);
    assert.equal((await q("select from crm_identidades_negocios_confirmadas")).rowCount,0);
    assert.equal((await q("select from ponto_antigo_pessoas_visiveis($1)",[pessoa])).rowCount,0);
    await q("update auth.users set raw_app_meta_data='{}'::jsonb where id=$1",[pessoa]);
    assert.equal((await q("select from ponto_antigo_pessoas_visiveis($1)",[pessoa])).rowCount,1);
    await retirar(perfilAntigo,pessoa,"perfil");
    assert.equal((await q("select from ponto_antigo_vinculos")).rowCount,0);
    assert.equal((await retirar(perfilAntigo,pessoa)).rows[0].n,1);
    assert.equal((await vincular(diretor,perfilAntigo,"qa@example.invalid")).rows[0].n,1);
    assert.equal((await gravarOrganizacao(db,dados,true)).atendimento_filas_membros,0);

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
    assert.equal((await um("select estado from crm_filiacoes_negocios where user_id=$1",[pessoa])).estado,"revogada");
    await retirar(perfilAntigo,pessoa);await vincular(diretor,perfilAntigo,"qa@example.invalid");
    assert.equal((await um("select count(*)::int n from atendimento_filas_membros")).n,0);
    assert.equal((await um("select has_function_privilege('authenticated','public.fn_crm_alterar_identidade(uuid,text,uuid,text,text,uuid)','execute') or has_function_privilege('service_role','public.fn_crm_reconciliar_filiacoes(uuid)','execute') p")).p,false);
    assert.ok((await um("select count(*)::int n from audit_log where acao='identidade_historica_vincular'")).n>=2);
    const filtro=[{campo:"canal",operador:"igual",valor:"whatsapp"}];
    assert.equal((await q("select * from fn_atendimento_resultados_segmento($1,$2,1)",[pessoa,JSON.stringify(filtro)])).rowCount,0);
    await q("delete from atendimento_permissoes where user_id=$1",[pessoa]);
    await q("update profiles set atendimento_recepcao=true where user_id=$1",[pessoa]);
    assert.equal((await q("select * from fn_atendimento_resultados_segmento($1,$2,1)",[pessoa,JSON.stringify(filtro)])).rowCount,1);
    const regra=(await um("insert into atendimento_regras(nome,evento,condicoes,acoes)values('QA','mensagem_criada',$1,$2) returning id",[JSON.stringify(filtro),JSON.stringify([{tipo:'etiqueta',valor:'qa'},{tipo:'nota',valor:'synthetic'},{tipo:'mensagem',valor:'retorno sintético'}])])).id;
    await q("insert into whatsapp_mensagens(conversa_id,direcao,texto)values($1,'entrada','QA')",[conv]);
    assert.equal((await um("select count(*)::int n from atendimento_regra_execucoes")).n,0);
    await q("update atendimento_regras set ativo=true where id=$1",[regra]);
    const mensagem=(await um("insert into whatsapp_mensagens(direcao,texto)values('entrada','QA') returning id")).id;
    await q("update whatsapp_mensagens set conversa_id=$2 where id=$1",[mensagem,conv]);
    await q("update whatsapp_mensagens set conversa_id=$2 where id=$1",[mensagem,conv]);
    assert.equal((await um("select count(*)::int n from atendimento_regra_execucoes where resultado='concluida'")).n,1);
    assert.equal((await um("select count(*)::int n from atendimento_eventos where acao='nota'")).n,1);
    const saida=await um("select * from fn_atendimento_reservar_saida_regra()");
    assert.equal(saida.conversa_id,conv);assert.equal((await q("select * from fn_atendimento_reservar_saida_regra()")).rowCount,0);
    await q("insert into whatsapp_mensagens(conversa_id,direcao,texto,automacao_saida_id)values($1,'saida','QA',$2)",[conv,saida.id]);
    assert.equal((await um("select count(*)::int n from atendimento_regra_execucoes")).n,1);
    await q("update atendimento_regras set ativo=false where id=$1",[regra]);
    assert.equal((await um("select fn_atendimento_no_expediente($1,'2026-12-07T12:00Z') ok",[caixa])).ok,true);
    assert.equal((await um("select fn_atendimento_no_expediente($1,'2026-12-07T21:00Z') ok",[caixa])).ok,false);
    assert.equal((await um("select fn_atendimento_no_expediente(null,now()) ok")).ok,null);
    const condNota=[{campo:"interna",operador:"igual",valor:"true"}];
    await q("insert into atendimento_regras(nome,evento,condicoes,acoes,ativo)values('QA Interna','mensagem_criada',$1,$2,true)",[JSON.stringify(condNota),JSON.stringify([{tipo:'nota',valor:'processada'}])]);
    await q("insert into atendimento_eventos(conversa_id,acao,texto)values($1,'nota','qa nota')",[conv]);
    assert.equal((await um("select count(*)::int n from atendimento_eventos where texto='processada'")).n,1);
    assert.equal((await um("select count(*)::int n from atendimento_regra_saidas")).n,1);
    await q("update atendimento_conversas set responsavel=$2,created_at=now()-interval '30 days' where id=$1",[conv,pessoa]);
    await q("insert into atendimento_atendentes(user_id,visto_em)values($1,now())",[pessoa]);
    let ag=await um("select * from fn_atendimento_agentes_ao_vivo($1)",[pessoa]);
    assert.equal(ag.presenca,'disponivel');assert.equal(Number(ag.resolucao_vencida),1);
    await q("update atendimento_atendentes set visto_em=now()-interval '3 minutes' where user_id=$1",[pessoa]);
    assert.equal((await um("select presenca from fn_atendimento_agentes_ao_vivo($1)",[pessoa])).presenca,'offline');
    await q("update profiles set atendimento_recepcao=false where user_id=$1",[pessoa]);
    assert.equal((await q("select * from fn_atendimento_agentes_ao_vivo($1)",[pessoa])).rowCount,0);
    await q("insert into atendimento_satisfacao(conversa_id,agente,token_hash,estado,nota,respondida_em)values($1,$2,'teste','enviada',5,now())",[conv,pessoa]);
    assert.deepEqual((await um("select notas from fn_atendimento_metricas_csat(7)")).notas,[0,0,0,0,1]);
    assert.equal((await um("select has_table_privilege('authenticated','atendimento_satisfacao','select') ok")).ok,false);
    assert.equal((await um("select has_table_privilege('authenticated','atendimento_conversas_origem','select') ok")).ok,false);
  }finally{await db.end();try{await server.query("drop database "+nome+" with(force)");}finally{await server.end();}}
});
