-- Preferências individuais e de operação. O histórico e as instalações existentes conservam seu comportamento.
alter table public.atendimento_atendentes
  add column som_alerta boolean,
  add column desktop_alerta boolean not null default false;

alter table public.atendimento_menu
  add column ocultar_assinatura boolean not null default false,
  add column som_padrao boolean not null default false;

alter table public.atendimento_filas add column mensagem_satisfacao text
  check (mensagem_satisfacao is null or length(mensagem_satisfacao) between 1 and 450);

create table public.atendimento_passos_conferidos (
  passo text primary key check (passo in ('conta','agentes','canal','horario','respostas','etiquetas')),
  conferido_por uuid references public.profiles(user_id) on delete set null,
  conferido_em timestamptz not null default now()
);
alter table public.atendimento_passos_conferidos enable row level security;
revoke all on table public.atendimento_passos_conferidos from public,anon,authenticated;
grant select, insert, update, delete on table public.atendimento_passos_conferidos to service_role;
