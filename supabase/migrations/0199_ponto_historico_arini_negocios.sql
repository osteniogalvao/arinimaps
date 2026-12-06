-- Ponto histórico proveniente do Negócios. O titular e o operador são distintos no terminal.
create table if not exists public.ponto_antigo_pessoas (
  tipo text not null check (tipo in ('colaborador','perfil')),
  id_antigo uuid not null,
  nome text not null,
  setor_antigo text,
  setor_brasil text,
  cargo text,
  perfil_antigo uuid,
  ativo_na_origem boolean,
  jornada_min integer,
  dias_semana smallint[],
  primary key (tipo,id_antigo)
);
create table if not exists public.ponto_antigo_marcacoes (
  id_antigo uuid primary key,
  titular_tipo text not null,
  titular_id uuid not null,
  operador_antigo uuid not null,
  tipo text not null check (tipo in ('entrada','intervalo_inicio','intervalo_fim','saida')),
  registrado_em timestamptz not null,
  origem text not null,
  observacoes text,
  criado_em timestamptz,
  foreign key (titular_tipo,titular_id) references public.ponto_antigo_pessoas(tipo,id_antigo)
);
create index if not exists ponto_antigo_por_titular_data on public.ponto_antigo_marcacoes(titular_tipo,titular_id,registrado_em,id_antigo);
-- Um vínculo de identidade exige confirmação. A importação não o cria por nome ou por cargo.
create table if not exists public.ponto_antigo_vinculos (
  titular_tipo text not null,
  titular_id uuid not null,
  user_id uuid not null references public.profiles(user_id),
  verificado_por uuid not null references public.profiles(user_id),
  verificado_em timestamptz not null default now(),
  primary key (titular_tipo,titular_id),
  foreign key (titular_tipo,titular_id) references public.ponto_antigo_pessoas(tipo,id_antigo)
);
alter table public.ponto_antigo_pessoas enable row level security;
alter table public.ponto_antigo_marcacoes enable row level security;
alter table public.ponto_antigo_vinculos enable row level security;
revoke all on public.ponto_antigo_pessoas,public.ponto_antigo_marcacoes,public.ponto_antigo_vinculos from public,anon,authenticated;

create or replace function public.ponto_antigo_pessoas_visiveis(p_ator uuid)
returns table(tipo text, id_antigo uuid, nome text, setor_antigo text, cargo text)
language sql stable security definer set search_path='' as $$
  select p.tipo,p.id_antigo,p.nome,p.setor_antigo,p.cargo
  from public.profiles a cross join public.ponto_antigo_pessoas p
  where a.user_id=p_ator and a.ativo and a.role in ('admin_central','analista_arini')
    and (a.role='admin_central' or (
      p.setor_brasil <> 'diretoria' and p.setor_brasil=any(a.setores_gestor)
    ) or exists (
      select from public.ponto_antigo_vinculos v where v.titular_tipo=p.tipo and v.titular_id=p.id_antigo and v.user_id=a.user_id
    ))
$$;
create or replace function public.ponto_antigo_espelho(p_ator uuid,p_tipo text,p_id uuid)
returns table(id_antigo uuid, tipo text, registrado_em timestamptz, origem text)
language sql stable security definer set search_path='' as $$
  select m.id_antigo,m.tipo,m.registrado_em,m.origem
    from public.ponto_antigo_marcacoes m
    where m.titular_tipo=p_tipo and m.titular_id=p_id and exists (
      select from public.ponto_antigo_pessoas_visiveis(p_ator) p where p.tipo=m.titular_tipo and p.id_antigo=m.titular_id
    )
$$;
revoke all on function public.ponto_antigo_pessoas_visiveis(uuid), public.ponto_antigo_espelho(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.ponto_antigo_pessoas_visiveis(uuid), public.ponto_antigo_espelho(uuid,text,uuid) to service_role;
