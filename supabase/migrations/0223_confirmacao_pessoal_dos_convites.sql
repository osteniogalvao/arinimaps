-- A autenticação cria um e-mail confirmado tecnicamente na emissão do convite.
-- A primeira senha do titular é confirmada, separadamente, em app_metadata.
create function public.fn_crm_conta_confirmada(p_usuario uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from auth.users u where u.id=p_usuario and u.email_confirmed_at is not null and u.deleted_at is null
   and (u.banned_until is null or u.banned_until<=now()) and (u.raw_app_meta_data->>'primeiro_acesso') is distinct from 'true')
$$;
revoke all on function public.fn_crm_conta_confirmada(uuid) from public,anon,authenticated;
grant execute on function public.fn_crm_conta_confirmada(uuid) to service_role;

create view public.crm_identidades_negocios_confirmadas with (security_invoker=true) as
 select i.* from public.crm_identidades_negocios i where public.fn_crm_conta_confirmada(i.user_id);
revoke all on public.crm_identidades_negocios_confirmadas from public,anon,authenticated;
grant select on public.crm_identidades_negocios_confirmadas to service_role;

create function public.fn_crm_verificar_conta_do_vinculo() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 -- Serializa a confirmação do primeiro acesso com o vínculo e a concessão das filas na mesma transação.
 perform 1 from auth.users u where u.id=new.user_id and u.email_confirmed_at is not null and u.deleted_at is null
   and (u.banned_until is null or u.banned_until<=now()) and (u.raw_app_meta_data->>'primeiro_acesso') is distinct from 'true' for share;
 if not found then raise no_data_found; end if;
 return new;
end $$;
revoke all on function public.fn_crm_verificar_conta_do_vinculo() from public,anon,authenticated,service_role;
create trigger crm_confirmar_conta before insert or update of user_id on public.crm_identidades_negocios
 for each row execute function public.fn_crm_verificar_conta_do_vinculo();
create trigger ponto_confirmar_conta before insert or update of user_id on public.ponto_antigo_vinculos
 for each row execute function public.fn_crm_verificar_conta_do_vinculo();

create or replace function public.ponto_antigo_pessoas_visiveis(p_ator uuid)
returns table(tipo text, id_antigo uuid, nome text, setor_antigo text, cargo text)
language sql stable security definer set search_path='' as $$
  select p.tipo,p.id_antigo,p.nome,p.setor_antigo,p.cargo
  from public.profiles a cross join public.ponto_antigo_pessoas p
  where a.user_id=p_ator and public.fn_crm_conta_confirmada(p_ator) and a.ativo and a.role in ('admin_central','analista_arini')
    and (a.role='admin_central' or (
      p.setor_brasil <> 'diretoria' and p.setor_brasil=any(a.setores_gestor)
    ) or exists (
      select from public.ponto_antigo_vinculos v where v.titular_tipo=p.tipo and v.titular_id=p.id_antigo and v.user_id=a.user_id
    ))
$$;
create or replace function public.fn_crm_reconciliar_filiacoes(p_origem uuid default null) returns integer
language plpgsql security definer set search_path='' as $$
declare candidato record; nova boolean; total integer:=0;
begin
 perform pg_advisory_xact_lock(hashtext('importar_organizacao_atendimento'));
 for candidato in
   select m.perfil_antigo,m.fila_id,i.user_id from public.atendimento_filas_membros_origem m
   join public.crm_identidades_negocios_confirmadas i on i.origem_id=m.perfil_antigo
   join public.crm_perfis_origem_negocios h on h.origem_id=i.origem_id and h.ativo_na_origem
   join public.profiles p on p.user_id=i.user_id and p.ativo and p.role in ('admin_central','analista_arini')
   join public.atendimento_filas f on f.id=m.fila_id and f.ativo
   left join public.crm_filiacoes_negocios g on (g.origem_id,g.fila_id,g.user_id)=(i.origem_id,m.fila_id,i.user_id)
   where (p_origem is null or i.origem_id=p_origem) and (g.estado is null or g.estado='desvinculada')
     and not exists(select from public.atendimento_permissoes ap where ap.user_id=i.user_id and ap.papel='bloqueado')
   order by f.id,i.origem_id for update of f
 loop
   insert into public.atendimento_filas_membros(fila_id,user_id) values(candidato.fila_id,candidato.user_id) on conflict do nothing;
   nova:=found;
   insert into public.crm_filiacoes_negocios(origem_id,fila_id,user_id,estado)
    values(candidato.perfil_antigo,candidato.fila_id,candidato.user_id,case when nova then 'aplicada' else 'preexistente' end)
    on conflict(origem_id,fila_id,user_id) do update set estado=excluded.estado where crm_filiacoes_negocios.estado='desvinculada';
   if nova then total:=total+1; end if;
 end loop;
 return total;
end $$;
