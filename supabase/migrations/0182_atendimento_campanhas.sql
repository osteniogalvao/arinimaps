-- 0182 — Campanhas do atendimento (porte do CRM da Arini Negócios, pedido do
-- Stenio em 30/11/2026: "as campanhas já pode fazer").
--
-- Dois tipos, como no CRM antigo:
--  · disparo: mensagem para os contatos do atendimento que já conversaram com
--    a ARINI pelo WhatsApp, filtrados por setor, perfil, etiqueta e conversa
--    recente. Sai aos poucos (worker → /api/interno/campanhas): intervalo entre
--    mensagens, limite por dia e só em horário comercial, para o número não ser
--    bloqueado. Quem responde "PARAR CAMPANHAS" ganha a etiqueta sem-campanhas
--    e não recebe mais.
--  · site: mensagem "ao vivo" no chat do site, mostrada a quem está numa página
--    (o endereço contém um trecho) há alguns segundos.
-- Só o servidor lê e grava (service_role), como as macros (0179).

create table if not exists public.atendimento_campanhas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 2 and 80),
  tipo text not null default 'disparo' check (tipo in ('disparo', 'site')),
  mensagem text not null check (length(mensagem) between 2 and 1000),
  -- disparo: { setores[], perfis[], etiquetas[], sem_etiquetas[], dias } · site: { url_contem, segundos }
  publico jsonb not null default '{}'::jsonb check (jsonb_typeof(publico) = 'object'),
  status text not null default 'rascunho'
    check (status in ('rascunho', 'agendada', 'enviando', 'pausada', 'concluida', 'cancelada', 'ativa')),
  agendado_para timestamptz,
  limite_dia int not null default 150 check (limite_dia between 1 and 500),
  total int not null default 0,
  enviados int not null default 0,
  falhas int not null default 0,
  ultimo_envio_em timestamptz,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_atendimento_campanhas_status on public.atendimento_campanhas (status, tipo);

-- Um contato por campanha: o público é congelado ao agendar (quem entra depois não recebe).
create table if not exists public.atendimento_campanha_alvos (
  id uuid primary key default gen_random_uuid(),
  campanha_id uuid not null references public.atendimento_campanhas(id) on delete cascade,
  telefone text not null,
  nome text,
  status text not null default 'pendente' check (status in ('pendente', 'enviado', 'falha', 'pulado')),
  erro text,
  enviado_em timestamptz,
  unique (campanha_id, telefone)
);
create index if not exists idx_atendimento_campanha_alvos_fila on public.atendimento_campanha_alvos (campanha_id, status);
create index if not exists idx_atendimento_campanha_alvos_tel on public.atendimento_campanha_alvos (telefone, enviado_em desc);

alter table public.atendimento_campanhas enable row level security;
alter table public.atendimento_campanha_alvos enable row level security;
revoke all on public.atendimento_campanhas from anon, authenticated;
revoke all on public.atendimento_campanha_alvos from anon, authenticated;

-- Reserva o próximo contato de uma campanha em envio, sem dois processos
-- pegarem o mesmo (skip locked). Devolve null quando não há o que enviar.
create or replace function public.fn_campanha_reservar(p_campanha uuid)
returns table (alvo uuid, telefone text, nome text)
language sql security definer set search_path = public as $$
  update public.atendimento_campanha_alvos a set status = 'falha', erro = 'reservado'
  where a.id = (
    select id from public.atendimento_campanha_alvos
    where campanha_id = p_campanha and status = 'pendente'
    order by id limit 1 for update skip locked
  )
  returning a.id, a.telefone, a.nome;
$$;
revoke all on function public.fn_campanha_reservar(uuid) from public, anon, authenticated;
grant execute on function public.fn_campanha_reservar(uuid) to service_role;
