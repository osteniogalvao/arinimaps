-- 0184 — Cadastros do CRM da Arini Negócios que faltavam no CRM novo
-- (auditoria de 01/12/2026). Todos entram pela tela genérica de cadastros
-- (/admin/registros/[recurso]) e só o servidor lê e grava (service_role).
--
--  · crm_parceiros            corretor parceiro, sem login no sistema
--  · crm_proprietarios_equipe proprietário cadastrado pela equipe (sem conta no site)
--  · crm_documentos_clientes  documentos de cada cliente (link + situação)
--  · comissoes_avulsas        comissão de parceria, indicação ou serviço, fora de uma venda
--  · contratos_gerais         captação, exclusividade, venda, parceria, permuta (com assinatura)
--  · atendimento_conversas.adiada_ate / adiada_em   "adiar conversa" do Atendimento

create table if not exists public.crm_parceiros (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  creci text,
  imobiliaria text,
  telefone text,
  email text,
  cidade text,
  observacoes text,
  ativo boolean not null default true,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists trg_crm_parceiros_touch on public.crm_parceiros;
create trigger trg_crm_parceiros_touch before update on public.crm_parceiros for each row execute function fn_touch_updated_at();

create table if not exists public.crm_proprietarios_equipe (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  telefone text,
  email text,
  cidade text,
  property_id uuid references public.properties(id) on delete set null,
  responsavel uuid references public.profiles(user_id) on delete set null,
  observacoes text,
  ativo boolean not null default true,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists trg_crm_proprietarios_equipe_touch on public.crm_proprietarios_equipe;
create trigger trg_crm_proprietarios_equipe_touch before update on public.crm_proprietarios_equipe for each row execute function fn_touch_updated_at();

create table if not exists public.crm_documentos_clientes (
  id uuid primary key default gen_random_uuid(),
  cliente_nome text not null,
  cliente_telefone text,
  tipo text not null default 'outro' check (tipo in ('documento_pessoal', 'comprovante_residencia', 'comprovante_renda', 'certidao', 'contrato', 'procuracao', 'outro')),
  descricao text,
  link text,
  property_id uuid references public.properties(id) on delete set null,
  status text not null default 'pendente' check (status in ('pendente', 'entregue', 'assinado', 'cancelado')),
  responsavel uuid references public.profiles(user_id) on delete set null,
  observacoes text,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_crm_documentos_clientes_tel on public.crm_documentos_clientes (cliente_telefone);
drop trigger if exists trg_crm_documentos_clientes_touch on public.crm_documentos_clientes;
create trigger trg_crm_documentos_clientes_touch before update on public.crm_documentos_clientes for each row execute function fn_touch_updated_at();

create sequence if not exists public.comissao_avulsa_seq;
create table if not exists public.comissoes_avulsas (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default ('CA-' || lpad(nextval('public.comissao_avulsa_seq')::text, 5, '0')),
  descricao text not null,
  beneficiario_tipo text not null default 'parceiro' check (beneficiario_tipo in ('captador', 'corretor', 'parceiro', 'imobiliaria', 'outro')),
  beneficiario_nome text not null,
  parceiro_id uuid references public.crm_parceiros(id) on delete set null,
  property_id uuid references public.properties(id) on delete set null,
  valor numeric(14,2) not null check (valor >= 0),
  percentual numeric(6,2) check (percentual is null or percentual between 0 and 100),
  perc_empresa numeric(6,2) check (perc_empresa is null or perc_empresa between 0 and 100),
  perc_terceiros numeric(6,2) check (perc_terceiros is null or perc_terceiros between 0 and 100),
  data_inicio date,
  data_fechamento date,
  conta_bancaria_id uuid references public.contas_bancarias(id) on delete set null,
  status text not null default 'a_pagar' check (status in ('a_pagar', 'paga', 'cancelada')),
  pago_em date,
  observacoes text,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists trg_comissoes_avulsas_touch on public.comissoes_avulsas;
create trigger trg_comissoes_avulsas_touch before update on public.comissoes_avulsas for each row execute function fn_touch_updated_at();

create sequence if not exists public.contrato_geral_seq;
create table if not exists public.contratos_gerais (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default ('CT-' || lpad(nextval('public.contrato_geral_seq')::text, 5, '0')),
  tipo text not null check (tipo in ('captacao', 'exclusividade', 'venda', 'parceria', 'permuta', 'outro')),
  property_id uuid references public.properties(id) on delete set null,
  partes text not null,
  valor numeric(14,2) check (valor is null or valor >= 0),
  inicio date,
  validade date,
  link text,
  status text not null default 'rascunho' check (status in ('rascunho', 'enviado', 'assinado', 'cancelado')),
  assinado_em date,
  responsavel uuid references public.profiles(user_id) on delete set null,
  observacoes text,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_contratos_gerais_validade on public.contratos_gerais (validade) where status <> 'cancelado';
drop trigger if exists trg_contratos_gerais_touch on public.contratos_gerais;
create trigger trg_contratos_gerais_touch before update on public.contratos_gerais for each row execute function fn_touch_updated_at();

alter table public.crm_parceiros enable row level security;
alter table public.crm_proprietarios_equipe enable row level security;
alter table public.crm_documentos_clientes enable row level security;
alter table public.comissoes_avulsas enable row level security;
alter table public.contratos_gerais enable row level security;
revoke all on public.crm_parceiros, public.crm_proprietarios_equipe, public.crm_documentos_clientes,
  public.comissoes_avulsas, public.contratos_gerais from anon, authenticated;

-- adiar conversa: some das filas até a data, ou até o cliente escrever de novo
alter table public.atendimento_conversas add column if not exists adiada_ate timestamptz;
alter table public.atendimento_conversas add column if not exists adiada_em timestamptz;
