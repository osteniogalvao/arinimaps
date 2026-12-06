import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";

const url = process.env.ARINI_TESTE_CARTEIRA_DB;
test("Imóveis e cadastros do CRM anterior vinculam por origem e só um operador cria rascunhos", { skip: !url }, async () => {
  assert.ok(["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname));
  const servidor = new pg.Client({ connectionString: url });
  await servidor.connect();
  const nome = "arini_test_" + randomUUID().replaceAll("-", "");
  await servidor.query("create database " + nome);
  const local = new URL(url); local.pathname = "/" + nome;
  const db = new pg.Pool({ connectionString: local.href });
  const q = (texto, args) => db.query(texto, args);
  const um = async (texto, args) => (await q(texto, args)).rows[0];
  try {
    for (const role of ["anon","authenticated","service_role"]) {
      if (!(await q("select from pg_roles where rolname=$1", [role])).rowCount) await q("create role " + role);
    }
    const renome = readFileSync(new URL("../supabase/migrations/0037_renome_arini_imoveis_brasil.sql",import.meta.url),"utf8");
    const gerador = renome.match(/create or replace function fn_next_property_codigo[\s\S]+?\$\$;/i);
    assert.ok(gerador);
    await q("create sequence property_codigo_seq");
    await q(gerador[0]);
    await q(`create table profiles(user_id uuid primary key,role text,setores text[],ativo boolean,equipe_acesso text);
      create table municipalities(id uuid primary key,nome text,uf text);
      create type property_type as enum ('urbano','rural');
      create table properties(id uuid primary key default gen_random_uuid(),codigo text not null unique default fn_next_property_codigo(),tipo property_type,responsavel_central boolean,created_by uuid,titulo text,descricao text,
        valor numeric, area_declarada numeric,caracteristicas jsonb not null,municipality_id uuid,status text,
        owner_id uuid,partner_id uuid,exclusividade boolean,captador_user_id uuid,
        constraint chk_property_responsavel check(owner_id is not null or partner_id is not null or (responsavel_central and created_by is not null)));
      create function fn_verificar_cota_imovel() returns trigger language plpgsql as $$begin
        if new.owner_id is null and new.partner_id is null and (new.created_by is null or not new.responsavel_central) then
          raise exception using errcode='P7503',message='Informe o responsável pelo imóvel.';
        end if;
        return new;
      end$$;
      create trigger trg_cota_anuncio before insert or update on properties for each row execute function fn_verificar_cota_imovel();
      create table audit_log(user_id uuid,acao text,entidade text,entidade_id uuid,property_id uuid,dados_depois jsonb);
      create table crm_documentos_clientes(id uuid primary key);
      create table crm_proprietarios_equipe(id uuid primary key default gen_random_uuid(),nome text,telefone text,email text,observacoes text,created_at timestamptz);
      create table crm_antigo_registros(tabela text,id_antigo uuid,dados jsonb,criado_em_antigo timestamptz,trazido_em timestamptz,trazido_por uuid,primary key(tabela,id_antigo));
      create function fn_touch_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$`);
    const ator = randomUUID(), leitura = randomUUID(), atual = randomUUID(), espelho = randomUUID(), novo = randomUUID(), ambiguo = randomUUID(), cliente = randomUUID(), dono = randomUUID();
    await q("insert into profiles values($1,'analista_arini','{administrativo}',true,'operador'),($2,'analista_arini','{administrativo}',true,'leitura')", [ator,leitura]);
    await q("insert into properties(id,titulo,caracteristicas,status,owner_id) values($1,'Casa já publicada', $2,'publicado',gen_random_uuid()),(gen_random_uuid(),'Título a conferir','{}','pendente',gen_random_uuid())", [atual,{ origem:"arini_negocios",origem_codigo:"QA-A" }]);
    const arquivar = (t,id,d) => q("insert into crm_antigo_registros(tabela,id_antigo,dados) values($1,$2,$3)",[t,id,d]);
    await arquivar("properties",espelho,{ codigo:"QA-A",titulo:"Título do arquivo",owner_id:dono,type:"casa" });
    await arquivar("properties",novo,{ codigo:"QA-B",titulo:"Fazenda de teste",category:"venda",type:"fazenda",valor:100,area_total:7,owner_id:dono });
    await arquivar("properties",ambiguo,{ codigo:"QA-C",titulo:"Título a conferir",type:"casa" });
    const homonimo = randomUUID();
    await arquivar("properties",homonimo,{codigo:"QA-D",titulo:"Casa já publicada",type:"casa"});
    await arquivar("clients",cliente,{nome:"Cliente sintético",tipo:"vendedor"});
    await arquivar("owners",dono,{nome:"Proprietário sintético"});
    await arquivar("property_clients",randomUUID(),{property_id:espelho,client_id:cliente,papel:"vendedor"});
    await arquivar("property_capture_info",novo,{ property_id:novo,relatorio_texto:"Relatório sintético" });
    const migration = readFileSync(new URL("../supabase/migrations/0194_clientes_captacao_e_parecer.sql",import.meta.url),"utf8");
    await q(migration);
    assert.equal((await um("select property_id from crm_negocios_imoveis where origem_id=$1",[espelho])).property_id,atual);
    assert.equal((await um("select count(*) n from crm_imovel_partes where property_id=$1",[atual])).n,"2");
    assert.equal((await um("select titulo from properties where id=$1",[atual])).titulo,"Casa já publicada");
    const importar = (im,op) => um("select fn_crm_importar_captacao($1,$2) as id",[im,op]);
    await assert.rejects(importar(novo,leitura), {code:"42501"});
    await assert.rejects(importar(ambiguo,ator), /Confira a correspondência/);
    assert.equal((await um("select situacao from fn_crm_situacao_captacao() where origem_id=$1",[homonimo])).situacao,"origens_distintas");
    await assert.rejects(importar(homonimo,ator), /dois códigos oficiais/);
    assert.notEqual((await um("select fn_crm_importar_captacao($1,$2,true) as id",[homonimo,ator])).id,atual);
    const [a,b] = await Promise.all([importar(novo,ator),importar(novo,ator)]);
    assert.equal(a.id,b.id);
    assert.equal((await importar(espelho,ator)).id,atual);
    assert.deepEqual(await um("select status,tipo,caracteristicas->>'unidade_area' as unidade from properties where id=$1",[a.id]),{ status:"rascunho",tipo:"rural",unidade:"ha" });
    assert.equal((await um("select count(*) n from crm_imovel_partes where property_id=$1",[a.id])).n,"1");
    assert.equal((await um("select count(*) n from public.crm_negocios_imoveis m join crm_antigo_registros r on r.tabela='property_capture_info' and r.dados->>'property_id'=m.origem_id::text where m.property_id=$1",[a.id])).n,"1");
    const sistema = randomUUID();
    await arquivar("properties",sistema,{codigo:"QA-E",titulo:"Rascunho institucional",type:"casa"});
    assert.equal((await um("select fn_crm_migrar_rascunhos_novos() n")).n,1);
    assert.equal((await um("select fn_crm_migrar_rascunhos_novos() n")).n,0);
    const reservado = await um("select p.* from properties p join crm_negocios_imoveis m on m.property_id=p.id where m.origem_id=$1",[sistema]);
    assert.match(reservado.codigo,/^AIB-\d{6}$/); assert.equal(reservado.created_by,null); assert.equal(reservado.captador_user_id,null); assert.equal(reservado.status,"rascunho");
    assert.equal((await um("select count(*) n from audit_log where user_id is null and property_id=$1",[reservado.id])).n,"1");
    await assert.rejects(q("update properties set status='pendente' where id=$1",[reservado.id]),{code:"P7503"});
    await assert.rejects(q("insert into properties(id,migracao_rascunho_id,responsavel_central,status,caracteristicas) select id,id,true,'rascunho','{}' from (select gen_random_uuid() id) x"),{code:"23503"});
    const historico = readFileSync(new URL("../supabase/migrations/0203_historico_setorial_negocios.sql",import.meta.url),"utf8");
    await q(historico);
    const evento=randomUUID(), aprovacao=randomUUID(), observacao=randomUUID();
    const historicos=[["agenda_events",evento,{id:evento,criado_por_sector:"recepcao",setor_destino:"admin_central"}],["approvals",aprovacao,{id:aprovacao,status:"pendente"}],["sector_observations",observacao,{id:observacao,autor_sector:"marketing",target_sector:"juridico"}]];
    for (const h of historicos) await q("insert into crm_historico_negocios(tabela,origem_id,dados,ocorrido_em) values($1,$2,$3,now())",h);
    assert.deepEqual((await um("select setores from crm_historico_negocios where origem_id=$1",[evento])).setores,["recepcao","diretoria"]);
    assert.equal((await um("select count(*) n from crm_historico_negocios where setores && '{operacoes}'")).n,"0");
    assert.equal((await um("select count(*) n from crm_historico_negocios where setores && '{juridico}'")).n,"1");
    assert.deepEqual((await um("select setores from crm_historico_negocios where origem_id=$1",[aprovacao])).setores,["administrativo","diretoria"]);
    await assert.rejects(q("insert into crm_historico_negocios(tabela,origem_id,dados,ocorrido_em) values($1,$2,$3,now())",historicos[0]),{code:"23505"});
    await q(readFileSync(new URL("../supabase/migrations/0204_corretores_equipe.sql",import.meta.url),"utf8"));
    await q("insert into crm_corretores_equipe(nome) values('Corretora sem login de teste')");
    await q("insert into crm_corretores_equipe(nome,usuario_vinculado) values('Com vínculo',$1)",[ator]);
    await assert.rejects(q("insert into crm_corretores_equipe(nome,usuario_vinculado) values('Repetido',$1)",[ator]),{code:"23505"});
    const externo=randomUUID();
    await q("insert into profiles values($1,'parceiro','{}',true,'operador')",[externo]);
    await assert.rejects(q("insert into crm_corretores_equipe(nome,usuario_vinculado) values('Fora da equipe',$1)",[externo]),{code:"23514"});
    await q("create table whatsapp_mensagens(id uuid primary key); create table atendimento_eventos(id uuid primary key)");
    await q(readFileSync(new URL("../supabase/migrations/0206_widget_e_edicao_atendimento.sql",import.meta.url),"utf8"));
    assert.equal((await um("select count(*) n from atendimento_widgets")).n,"0");
    await q(`create table atendimento_conversas(id uuid primary key,telefone text,opportunity_id uuid,responsavel uuid,setor text,status text,ultima_mensagem_em timestamptz,ultima_saida_em timestamptz,ultimo_texto text,nao_lidas integer,resolvida_em timestamptz);
      alter table whatsapp_mensagens add column wa_id text unique, add column telefone text, add column direcao text, add column canal text, add column tipo text, add column texto text, add column conversa_id uuid, add column opportunity_id uuid, add column enviado_por uuid, add column status text, add column created_at timestamptz;
      alter table atendimento_eventos alter column id set default gen_random_uuid(), add column conversa_id uuid, add column acao text, add column autor uuid, add column para_user uuid, add column de_setor text, add column para_setor text, add column texto text;
      create table opportunity_events(opportunity_id uuid,tipo text,descricao text,autor uuid)`);
    await q("create table atendimento_atendentes(user_id uuid primary key); create table atendimento_filas(id uuid primary key); create table atendimento_menu(id int primary key)");
    await q(readFileSync(new URL("../supabase/migrations/0213_preferencias_e_primeiros_passos_atendimento.sql",import.meta.url),"utf8"));
    await q("insert into atendimento_menu(id) values(1)");
    assert.deepEqual(await um("select som_padrao,ocultar_assinatura from atendimento_menu"),{som_padrao:false,ocultar_assinatura:false});
    assert.equal((await um("select has_table_privilege('authenticated','atendimento_passos_conferidos','insert') as exposto")).exposto,false);
    await assert.rejects(q("insert into atendimento_passos_conferidos(passo) values('desconhecido')"),{code:"23514"});
    await q(readFileSync(new URL("../supabase/migrations/0211_modelos_meta_atendimento.sql",import.meta.url),"utf8"));
    const conversa=randomUUID(), pedido=randomUUID();
    await q("insert into atendimento_conversas(id,telefone,setor,status,opportunity_id) values($1,'0000000000','comercial','resolvida',gen_random_uuid())",[conversa]);
    await q("insert into atendimento_envios_modelo(id,conversa_id,autor,assinatura,modelo,texto) values ($1,$2,$3,'teste','confirmacao','Texto simulado')",[pedido,conversa,ator]);
    await q("select fn_atendimento_confirmar_modelo($1,'mensagem-sintetica')",[pedido]);
    await q("select fn_atendimento_confirmar_modelo($1,'mensagem-sintetica')",[pedido]);
    assert.equal((await um("select count(*) n from whatsapp_mensagens where id=$1",[pedido])).n,"1");
    assert.equal((await um("select count(*) n from opportunity_events")).n,"1");
    assert.equal((await um("select status from atendimento_conversas where id=$1",[conversa])).status,"aberta");
    await q("select fn_atendimento_salvar_catalogo_meta('123','[2]','2026-01-02');select fn_atendimento_salvar_catalogo_meta('123','[1]','2026-01-01')");
    assert.deepEqual((await um("select modelos from atendimento_catalogo_meta")).modelos,[2]);
    assert.equal((await um("select has_function_privilege('authenticated','fn_atendimento_confirmar_modelo(uuid,text)','execute') as exposto")).exposto,false);
    assert.equal((await um("select has_table_privilege('authenticated','atendimento_widgets','select') or has_table_privilege('anon','atendimento_widget_sessoes','insert') as exposto")).exposto,false);
    await assert.rejects(q("insert into atendimento_widgets(titulo,origens,posicao) values('Fictício','{}','direita')"),{code:"23514"});
    assert.equal((await um("select has_table_privilege('authenticated','crm_corretores_equipe','select') as exposto")).exposto,false);
    assert.equal((await um("select has_table_privilege('authenticated','crm_historico_negocios','select') or has_table_privilege('service_role','crm_historico_negocios','update') as escreve")).escreve,false);
    assert.equal((await um("select has_table_privilege('service_role','crm_reservas_rascunho_negocios','insert') or has_function_privilege('service_role','fn_crm_migrar_rascunhos_novos()','execute') as permitido")).permitido,false);
    assert.equal((await um("select has_table_privilege('authenticated','crm_clientes_equipe','select') or has_function_privilege('anon','fn_crm_importar_captacao(uuid,uuid,boolean)','execute') as exposto")).exposto,false);
  } finally {
    await db.end();
    await servidor.query("drop database " + nome);
    await servidor.end();
  }
});

import { assinaturaHistorico } from "./transporta-historico-setorial-negocios.mjs";
import { chaveArquivoOficial, copiaVerificada } from "./transporta-arquivos-imobiliarios-negocios.mjs";

test("Hash do histórico independe da ordem de chaves e a cópia privada é revalidada ao repetir", async()=>{
  assert.equal(assinaturaHistorico({a:1,b:[3,2]}),assinaturaHistorico({b:[3,2],a:1}));
  assert.notEqual(assinaturaHistorico({a:1}),assinaturaHistorico({a:2}));
  assert.equal(chaveArquivoOficial("https://origem.example/property-media/ab/cd","ab/cd","https://origem.example"),"property-media/ab/cd");
  assert.throws(()=>chaveArquivoOficial("https://terceiro.example/property-media/a","a","https://origem.example"));
  const bytes=Buffer.from("conteúdo de teste");let objeto=null,writes=0;
  const bucket={download:async()=>objeto?{data:new Blob([objeto])}:{error:{statusCode:404,message:"Object not found"}},upload:async(_p,b)=>{objeto=Buffer.from(b);writes++;return {error:null}}};
  assert.equal((await copiaVerificada(bucket,"local",bytes,"text/plain",false)).existe,false);
  assert.equal((await copiaVerificada(bucket,"local",bytes,"text/plain",true)).gravado,true);
  assert.equal((await copiaVerificada(bucket,"local",bytes,"text/plain",true)).existe,true);
  assert.equal(writes,1);
  objeto=Buffer.from("cópia diferente");
  await assert.rejects(copiaVerificada(bucket,"local",bytes,"text/plain",true),/diverge/);
});
