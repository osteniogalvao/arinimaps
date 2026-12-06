-- Delegação de gestão da Caixa. Os setores e permissões da Matriz ficam no perfil.
create table if not exists public.atendimento_permissoes (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  papel text not null check (papel in ('administrador','bloqueado')),
  atribuido_por uuid references public.profiles(user_id) on delete set null,
  atribuido_em timestamptz not null default now()
);
alter table public.atendimento_permissoes enable row level security;
revoke all on public.atendimento_permissoes from public, anon, authenticated;
grant select, insert, update, delete on public.atendimento_permissoes to service_role;
