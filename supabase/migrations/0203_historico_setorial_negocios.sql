-- Registros históricos consultáveis pela Matriz. Sem gatilhos, notificações ou decisões.
create table public.crm_historico_negocios (
  tabela text not null check (tabela in ('agenda_events','sector_observations','approvals')),
  origem_id uuid not null,
  dados jsonb not null check (jsonb_typeof(dados)='object' and dados ? 'id' and dados->>'id'=origem_id::text),
  ocorrido_em timestamptz not null,
  setores text[] generated always as (
    case when tabela='approvals' then array['administrativo','diretoria']
      else array_remove(array[
        case coalesce(dados->>'criado_por_sector',dados->>'autor_sector') when 'admin_central' then 'diretoria' else coalesce(dados->>'criado_por_sector',dados->>'autor_sector') end,
        case coalesce(dados->>'setor_destino',dados->>'target_sector') when 'admin_central' then 'diretoria' else coalesce(dados->>'setor_destino',dados->>'target_sector') end
      ],null) end
  ) stored,
  primary key(tabela,origem_id)
);
create index idx_crm_historico_negocios_data on public.crm_historico_negocios(tabela,ocorrido_em desc,origem_id);
create index idx_crm_historico_negocios_setores on public.crm_historico_negocios using gin(setores);
alter table public.crm_historico_negocios enable row level security;
revoke all on public.crm_historico_negocios from public,anon,authenticated,service_role;
grant select,insert on public.crm_historico_negocios to service_role;
