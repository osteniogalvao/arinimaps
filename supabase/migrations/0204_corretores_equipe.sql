-- Cadastro de pessoa independente de login, rodízio, parceiro ou assinatura.
create table public.crm_corretores_equipe (
  id uuid primary key default gen_random_uuid(),
  nome text not null check(length(trim(nome))>0), creci text, cpf_cnpj text,
  telefone text, email text, observacoes text,
  usuario_vinculado uuid unique references public.profiles(user_id) on delete set null,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create trigger trg_crm_corretor_data before update on public.crm_corretores_equipe
  for each row execute function public.fn_touch_updated_at();
create function public.fn_crm_corretor_vinculo_interno() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.usuario_vinculado is not null and not exists(select 1 from public.profiles
    where user_id=new.usuario_vinculado and ativo and role in ('admin_central','analista_arini')) then
    raise exception using errcode='23514',message='Escolha uma conta ativa da equipe.';
  end if;
  return new;
end $$;
revoke all on function public.fn_crm_corretor_vinculo_interno() from public,anon,authenticated;
create trigger trg_crm_corretor_vinculo before insert or update of usuario_vinculado on public.crm_corretores_equipe
  for each row execute function public.fn_crm_corretor_vinculo_interno();
alter table public.crm_corretores_equipe enable row level security;
revoke all on public.crm_corretores_equipe from public,anon,authenticated;
grant select,insert,update,delete on public.crm_corretores_equipe to service_role;
