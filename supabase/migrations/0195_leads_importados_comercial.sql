-- O arquivo histórico permanece íntegro. O Comercial abre cada ficha quando
-- vai trabalhá-la. A qualificação aceita contatos sem imóvel e a oportunidade
-- usa as regras comerciais da Central quando o imóvel for identificado.
alter table public.crm_antigo_registros
  add column if not exists crm_item_id uuid references public.crm_itens(id) on delete set null,
  add column if not exists oportunidade_id uuid references public.opportunities(id) on delete set null;

insert into public.crm_pipelines(id, setor, nome, descricao)
values ('8da1f2c6-89d3-4fa7-842d-52659b77eb48', 'comercial', 'Qualificação de interessados',
        'Acompanhamento comercial de interessados, inclusive antes da escolha do imóvel.')
on conflict(id) do nothing;

insert into public.crm_etapas(pipeline_id,nome,ordem,final)
select '8da1f2c6-89d3-4fa7-842d-52659b77eb48'::uuid,t.nome,t.ordem,t.final
from (values ('Novo',1,false),('Em atendimento',2,false),('Agendado',3,false),('Visitou',4,false),
  ('Proposta',5,false),('Negociação',6,false),('Fechado',7,true),('Perdido',8,true),('Pós-venda',9,false)) t(nome,ordem,final)
where not exists(select 1 from public.crm_etapas e
  where e.pipeline_id='8da1f2c6-89d3-4fa7-842d-52659b77eb48' and e.ordem=t.ordem);

create or replace function public.fn_telefone_comparacao_lead(p_telefone text)
returns text language sql immutable strict parallel safe set search_path=pg_catalog as $$
  select case when digits ~ '^55[0-9]{10,11}$' then substr(digits,3) else digits end
  from (select regexp_replace(p_telefone,'[^0-9]','','g') digits) normalizado
$$;

insert into public.crm_campos(pipeline_id,chave,rotulo,tipo,ordem,opcoes)
select '8da1f2c6-89d3-4fa7-842d-52659b77eb48'::uuid,chave,rotulo,tipo,ordem,opcoes
from (values ('telefone','Telefone','texto',1,'{}'::text[]),('whatsapp','WhatsApp','texto',2,'{}'),
 ('email','E-mail','texto',3,'{}'),('origem','Origem','texto',4,'{}'),('perfil','Perfil do interessado','textarea',5,'{}'),
 ('urgencia','Urgência','select',6,array['baixa','media','alta','imediata']),
 ('faixa_valor_min','Investimento mínimo (R$)','dinheiro',7,'{}'),('faixa_valor_max','Investimento máximo (R$)','dinheiro',8,'{}'),
 ('compra','Compra','bool',9,'{}'),('locacao','Locação','bool',10,'{}'),('rural','Rural','bool',11,'{}'),
 ('urbano','Urbano','bool',12,'{}'),('investimento','Investimento','bool',13,'{}')) t(chave,rotulo,tipo,ordem,opcoes)
on conflict(pipeline_id,chave) do nothing;

create or replace function public.fn_qualificar_interessado(p_id uuid,p_autor uuid,p_nome text,p_observacoes text,p_dados jsonb,p_etapa_antiga text default null)
returns uuid language plpgsql set search_path=public,pg_temp as $$
declare
  funil constant uuid := '8da1f2c6-89d3-4fa7-842d-52659b77eb48';
  etapa crm_etapas%rowtype;
  item uuid;
begin
  if nullif(trim(p_nome),'') is null then raise exception 'Informe o nome do interessado.'; end if;
  if jsonb_typeof(p_dados) is distinct from 'object' then raise exception 'Ficha inválida.'; end if;
  if (p_dados->>'faixa_valor_min')::numeric < 0 or (p_dados->>'faixa_valor_max')::numeric < 0
     or (p_dados->>'faixa_valor_min')::numeric > (p_dados->>'faixa_valor_max')::numeric then
    raise exception 'Confira os limites da faixa de investimento.';
  end if;
  select e.* into etapa from crm_etapas e join crm_pipelines p on p.id=e.pipeline_id where p.id=funil and p.ativo
  order by (e.ordem=coalesce(array_position(array['novo','atendimento','agendado','visitou','proposta','negociacao','fechado','perdido','pos_venda'],p_etapa_antiga),1)) desc,e.ordem,e.id limit 1;
  if not found then raise exception 'O funil de qualificação precisa estar ativo e ter uma etapa.'; end if;
  insert into crm_itens(id,pipeline_id,etapa_id,titulo,descricao,dados,status,criado_por)
  values(p_id,funil,etapa.id,left(trim(p_nome),200),nullif(left(trim(p_observacoes),5000),''),p_dados,
         case when etapa.final then 'concluido' else 'aberto' end,p_autor)
  on conflict(id) do nothing returning id into item;
  if item is null then
    select id into item from crm_itens where id=p_id and pipeline_id=funil and criado_por=p_autor;
    if item is null then raise exception 'Identificador de qualificação já utilizado.'; end if;
  else
    insert into crm_item_eventos(item_id,autor,tipo,texto) values(item,p_autor,'criado','Ficha de qualificação aberta.');
  end if;
  return item;
end $$;

create or replace function public.fn_converter_qualificacao(p_item uuid,p_autor uuid,p_codigo_imovel text,p_vincular boolean default false)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
  ficha crm_itens%rowtype;
  legado crm_antigo_registros%rowtype;
  im properties%rowtype;
  candidatos uuid[];
  op uuid;
  fones text[];
  email_contato text;
begin
  -- Ordem de bloqueio igual pela tela importada e pela ficha nativa.
  select * into legado from crm_antigo_registros where tabela='leads' and crm_item_id=p_item for update;
  select * into ficha from crm_itens where id=p_item and pipeline_id='8da1f2c6-89d3-4fa7-842d-52659b77eb48' for update;
  if not found then raise exception 'Qualificação não encontrada.'; end if;
  if ficha.opportunity_id is not null then return jsonb_build_object('oportunidade',ficha.opportunity_id); end if;
  select * into im from properties where codigo=upper(btrim(p_codigo_imovel)) for update;
  if not found then raise exception 'Imóvel não encontrado.'; end if;
  select array_agg(d) into fones from unnest(array[fn_telefone_comparacao_lead(ficha.dados->>'whatsapp'),
    fn_telefone_comparacao_lead(ficha.dados->>'telefone')]) d where length(d)>=8;
  email_contato := lower(nullif(trim(ficha.dados->>'email'),''));
  select array_agg(o.id order by o.created_at,o.id) into candidatos from opportunities o join leads l on l.id=o.lead_id
  where o.property_id=im.id and (fn_telefone_comparacao_lead(l.telefone)=any(fones) or lower(trim(l.email))=email_contato);
  if cardinality(candidatos)>1 then raise exception 'Há mais de uma oportunidade com esse contato neste imóvel. Confira as fichas comerciais.'; end if;
  if cardinality(candidatos)=1 then
    if not p_vincular then raise exception 'Já existe oportunidade com esse contato neste imóvel. Confirme o vínculo para usar a ficha existente.'; end if;
    op := candidatos[1];
  else
    op := (fn_crm_lead_manual(p_autor,im.codigo,ficha.titulo,coalesce(nullif(trim(ficha.dados->>'whatsapp'),''),ficha.dados->>'telefone'),
      email_contato,ficha.descricao,coalesce(nullif(trim(ficha.dados->>'origem'),''),'outros'),null,
      case when legado.id_antigo is null then '{}'::text[] else array['crm-antigo'] end,null,false)->>'id')::uuid;
  end if;
  insert into opportunity_events(opportunity_id,tipo,descricao,created_at)
  select op,'historico_importado',texto,created_at from crm_item_eventos where item_id=p_item and tipo='historico_importado';
  update crm_itens set property_id=im.id,opportunity_id=op where id=p_item;
  update crm_antigo_registros set oportunidade_id=op where tabela='leads' and id_antigo=legado.id_antigo;
  insert into audit_log(user_id,acao,entidade,entidade_id,property_id,opportunity_id)
  values(p_autor,'converteu_qualificacao','crm_itens',p_item,im.id,op);
  return jsonb_build_object('oportunidade',op);
end $$;

create or replace function public.fn_trabalhar_lead_importado(
  p_lead uuid, p_autor uuid, p_codigo_imovel text default null, p_vincular boolean default false
) returns jsonb
language plpgsql set search_path=public,pg_temp as $$
declare
  legado crm_antigo_registros%rowtype;
  item uuid;
  ficha jsonb;
begin
  select * into legado from crm_antigo_registros where tabela='leads' and id_antigo=p_lead for update;
  if not found then raise exception 'Lead importado não encontrado.'; end if;
  if legado.oportunidade_id is not null then return jsonb_build_object('oportunidade',legado.oportunidade_id); end if;
  item := legado.crm_item_id;
  if item is null then
    select coalesce(jsonb_object_agg(chave,valor),'{}'::jsonb) into ficha from (
      select c.chave,coalesce(legado.dados->c.chave,legado.dados->'interesse'->c.chave) valor
      from crm_campos c where c.pipeline_id='8da1f2c6-89d3-4fa7-842d-52659b77eb48'
    ) campos where valor is not null and valor <> 'null'::jsonb;
    item := fn_qualificar_interessado(gen_random_uuid(),p_autor,coalesce(nullif(trim(legado.dados->>'nome'),''),'Interessado do CRM anterior'),
      legado.dados->>'observacoes',ficha,legado.dados->>'stage');
    insert into crm_item_eventos(item_id,tipo,texto,created_at)
    select item,'historico_importado',concat_ws(' · ',r.dados->>'tipo',nullif(r.dados->>'conteudo','')),
      coalesce(r.criado_em_antigo,legado.criado_em_antigo,now()) from crm_antigo_registros r
    where r.tabela='lead_interactions' and r.dados->>'lead_id'=p_lead::text;
    update crm_antigo_registros set crm_item_id=item,trazido_em=now(),trazido_por=p_autor where tabela='leads' and id_antigo=p_lead;
    insert into audit_log(user_id,acao,entidade,entidade_id,dados_depois)
    values(p_autor,'qualificou_lead_importado','crm_antigo_registros',p_lead,jsonb_build_object('item',item));
  end if;
  if p_codigo_imovel is null then return jsonb_build_object('item',item); end if;
  return fn_converter_qualificacao(item,p_autor,p_codigo_imovel,p_vincular);
end $$;
revoke all on function public.fn_trabalhar_lead_importado(uuid,uuid,text,boolean), public.fn_qualificar_interessado(uuid,uuid,text,text,jsonb,text),
  public.fn_converter_qualificacao(uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.fn_trabalhar_lead_importado(uuid,uuid,text,boolean), public.fn_qualificar_interessado(uuid,uuid,text,text,jsonb,text),
  public.fn_converter_qualificacao(uuid,uuid,text,boolean) to service_role;
