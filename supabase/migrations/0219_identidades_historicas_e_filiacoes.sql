-- Identificação na origem não é uma conta de acesso no Brasil.
create table public.crm_perfis_origem_negocios (
 origem_id uuid primary key, nome text not null, ativo_na_origem boolean not null default false
);
insert into public.crm_perfis_origem_negocios(origem_id,nome,ativo_na_origem)
 select id_antigo,nome,coalesce(ativo_na_origem,false) from public.ponto_antigo_pessoas where tipo='perfil';
alter table public.crm_perfis_origem_negocios enable row level security;
revoke all on public.crm_perfis_origem_negocios from public,anon,authenticated,service_role;
grant select on public.crm_perfis_origem_negocios to service_role;
revoke insert,update,delete,truncate,references,trigger on public.ponto_antigo_vinculos from service_role;

-- A decisão é por associação, inclusive se depois o gestor retirar e voltar a incluir um membro manualmente.
create table public.crm_filiacoes_negocios (
 origem_id uuid not null, fila_id uuid not null references public.atendimento_filas(id) on delete cascade,
 user_id uuid not null references public.profiles(user_id) on delete cascade,
 estado text not null check(estado in ('aplicada','preexistente','revogada','desvinculada')),
 primary key(origem_id,fila_id,user_id)
);
alter table public.crm_filiacoes_negocios enable row level security;
revoke all on public.crm_filiacoes_negocios from public,anon,authenticated,service_role;
grant select on public.crm_filiacoes_negocios to service_role;

create function public.fn_crm_respeitar_revogacao_fila() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.crm_filiacoes_negocios set estado='revogada'
 where fila_id=old.fila_id and user_id=old.user_id and estado in ('aplicada','preexistente');
 return old;
end $$;
revoke all on function public.fn_crm_respeitar_revogacao_fila() from public,anon,authenticated,service_role;
create trigger crm_filiacao_revogada after delete on public.atendimento_filas_membros
 for each row execute function public.fn_crm_respeitar_revogacao_fila();

create function public.fn_crm_reconciliar_filiacoes(p_origem uuid default null) returns integer
language plpgsql security definer set search_path='' as $$
declare candidato record; nova boolean; total integer:=0;
begin
 perform pg_advisory_xact_lock(hashtext('importar_organizacao_atendimento'));
 for candidato in
   select m.perfil_antigo,m.fila_id,i.user_id from public.atendimento_filas_membros_origem m
   join public.crm_identidades_negocios i on i.origem_id=m.perfil_antigo
   join public.crm_perfis_origem_negocios h on h.origem_id=i.origem_id and h.ativo_na_origem
   join auth.users u on u.id=i.user_id and u.email_confirmed_at is not null and u.deleted_at is null
     and (u.banned_until is null or u.banned_until<=now())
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
-- Somente o operador do banco e a função de vínculo abaixo invocam a reconciliação.
revoke all on function public.fn_crm_reconciliar_filiacoes(uuid) from public,anon,authenticated,service_role;

create function public.fn_crm_alterar_identidade(p_ator uuid,p_tipo text,p_origem uuid,p_acao text,p_email text,p_anterior uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare destino uuid; atual uuid; total integer:=0; fila uuid; relacionado uuid;
begin
 if not exists(select from public.profiles where user_id=p_ator and ativo and role='admin_central' and coalesce(equipe_acesso,'operador')<>'leitura')
   then raise insufficient_privilege; end if;
 if p_tipo is null or p_acao is null or p_tipo not in ('crm','perfil','colaborador') or p_acao not in ('vincular','desvincular') or p_origem is null
   then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtext('importar_organizacao_atendimento'));
 if p_tipo='crm' then
   if not exists(select from public.crm_perfis_origem_negocios where origem_id=p_origem) then raise no_data_found; end if;
   select user_id into atual from public.crm_identidades_negocios where origem_id=p_origem;
 else
   select case when tipo='perfil' then id_antigo else perfil_antigo end into relacionado from public.ponto_antigo_pessoas
    where tipo=p_tipo and id_antigo=p_origem;
   if not found then raise no_data_found; end if;
   select user_id into atual from public.ponto_antigo_vinculos where titular_tipo=p_tipo and titular_id=p_origem;
 end if;
 if p_acao='vincular' then
   if atual is not null or p_anterior is not null then raise unique_violation; end if;
   select p.user_id into strict destino from public.profiles p join auth.users u on u.id=p.user_id
    where lower(trim(u.email))=lower(trim(p_email)) and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now()) and p.ativo and p.role in ('admin_central','analista_arini');
   if p_tipo='crm' then
     if exists(select from public.ponto_antigo_vinculos v join public.ponto_antigo_pessoas h on (h.tipo,h.id_antigo)=(v.titular_tipo,v.titular_id)
       cross join lateral (select case when h.tipo='perfil' then h.id_antigo else h.perfil_antigo end origem) a
       where (a.origem=p_origem and v.user_id<>destino) or (a.origem<>p_origem and v.user_id=destino)) then raise unique_violation; end if;
     insert into public.crm_identidades_negocios(origem_id,user_id) values(p_origem,destino);
     total:=public.fn_crm_reconciliar_filiacoes(p_origem);
   else
     if exists(select from public.crm_identidades_negocios where (origem_id=relacionado and user_id<>destino) or (relacionado is not null and user_id=destino and origem_id<>relacionado))
       or exists(select from public.ponto_antigo_vinculos v join public.ponto_antigo_pessoas h on (h.tipo,h.id_antigo)=(v.titular_tipo,v.titular_id)
         cross join lateral (select case when h.tipo='perfil' then h.id_antigo else h.perfil_antigo end origem) a
         where (v.titular_tipo=p_tipo and v.user_id=destino and v.titular_id<>p_origem)
           or (a.origem=relacionado and v.user_id<>destino) or (a.origem<>relacionado and v.user_id=destino))
       then raise unique_violation; end if;
     insert into public.ponto_antigo_vinculos(titular_tipo,titular_id,user_id,verificado_por) values(p_tipo,p_origem,destino,p_ator);
   end if;
 else
   if atual is null or atual is distinct from p_anterior then raise no_data_found; end if;
   destino:=atual;
   if p_tipo='crm' then
     -- A mesma fila pode ter sido concedida independentemente pela gestão.
     for fila in select g.fila_id from public.crm_filiacoes_negocios g join public.atendimento_filas f on f.id=g.fila_id
       where g.origem_id=p_origem and g.user_id=atual and g.estado='aplicada' order by g.fila_id for update of f,g loop
       update public.crm_filiacoes_negocios set estado='desvinculada' where origem_id=p_origem and fila_id=fila and user_id=atual;
       delete from public.atendimento_filas_membros where fila_id=fila and user_id=atual;
       if found then total:=total+1; end if;
     end loop;
     delete from public.crm_identidades_negocios where origem_id=p_origem and user_id=atual;
   else
     delete from public.ponto_antigo_vinculos where titular_tipo=p_tipo and titular_id=p_origem and user_id=atual;
   end if;
 end if;
 insert into public.audit_log(user_id,acao,entidade,entidade_id,dados_depois)
  values(p_ator,'identidade_historica_'||p_acao,case when p_tipo='crm' then 'crm_identidades_negocios' else 'ponto_antigo_vinculos' end,
    p_origem,jsonb_build_object('tipo',p_tipo,'user_id',destino,'filiacoes_alteradas',total));
 return total;
end $$;
revoke all on function public.fn_crm_alterar_identidade(uuid,text,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.fn_crm_alterar_identidade(uuid,text,uuid,text,text,uuid) to service_role;
