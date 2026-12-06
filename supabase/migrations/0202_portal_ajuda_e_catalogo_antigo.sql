alter table public.atendimento_macros add column if not exists descricao text;
-- Endereços históricos do portal. O corpo continua no cadastro nativo kb_artigos.
create table if not exists public.ajuda_portais_antigos (
  id uuid primary key, slug text not null unique, nome text not null, descricao text, ativo boolean not null
);
create table if not exists public.ajuda_categorias_antigas (
  id uuid primary key, portal_id uuid not null references public.ajuda_portais_antigos(id),
  slug text not null, nome text not null, descricao text, ordem integer not null default 0,
  unique (portal_id,slug), unique (id,portal_id)
);
create table if not exists public.ajuda_artigos_antigos (
  id uuid primary key references public.kb_artigos(id) on delete cascade, portal_id uuid not null references public.ajuda_portais_antigos(id),
  categoria_id uuid, slug text not null, resumo text, ordem integer not null default 0,
  foreign key(categoria_id,portal_id) references public.ajuda_categorias_antigas(id,portal_id), unique(portal_id,slug)
);
-- A cor/nome da etiqueta e o atalho podem ter sido adaptados para não sobrescrever os atuais.
create table if not exists public.atendimento_catalogo_antigo (
  tipo text not null check(tipo in ('artigo','resposta','etiqueta','macro')), id_antigo uuid not null,
  chave_nativa text not null, sha256_origem text not null, primary key(tipo,id_antigo),unique(tipo,chave_nativa)
);
alter table public.ajuda_portais_antigos enable row level security;
alter table public.ajuda_categorias_antigas enable row level security;
alter table public.ajuda_artigos_antigos enable row level security;
alter table public.atendimento_catalogo_antigo enable row level security;
revoke all on public.ajuda_portais_antigos,public.ajuda_categorias_antigas,public.ajuda_artigos_antigos,public.atendimento_catalogo_antigo from public,anon,authenticated;
-- Mesmo usando a chave de servidor, um portal público só resolve textos vigentes.
create or replace function public.ajuda_portal_artigos_publicados(p_portal text)
returns table(id uuid,portal text,portal_slug text,portal_descricao text,categoria text,categoria_slug text,
  slug text,titulo text,resumo text,conteudo text,ordem_categoria integer,ordem integer)
language sql stable security definer set search_path='' as $$
  select a.id,p.nome,p.slug,p.descricao,c.nome,c.slug,t.slug,a.titulo,t.resumo,a.conteudo,c.ordem,t.ordem
  from public.ajuda_portais_antigos p join public.ajuda_artigos_antigos t on t.portal_id=p.id
  join public.kb_artigos a on a.id=t.id left join public.ajuda_categorias_antigas c on c.id=t.categoria_id and c.portal_id=p.id
  where p.ativo and a.status='publicado' and p.slug=p_portal
$$;
revoke all on function public.ajuda_portal_artigos_publicados(text) from public,anon,authenticated;
grant execute on function public.ajuda_portal_artigos_publicados(text) to service_role;
