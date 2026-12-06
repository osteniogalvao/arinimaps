-- Rascunhos institucionais só entram na análise sob a identidade de quem os assume.
create view public.crm_captacoes_para_assumir with (security_invoker = true) as
select p.id,p.codigo,p.titulo,r.dados->>'status' as status_origem,r.criado_em_antigo
from public.properties p
join public.crm_negocios_imoveis m on m.property_id=p.id
join public.crm_antigo_registros r on r.tabela='properties' and r.id_antigo=m.origem_id
where p.migracao_rascunho_id=p.id and p.status='rascunho' and p.responsavel_central
  and p.created_by is null and p.owner_id is null and p.partner_id is null;
revoke all on public.crm_captacoes_para_assumir from public,anon,authenticated;
grant select on public.crm_captacoes_para_assumir to service_role;

create function public.fn_crm_assumir_captacao_institucional(p_imovel uuid,p_ator uuid)
returns void language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from public.profiles where user_id=p_ator and ativo and
    equipe_acesso is distinct from 'leitura' and (role='admin_central' or
    (role='analista_arini' and setores && array['diretoria','operacoes','administrativo']))) then
    raise exception 'Sem acesso para assumir esta captação.' using errcode='42501';
  end if;
  perform 1 from public.properties where id=p_imovel for update;
  if exists(select 1 from public.audit_log where acao='assumir_captacao_institucional'
    and property_id=p_imovel and user_id=p_ator) then return; end if;
  if not exists(select 1 from public.crm_captacoes_para_assumir where id=p_imovel) then
    raise exception 'A captação já foi assumida ou mudou de situação.' using errcode='P0002';
  end if;
  update public.properties set created_by=p_ator,status='pendente' where id=p_imovel;
  insert into public.audit_log(user_id,acao,entidade,entidade_id,property_id,dados_depois)
    values(p_ator,'assumir_captacao_institucional','properties',p_imovel,p_imovel,
      jsonb_build_object('responsabilidade','central','status','pendente'));
end $$;
revoke all on function public.fn_crm_assumir_captacao_institucional(uuid,uuid) from public,anon,authenticated;
grant execute on function public.fn_crm_assumir_captacao_institucional(uuid,uuid) to service_role;
