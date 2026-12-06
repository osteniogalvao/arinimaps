create table if not exists public.atendimento_politicas_sla (
  id uuid primary key default gen_random_uuid(), nome text not null, descricao text,
  primeira_resposta_min integer check(primeira_resposta_min between 1 and 525600),
  proxima_resposta_min integer check(proxima_resposta_min between 1 and 525600),
  resolucao_min integer check(resolucao_min between 1 and 525600),
  apenas_horario_comercial boolean not null default true
);
create table if not exists public.atendimento_filas (
  id uuid primary key default gen_random_uuid(), tipo text not null check(tipo in ('equipe','caixa')),
  nome text not null, descricao text, canal text, ativo boolean not null default true,
  politica_id uuid references public.atendimento_politicas_sla(id), fuso text not null default 'America/Sao_Paulo',
  horarios jsonb not null default '[]', configuracao_origem jsonb not null default '{}'
);
create table if not exists public.atendimento_filas_membros (
  fila_id uuid not null references public.atendimento_filas(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade, primary key(fila_id,user_id)
);
create index if not exists atendimento_filas_membro_usuario on public.atendimento_filas_membros(user_id);
create table if not exists public.atendimento_filas_membros_origem (
  fila_id uuid not null references public.atendimento_filas(id), perfil_antigo uuid not null,
  primary key(fila_id,perfil_antigo)
);
create table if not exists public.atendimento_atributos (
  id uuid primary key default gen_random_uuid(), chave text not null, nome text not null, descricao text,
  tipo text not null check(tipo in ('texto','numero','link','data','lista','booleano')),
  aplica_a text not null check(aplica_a in ('conversa','contato')), opcoes text[] not null default '{}',
  unique(chave,aplica_a)
);
alter table public.atendimento_conversas
  add column if not exists fila_equipe_id uuid references public.atendimento_filas(id),
  add column if not exists fila_caixa_id uuid references public.atendimento_filas(id),
  add column if not exists atributos_conversa jsonb not null default '{}',
  add column if not exists atributos_contato jsonb not null default '{}';
create index if not exists atendimento_conversas_fila_equipe on public.atendimento_conversas(fila_equipe_id) where fila_equipe_id is not null;
create index if not exists atendimento_conversas_fila_caixa on public.atendimento_conversas(fila_caixa_id) where fila_caixa_id is not null;
-- Múltiplas conversas antigas podem apontar ao mesmo telefone na Central.
create table if not exists public.atendimento_conversas_origem (
  id_antigo uuid primary key, conversa_id uuid not null references public.atendimento_conversas(id),
  equipe_id uuid references public.atendimento_filas(id), caixa_id uuid references public.atendimento_filas(id),
  atributos_conversa jsonb not null default '{}', atributos_contato jsonb not null default '{}'
);
create index if not exists atendimento_conversas_origem_destino on public.atendimento_conversas_origem(conversa_id);
do $$
declare tabela text;
begin
  foreach tabela in array array['atendimento_filas','atendimento_politicas_sla','atendimento_filas_membros',
    'atendimento_filas_membros_origem','atendimento_atributos','atendimento_conversas_origem'] loop
    execute format('alter table public.%I enable row level security',tabela);
    execute format('revoke all on public.%I from public,anon,authenticated',tabela);
    execute format('grant select,insert,update,delete on public.%I to service_role',tabela);
  end loop;
end $$;

create or replace view public.atendimento_fila_operacional with (security_invoker=true) as
select f.*,c.fila_equipe_id,c.fila_caixa_id from public.atendimento_fila_consulta f join public.atendimento_conversas c on c.id=f.id;
revoke all on public.atendimento_fila_operacional from public,anon,authenticated;
grant select on public.atendimento_fila_operacional to service_role;

create or replace function public.fn_atendimento_prazo_fila(p_inicio timestamptz,p_min integer,p_expediente boolean,p_horarios jsonb,p_fuso text)
returns timestamptz language plpgsql stable set search_path=public,pg_temp as $$
declare
  dia date; inicio timestamptz; fim timestamptz; h jsonb; falta interval;
begin
  if p_inicio is null or p_min is null then return null; end if;
  if not p_expediente then return p_inicio+make_interval(mins=>p_min); end if;
  if not exists(select from pg_timezone_names where name=p_fuso) then raise exception 'Fuso da caixa inválido.'; end if;
  if jsonb_array_length(p_horarios)>0 and not exists(select from jsonb_array_elements(p_horarios) j where (j->>'aberto')::boolean) then return null; end if;
  dia := (p_inicio at time zone p_fuso)::date;
  falta := make_interval(mins=>p_min);
  for i in 1..20000 loop
    select j into h from jsonb_array_elements(p_horarios) j where (j->>'dia_semana')::int=extract(dow from dia) and (j->>'aberto')::boolean limit 1;
    if jsonb_array_length(p_horarios)=0 and extract(isodow from dia)<=5 then h := '{"abre":"08:00","fecha":"18:00"}'::jsonb; end if;
    if h is not null then
      inicio := greatest(p_inicio,(dia+(h->>'abre')::time) at time zone p_fuso);
      fim := (dia+(h->>'fecha')::time) at time zone p_fuso;
      if fim>inicio then
        if fim-inicio>=falta then return inicio+falta; end if;
        falta := falta-(fim-inicio);
      end if;
    end if;
    dia := dia+1;
  end loop;
  return null;
end $$;

create or replace function public.fn_atendimento_sla_fila(p_conversa uuid)
returns table(nome text,primeira_ate timestamptz,proxima_ate timestamptz,resolucao_ate timestamptz)
language sql stable set search_path=public,pg_temp as $$
  select s.nome,
    case when m.primeira is null then fn_atendimento_prazo_fila(c.created_at,s.primeira_resposta_min,s.apenas_horario_comercial,f.horarios,f.fuso) end,
    case when m.primeira is not null and c.ultima_entrada_em>m.ultima then fn_atendimento_prazo_fila(c.ultima_entrada_em,s.proxima_resposta_min,s.apenas_horario_comercial,f.horarios,f.fuso) end,
    fn_atendimento_prazo_fila(c.created_at,s.resolucao_min,s.apenas_horario_comercial,f.horarios,f.fuso)
  from atendimento_conversas c join atendimento_filas f on f.id=c.fila_caixa_id join atendimento_politicas_sla s on s.id=f.politica_id
  cross join lateral (select min(created_at) primeira,max(created_at) ultima from whatsapp_mensagens
    where conversa_id=c.id and direcao='saida' and enviado_por is not null and status is distinct from 'failed') m
  where c.id=p_conversa and c.status<>'resolvida'
$$;
revoke all on function public.fn_atendimento_sla_fila(uuid) from public,anon,authenticated;
grant execute on function public.fn_atendimento_sla_fila(uuid) to service_role;

create or replace function public.fn_atendimento_recebe_aviso(p_pessoa uuid,p_conversa uuid)
returns boolean language sql stable set search_path=public,pg_temp as $$
  select exists(select from profiles p cross join atendimento_conversas c
    left join atendimento_permissoes perm on perm.user_id=p_pessoa
    where p.user_id=p_pessoa and p.ativo and c.id=p_conversa and p.role in ('analista_arini','admin_central')
      and (p.role='admin_central' or 'diretoria'=any(p.setores) or (
        perm.papel is distinct from 'bloqueado' and (perm.papel='administrador' or p.atendimento_recepcao
          or c.responsavel=p_pessoa or exists(select from atendimento_filas_membros m where m.user_id=p_pessoa and m.fila_id=coalesce(c.fila_equipe_id,c.fila_caixa_id))
          or (c.fila_equipe_id is null and c.setor=any(p.setores))))));
$$;
revoke all on function public.fn_atendimento_recebe_aviso(uuid,uuid) from public,anon,authenticated;
grant execute on function public.fn_atendimento_recebe_aviso(uuid,uuid) to service_role;

create or replace function public.fn_atendimento_salvar_fila(p_id uuid,p_tipo text,p_nome text,p_descricao text,p_canal text,
 p_ativo boolean,p_politica uuid,p_fuso text,p_horarios jsonb,p_membros uuid[])
returns uuid language plpgsql set search_path=public,pg_temp as $$
declare id_fila uuid := coalesce(p_id,gen_random_uuid());
begin
  if length(trim(p_nome)) not between 1 and 150 or p_tipo not in ('caixa','equipe') or
    not exists(select from pg_timezone_names where name=p_fuso) then raise exception 'Dados da fila inválidos.'; end if;
  if exists(select from unnest(p_membros) u where not exists(select from profiles p where p.user_id=u and p.ativo and p.role in ('analista_arini','admin_central')))
    then raise exception 'Escolha membros ativos da equipe.'; end if;
  if exists(select from jsonb_array_elements(p_horarios) h where (h->>'dia_semana')::int not between 0 and 6
    or ((h->>'aberto')::boolean and (h->>'abre')::time >= (h->>'fecha')::time))
    or (select count(distinct h->>'dia_semana') from jsonb_array_elements(p_horarios) h)<>jsonb_array_length(p_horarios)
    then raise exception 'Confira os horários da caixa.'; end if;
  insert into atendimento_filas(id,tipo,nome,descricao,canal,ativo,politica_id,fuso,horarios)
  values(id_fila,p_tipo,trim(p_nome),p_descricao,p_canal,p_ativo,p_politica,p_fuso,p_horarios)
  on conflict(id) do update set nome=excluded.nome,descricao=excluded.descricao,canal=excluded.canal,ativo=excluded.ativo,
    politica_id=excluded.politica_id,fuso=excluded.fuso,horarios=excluded.horarios where atendimento_filas.tipo=excluded.tipo;
  if not found then raise exception 'O tipo desta fila não pode mudar.'; end if;
  delete from atendimento_filas_membros where fila_id=id_fila and not(user_id=any(p_membros));
  insert into atendimento_filas_membros(fila_id,user_id) select id_fila,u from unnest(p_membros) u on conflict do nothing;
  return id_fila;
end $$;
create or replace function public.fn_atendimento_valor_atributo(p_conversa uuid,p_atributo uuid,p_valor jsonb)
returns void language plpgsql set search_path=public,pg_temp as $$
declare a atendimento_atributos%rowtype; v text:=p_valor#>>'{}';
begin
  select * into strict a from atendimento_atributos where id=p_atributo;
  if p_valor is not null and p_valor<>'null'::jsonb and (length(v)>2000 or
    (a.tipo='numero' and jsonb_typeof(p_valor)<>'number') or (a.tipo='booleano' and jsonb_typeof(p_valor)<>'boolean') or
    (a.tipo in ('lista','texto','link','data') and jsonb_typeof(p_valor)<>'string') or
    (a.tipo='lista' and not(v=any(a.opcoes))) or (a.tipo='data' and (v !~ '^\d{4}-\d{2}-\d{2}$' or v::date::text<>v))
    or (a.tipo='link' and v !~* '^https?://[^[:space:]]+$')) then raise exception 'Valor incompatível com o atributo.'; end if;
  if a.aplica_a='conversa' then update atendimento_conversas set atributos_conversa=case when p_valor is null or p_valor='null'::jsonb then atributos_conversa-a.chave else jsonb_set(atributos_conversa,array[a.chave],p_valor) end where id=p_conversa;
  else update atendimento_conversas set atributos_contato=case when p_valor is null or p_valor='null'::jsonb then atributos_contato-a.chave else jsonb_set(atributos_contato,array[a.chave],p_valor) end where id=p_conversa; end if;
end $$;
revoke all on function public.fn_atendimento_salvar_fila(uuid,text,text,text,text,boolean,uuid,text,jsonb,uuid[]),public.fn_atendimento_valor_atributo(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fn_atendimento_salvar_fila(uuid,text,text,text,text,boolean,uuid,text,jsonb,uuid[]),public.fn_atendimento_valor_atributo(uuid,uuid,jsonb) to service_role;
