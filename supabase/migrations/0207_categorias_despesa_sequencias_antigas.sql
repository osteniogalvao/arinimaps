-- Categorias operacionais do Negócios convivem com o plano de contas e com o centro de custo.
create table if not exists public.despesa_categorias (
  id uuid primary key, nome text unique not null, ativo boolean not null
);
create table if not exists public.imovel_sequencias_antigas (
  tipo text not null,categoria text not null,prefixo text not null,proximo_numero integer not null check(proximo_numero>=1),
  primary key(tipo,categoria)
);
alter table public.despesas add column if not exists categoria_id uuid references public.despesa_categorias(id);
create index if not exists idx_despesa_categoria on public.despesas(categoria_id) where categoria_id is not null;
alter table public.despesa_categorias enable row level security;
alter table public.imovel_sequencias_antigas enable row level security;
revoke all on public.despesa_categorias,public.imovel_sequencias_antigas from public,anon,authenticated;
-- Categoria desativada continua legível no histórico; novas classificações exigem uma ativa.
create or replace function public.validar_categoria_despesa() returns trigger language plpgsql set search_path='' as $$
begin
  if new.categoria_id is not null and (tg_op='INSERT' or new.categoria_id is distinct from old.categoria_id)
    and not exists (select from public.despesa_categorias c where c.id=new.categoria_id and c.ativo) then
    raise exception using errcode='22023',message='Escolha uma categoria de despesa ativa.';
  end if;
  return new;
end $$;
drop trigger if exists trg_categoria_despesa on public.despesas;
create trigger trg_categoria_despesa before insert or update of categoria_id on public.despesas for each row execute function public.validar_categoria_despesa();
