create table public.atendimento_widgets (
  id uuid primary key default gen_random_uuid(), titulo text not null, saudacao text not null default '',
  token uuid not null unique default gen_random_uuid(), origens text[] not null check(cardinality(origens) between 1 and 12),
  cor text not null default '#165a41' check(cor ~ '^#[A-Fa-f0-9]{6}$'), posicao text not null check(posicao in ('direita','esquerda')),
  pedir_nome boolean not null default false, ativo boolean not null default false,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.atendimento_widget_sessoes (
  hash text primary key check(hash ~ '^[a-f0-9]{64}$'), widget_id uuid not null references public.atendimento_widgets(id),
  origem text not null, telefone text not null unique, nome text, created_at timestamptz not null default now()
);
create trigger trg_widget_data before update on public.atendimento_widgets for each row execute function public.fn_touch_updated_at();
alter table public.atendimento_widgets enable row level security;
alter table public.atendimento_widget_sessoes enable row level security;
revoke all on public.atendimento_widgets,public.atendimento_widget_sessoes from public,anon,authenticated;
grant select,insert,update,delete on public.atendimento_widgets,public.atendimento_widget_sessoes to service_role;

alter table public.whatsapp_mensagens add column editada_em timestamptz,
  add column edicao_token uuid, add column edicao_solicitada timestamptz, add column edicao_texto text;
alter table public.atendimento_eventos add column editada_em timestamptz;
