-- Pauta de divulgação, peças e arquivos privados por imóvel. A situação editorial
-- documenta a produção. A publicação no catálogo segue o fluxo da Diretoria.
create table public.crm_mkt_pautas (
 id uuid primary key default gen_random_uuid(),
 property_id uuid unique references public.properties(id) on delete restrict,
 origem_imovel uuid unique, origem_campanha uuid unique, responsavel_origem uuid,
 codigo_origem text, plataformas text[] not null default '{}', formatos text[] not null default '{}',
 situacao_origem text, prevista date, realizada date, pasta text, observacoes text,
 versao integer not null default 1, criada_em timestamptz not null default now(),
 alterada_em timestamptz not null default now(),
 check(property_id is not null or origem_imovel is not null)
);
create table public.crm_mkt_pecas (
 id uuid primary key default gen_random_uuid(), pauta_id uuid not null references public.crm_mkt_pautas(id),
 tipo text not null, titulo text, dia date, publicada boolean not null default false, observacoes text,
 ocultada boolean not null default false, autor_origem uuid, origem_campanha uuid,
 criada_em timestamptz not null default now()
);
create index crm_mkt_pecas_calendario on public.crm_mkt_pecas(dia,pauta_id) where not ocultada;
create table public.crm_mkt_arquivos (
 id uuid primary key default gen_random_uuid(), pauta_id uuid not null references public.crm_mkt_pautas(id),
 fase text not null, tipo text not null, ordem integer not null default 0, caminho text unique,
 sha256 text, tamanho bigint, mime text, nome text, ocultado boolean not null default false,
 autor_origem uuid, origem_campanha uuid, criado_em timestamptz not null default now(),
 check(caminho is null or (tamanho>0 and length(sha256)=64 and mime is not null))
);
create index crm_mkt_arquivos_pauta on public.crm_mkt_arquivos(pauta_id,ordem);
alter table public.crm_mkt_pautas enable row level security;
alter table public.crm_mkt_pecas enable row level security;
alter table public.crm_mkt_arquivos enable row level security;
revoke all on public.crm_mkt_pautas,public.crm_mkt_pecas,public.crm_mkt_arquivos from public,anon,authenticated;
grant select,insert,update on public.crm_mkt_pautas,public.crm_mkt_pecas,public.crm_mkt_arquivos to service_role;
