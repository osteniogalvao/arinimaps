-- A configuração da coluna acompanha o ID da etapa mesmo após renomear/reordenar.
alter table public.crm_etapas add column coluna_imobiliaria text
 check (coluna_imobiliaria in ('novo','atendimento','agendado','visitou','proposta','negociacao','fechado','perdido','pos_venda'));
create unique index crm_etapas_coluna_imobiliaria on public.crm_etapas(pipeline_id,coluna_imobiliaria)
 where coluna_imobiliaria is not null;
update public.crm_etapas e set coluna_imobiliaria=v.chave
 from (values ('Novo','novo'),('Em atendimento','atendimento'),('Agendado','agendado'),('Visitou','visitou'),('Proposta','proposta'),
              ('Negociação','negociacao'),('Fechado','fechado'),('Perdido','perdido'),('Pós-venda','pos_venda')) v(nome,chave)
 where e.pipeline_id='8da1f2c6-89d3-4fa7-842d-52659b77eb48' and lower(e.nome)=lower(v.nome);

create view public.crm_quadro_leads with (security_invoker=true) as
with fichas as (
 select coalesce(r.id_antigo,i.id) id,case when r.id_antigo is null then 'qualificacao' else 'importado' end tipo,
  coalesce(i.titulo,nullif(r.dados->>'nome',''),'Interessado') nome,
  coalesce(nullif(i.dados->>'origem',''),nullif(r.dados->>'origem',''),'outros') origem,
  case when i.id is not null then coalesce(e.coluna_imobiliaria,'sem_etapa') else coalesce(nullif(r.dados->>'stage',''),'novo') end coluna,
  coalesce(i.updated_at,r.criado_em_antigo,r.importado_em) em,
  (nullif(coalesce(i.dados->>'whatsapp',r.dados->>'whatsapp'),'') is not null or nullif(coalesce(i.dados->>'telefone',r.dados->>'telefone'),'') is not null) tem_telefone,
  nullif(coalesce(i.dados->>'email',r.dados->>'email'),'') is not null tem_email,
  (coalesce(r.dados->>'descartado','false')='true' or coalesce(i.status='cancelado',false)) arquivado,
  coalesce(i.status<>'aberto',false) encerrado
 from (select * from public.crm_antigo_registros where tabela='leads') r
 full join (select * from public.crm_itens where pipeline_id='8da1f2c6-89d3-4fa7-842d-52659b77eb48') i on i.id=r.crm_item_id
 left join public.crm_etapas e on e.id=i.etapa_id
 where r.oportunidade_id is null and i.opportunity_id is null
)
select tipo,id,nome,origem,
 case when coluna in ('novo','atendimento','agendado','visitou','proposta','negociacao','fechado','perdido','pos_venda') then coluna else 'sem_etapa' end coluna,
 coluna etapa,em,tem_telefone,tem_email,null::text imovel,arquivado,encerrado or coluna in ('fechado','perdido','pos_venda') encerrado
from fichas
union all
select 'oportunidade',o.id,coalesce(l.nome,'Interessado'),coalesce(l.origem,'outros'),
 case o.etapa::text when 'novo_lead' then 'novo' when 'primeiro_contato' then 'atendimento' when 'qualificacao' then 'atendimento' when 'em_atendimento' then 'atendimento'
 when 'visita_agendada' then 'agendado' when 'visitou' then 'visitou' when 'proposta_enviada' then 'proposta' when 'contraproposta' then 'proposta'
 when 'aceite' then 'negociacao' when 'contrato' then 'negociacao' when 'negociacao' then 'negociacao'
 when 'fechado' then 'fechado' when 'perdido' then 'perdido' when 'pos_venda' then 'pos_venda' else 'sem_etapa' end,
 o.etapa::text,o.updated_at,nullif(l.telefone,'') is not null,nullif(l.email,'') is not null,p.codigo,coalesce(l.status::text='descartado',false),o.etapa::text in ('fechado','perdido','pos_venda')
from public.oportunidades_oficiais o left join public.leads l on l.id=o.lead_id left join public.properties p on p.id=o.property_id;
revoke all on public.crm_quadro_leads from public,anon,authenticated;
grant select on public.crm_quadro_leads to service_role;

create function public.fn_quadro_leads_contagens(p_arquivado boolean)
returns table(origem text,coluna text,quantidade bigint) language sql stable security invoker set search_path='' as $$
 select q.origem,q.coluna,count(*) from public.crm_quadro_leads q where q.arquivado=p_arquivado group by q.origem,q.coluna
$$;
revoke all on function public.fn_quadro_leads_contagens(boolean) from public,anon,authenticated;
grant execute on function public.fn_quadro_leads_contagens(boolean) to service_role;

create function public.fn_quadro_mover_qualificacao(p_tipo text,p_id uuid,p_autor uuid,p_de text,p_para text)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 funil constant uuid:='8da1f2c6-89d3-4fa7-842d-52659b77eb48';
 origem crm_antigo_registros%rowtype; item crm_itens%rowtype; destino crm_etapas%rowtype; atual text; ficha_id uuid;
begin
 if not exists(select from profiles where user_id=p_autor and ativo and (role='admin_central' or
   (role='analista_arini' and coalesce(equipe_acesso,'operador')<>'leitura' and setores && array['comercial','recepcao','administrativo']))) then raise insufficient_privilege; end if;
 if p_tipo is null or p_tipo not in ('importado','qualificacao') or p_de is null or p_para is null then raise invalid_parameter_value; end if;
 if p_tipo='importado' then
   select * into strict origem from crm_antigo_registros where tabela='leads' and id_antigo=p_id for update;
   if origem.dados->>'descartado'='true' or origem.oportunidade_id is not null then raise exception 'A ficha foi arquivada ou convertida. Atualize o quadro.'; end if;
   ficha_id:=origem.crm_item_id;
   if ficha_id is null then
     atual:=coalesce(nullif(origem.dados->>'stage',''),'novo');
     if atual in ('fechado','perdido','pos_venda') or atual is distinct from p_de then raise exception 'A etapa mudou ou o atendimento já está encerrado.'; end if;
     if atual=p_para then return; end if;
     ficha_id:=(fn_trabalhar_lead_importado(p_id,p_autor,null,false)->>'item')::uuid;
   end if;
 else
   ficha_id:=p_id;
   if exists(select from crm_antigo_registros where tabela='leads' and crm_item_id=p_id) then raise exception 'Use a ficha importada.'; end if;
 end if;
 select * into strict item from crm_itens where id=ficha_id and pipeline_id=funil for update;
 if item.opportunity_id is not null or item.status<>'aberto' then raise exception 'A ficha foi convertida ou encerrada. Atualize o quadro.'; end if;
 if atual is null then select coalesce(e.coluna_imobiliaria,'sem_etapa') into atual from crm_etapas e where e.id=item.etapa_id; end if;
 atual:=coalesce(atual,'sem_etapa');
 if atual is distinct from p_de or atual in ('fechado','perdido','pos_venda') then raise exception 'A etapa mudou ou o atendimento já está encerrado.'; end if;
 if atual=p_para then return; end if;
 select e.* into destino from crm_etapas e join crm_pipelines p on p.id=e.pipeline_id where p.id=funil and p.ativo and e.coluna_imobiliaria=p_para;
 if not found then raise exception 'A etapa selecionada não está disponível.'; end if;
 if exists(select from crm_campos c join crm_etapas exigida on exigida.id=c.exigido_desde where c.pipeline_id=funil and exigida.ordem<=destino.ordem
    and (nullif(btrim(item.dados->>c.chave),'') is null or (c.tipo='bool' and item.dados->c.chave is distinct from 'true'::jsonb))) then
    raise exception 'Preencha os campos obrigatórios na ficha antes de mudar a etapa.'; end if;
 update crm_itens set etapa_id=destino.id,entrou_etapa_em=now(),prazo_etapa=case when not destino.final then now()+destino.sla_horas*interval '1 hour' end,
  status=case when destino.final then 'concluido' else 'aberto' end where id=item.id;
 insert into crm_item_eventos(item_id,autor,tipo,texto,dados) values(item.id,p_autor,'etapa','Movido para '||destino.nome,
  jsonb_build_object('de',item.etapa_id,'para',destino.id,'coluna_de',atual,'coluna_para',p_para));
end $$;
revoke all on function public.fn_quadro_mover_qualificacao(text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.fn_quadro_mover_qualificacao(text,uuid,uuid,text,text) to service_role;
