-- A trilha da imobiliária apresenta a ação, a entidade e a data originais.
-- Dados de autenticação, IPs, mensagens e corpos de webhooks ficam fora da consulta.
create table public.crm_auditoria_negocios (
  classe text not null check(classe in ('imobiliaria','atendimento','transferencia','bot','webhook')),
  origem_id text not null, ocorrido_em timestamptz not null, acao text not null, entidade text,
  entidade_id text, setor text, autor_origem uuid, estado integer, duracao_ms integer,
  primary key(classe,origem_id)
);
create index crm_auditoria_negocios_classe_data on public.crm_auditoria_negocios(classe,ocorrido_em desc,origem_id);
alter table public.crm_auditoria_negocios enable row level security;
revoke all on public.crm_auditoria_negocios from public,anon,authenticated,service_role;
grant select,insert on public.crm_auditoria_negocios to service_role;

-- Vínculo pessoal confirmado pela Diretoria durante a migração. Um nome
-- coincidente nunca associa avisos particulares de duas pessoas.
create table public.crm_identidades_negocios (
 origem_id uuid primary key, user_id uuid not null unique references public.profiles(user_id),
 confirmado_em timestamptz not null default now()
);
create table public.crm_avisos_negocios (
 origem_id uuid primary key, usuario_origem uuid, setor text, tipo text, titulo text, mensagem text,
 lida boolean not null, ocorrido_em timestamptz not null
);
create index crm_avisos_negocios_usuario on public.crm_avisos_negocios(usuario_origem,ocorrido_em desc);
alter table public.crm_identidades_negocios enable row level security;
alter table public.crm_avisos_negocios enable row level security;
revoke all on public.crm_avisos_negocios,public.crm_identidades_negocios from public,anon,authenticated,service_role;
grant select on public.crm_identidades_negocios to service_role;
grant select,insert on public.crm_avisos_negocios to service_role;
