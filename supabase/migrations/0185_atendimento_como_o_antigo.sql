-- 0185 — Atendimento com o que o atendimento da Arini Negócios tinha e o novo não
-- (comparação visual de 01/12/2026, tela por tela, nos dois sistemas).
--
--  · atendimento_conversas.prioridade      baixa / normal / alta / urgente
--  · atendimento_conversas.participantes   quem segue a conversa (recebe aviso de mensagem nova)
--  · atendimento_conversas.silenciada_por  quem não quer aviso desta conversa
--  · atendimento_bloqueados                contatos bloqueados (mensagem deles não abre conversa)
--  · atendimento_contato_notas             notas do contato (ficam no telefone, não na conversa)
--  · atendimento_etiquetas                 catálogo de etiquetas com cor
--  · atendimento_atendentes                disponibilidade e assinatura de cada atendente
--  · atendimento_menu.auto_resolver_dias   encerra sozinho a conversa parada há X dias
--  · fn_atendimento_auto_resolver()        chamada pelo worker
-- Todas as tabelas: só o servidor lê e grava (service_role).

alter table public.atendimento_conversas add column if not exists prioridade text not null default 'normal';
do $$ begin
  alter table public.atendimento_conversas add constraint atendimento_conversas_prioridade_check
    check (prioridade in ('baixa', 'normal', 'alta', 'urgente'));
exception when duplicate_object then null; end $$;
alter table public.atendimento_conversas add column if not exists participantes uuid[] not null default '{}';
alter table public.atendimento_conversas add column if not exists silenciada_por uuid[] not null default '{}';

create table if not exists public.atendimento_bloqueados (
  telefone text primary key,
  nome text,
  motivo text,
  bloqueado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.atendimento_contato_notas (
  id uuid primary key default gen_random_uuid(),
  telefone text not null,
  texto text not null check (char_length(texto) between 1 and 2000),
  autor uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_atendimento_contato_notas_tel on public.atendimento_contato_notas (telefone, created_at desc);

create table if not exists public.atendimento_etiquetas (
  nome text primary key check (nome ~ '^[a-z0-9à-ú_-]{1,30}$'),
  cor text not null default '#2f7d5b' check (cor ~ '^#[0-9a-fA-F]{6}$'),
  descricao text,
  created_at timestamptz not null default now()
);

create table if not exists public.atendimento_atendentes (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  disponibilidade text not null default 'disponivel' check (disponibilidade in ('disponivel', 'ocupado', 'ausente')),
  assinatura text check (assinatura is null or char_length(assinatura) <= 60),
  assinar boolean not null default false,
  updated_at timestamptz not null default now()
);

-- o histórico da conversa ganha os registros novos; "adiar" (0184) faltava aqui e o histórico do adiamento não era gravado
alter table public.atendimento_eventos drop constraint if exists atendimento_eventos_acao_check;
alter table public.atendimento_eventos add constraint atendimento_eventos_acao_check check (acao in (
  'criada', 'menu', 'reconhecida', 'triagem', 'transferencia', 'assumir', 'devolver', 'resolver', 'reabrir', 'nota',
  'etiquetas', 'lead', 'crm', 'automatica', 'adiar', 'prioridade', 'participantes', 'bloqueio'));

alter table public.atendimento_menu add column if not exists auto_resolver_dias int;
do $$ begin
  alter table public.atendimento_menu add constraint atendimento_menu_auto_resolver_check
    check (auto_resolver_dias is null or auto_resolver_dias between 1 and 90);
exception when duplicate_object then null; end $$;

alter table public.atendimento_bloqueados enable row level security;
alter table public.atendimento_contato_notas enable row level security;
alter table public.atendimento_etiquetas enable row level security;
alter table public.atendimento_atendentes enable row level security;
revoke all on public.atendimento_bloqueados, public.atendimento_contato_notas, public.atendimento_etiquetas,
  public.atendimento_atendentes from anon, authenticated;

-- encerra as conversas sem movimento há auto_resolver_dias (desligado quando nulo)
create or replace function public.fn_atendimento_auto_resolver() returns int
language plpgsql security definer set search_path = public as $$
declare
  dias int;
  n int;
begin
  select auto_resolver_dias into dias from atendimento_menu where id = 1;
  if dias is null then return 0; end if;
  with fechadas as (
    update atendimento_conversas set status = 'resolvida', resolvida_em = now(), nao_lidas = 0
    where status <> 'resolvida' and ultima_mensagem_em < now() - make_interval(days => dias)
      and (adiada_ate is null or adiada_ate < now())
    returning id
  ), ev as (
    insert into atendimento_eventos (conversa_id, acao, texto)
    select id, 'resolver', format('Encerrada sozinha após %s dia(s) sem movimento.', dias) from fechadas
    returning 1
  )
  select count(*) into n from ev;
  return n;
end $$;
revoke all on function public.fn_atendimento_auto_resolver() from public, anon, authenticated;
