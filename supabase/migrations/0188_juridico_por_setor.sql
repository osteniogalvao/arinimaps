-- 0188: Jurídico por setor (documentos do Carlos, 02/12/2026: "Setor 02
-- Jurídico", "Anexo Documentos do Jurídico" e "Setor 01 Diretoria corrigido").
--
--  · contratos_gerais ganha ETAPA (Entrada → Em análise → Pendências →
--    Aprovado → Enviado para assinar → Ativo → Encerrado), locação como
--    categoria, controle do ITBI, situação do contrato (Arini redige /
--    advogados / conferência), advogados das partes e aviso de vencimento.
--  · contratos_historico: quem moveu, de onde para onde, quando e por quê
--    (também as mudanças do ITBI e dos documentos entregues).
--  · contratos_documentos: lista de documentos necessários por contrato,
--    com "entregue" (data, quem marcou e arquivo).
--  · juridico_checklist_modelos: lista modelo por tipo de contrato, editável.
--  · juridico_pastas / juridico_arquivos: árvore de pastas do Jurídico
--    (subpastas ilimitadas, lixeira, modo Editável / Análise / Leitura).
--  · juridico_entrada: fila "Entrada / A conferir", alimentada sozinha
--    quando chegam documentos de clientes ou de imóveis.
--  · ponto_ajustes: atestado médico com período e anexo (PDF ou foto), que o
--    gestor do setor e a Diretoria podem abrir (correção do Carlos).
--
-- Idempotente: pode rodar mais de uma vez.

-- ------------------------------------------------------------ contratos
alter table public.contratos_gerais drop constraint if exists contratos_gerais_tipo_check;
alter table public.contratos_gerais add constraint contratos_gerais_tipo_check
  check (tipo in ('captacao', 'exclusividade', 'venda', 'parceria', 'permuta', 'locacao', 'outro'));

alter table public.contratos_gerais add column if not exists etapa text not null default 'entrada';
alter table public.contratos_gerais drop constraint if exists contratos_gerais_etapa_check;
alter table public.contratos_gerais add constraint contratos_gerais_etapa_check
  check (etapa in ('entrada', 'em_analise', 'pendencias', 'aprovado', 'enviado_assinatura', 'ativo', 'encerrado'));
alter table public.contratos_gerais add column if not exists etapa_em timestamptz not null default now();
alter table public.contratos_gerais add column if not exists itbi_status text;
alter table public.contratos_gerais drop constraint if exists contratos_gerais_itbi_check;
alter table public.contratos_gerais add constraint contratos_gerais_itbi_check
  check (itbi_status is null or itbi_status in ('a_emitir', 'emitida', 'pago', 'isento'));
alter table public.contratos_gerais add column if not exists situacao text;
alter table public.contratos_gerais drop constraint if exists contratos_gerais_situacao_check;
alter table public.contratos_gerais add constraint contratos_gerais_situacao_check
  check (situacao is null or situacao in ('arini_redige', 'advogados', 'conferencia'));
alter table public.contratos_gerais add column if not exists advogados text;
alter table public.contratos_gerais add column if not exists aviso_dias int;
alter table public.contratos_gerais drop constraint if exists contratos_gerais_aviso_check;
alter table public.contratos_gerais add constraint contratos_gerais_aviso_check
  check (aviso_dias is null or aviso_dias between 1 and 365);

-- contratos que já existiam: etapa tirada da situação da assinatura (só na 1ª vez)
update public.contratos_gerais set etapa = case status
    when 'assinado' then 'ativo' when 'enviado' then 'enviado_assinatura' when 'cancelado' then 'encerrado' else 'entrada' end
  where etapa = 'entrada' and status <> 'rascunho';
update public.contratos_gerais set itbi_status = 'a_emitir' where itbi_status is null and tipo in ('venda', 'permuta');

create index if not exists idx_contratos_gerais_etapa on public.contratos_gerais (etapa, tipo);

create table if not exists public.contratos_historico (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos_gerais(id) on delete cascade,
  tipo text not null default 'etapa' check (tipo in ('etapa', 'itbi', 'documento', 'renovacao', 'nota')),
  de text,
  para text,
  motivo text,
  por uuid references public.profiles(user_id) on delete set null,
  em timestamptz not null default now()
);
create index if not exists idx_contratos_historico on public.contratos_historico (contrato_id, em desc);

create table if not exists public.contratos_documentos (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos_gerais(id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 120),
  ordem int not null default 0,
  entregue boolean not null default false,
  entregue_em timestamptz,
  entregue_por uuid references public.profiles(user_id) on delete set null,
  arquivo_path text,
  arquivo_nome text,
  created_at timestamptz not null default now()
);
create index if not exists idx_contratos_documentos on public.contratos_documentos (contrato_id, ordem);

create table if not exists public.juridico_checklist_modelos (
  tipo text primary key check (tipo in ('captacao', 'exclusividade', 'venda', 'parceria', 'permuta', 'locacao', 'outro')),
  itens text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(user_id) on delete set null
);
insert into public.juridico_checklist_modelos (tipo, itens) values
  ('captacao', array['RG ou CNH do proprietário', 'CPF do proprietário', 'Certidão de estado civil', 'Matrícula atualizada', 'Autorização de venda assinada', 'Autorização de divulgação assinada']),
  ('exclusividade', array['RG ou CNH do proprietário', 'CPF do proprietário', 'Certidão de estado civil', 'Anuência do cônjuge (se casado)', 'Matrícula atualizada', 'Termo de exclusividade assinado', 'Autorização de divulgação assinada']),
  ('venda', array['RG/CPF do vendedor', 'RG/CPF do comprador', 'Certidão de estado civil das partes', 'Matrícula atualizada', 'Certidão de ônus e ações', 'IPTU ou ITR e CCIR', 'Certidões negativas das partes', 'Guia e comprovante do ITBI']),
  ('permuta', array['RG/CPF das partes', 'Certidão de estado civil das partes', 'Matrícula atualizada dos dois imóveis', 'Certidão de ônus e ações', 'IPTU ou ITR e CCIR', 'Certidões negativas das partes', 'Guia e comprovante do ITBI']),
  ('locacao', array['RG/CPF do locador', 'RG/CPF do locatário', 'Comprovante de renda do locatário', 'Comprovante de residência', 'Matrícula ou IPTU do imóvel', 'Documento da garantia (fiador, caução ou seguro)', 'Termo de vistoria']),
  ('parceria', array['Contrato social ou CRECI do parceiro', 'Documento do representante', 'Dados bancários para a comissão']),
  ('outro', array[]::text[])
on conflict (tipo) do nothing;

-- contrato novo já nasce com a lista de documentos do seu tipo
create or replace function public.fn_contrato_documentos_padrao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.contratos_documentos (contrato_id, nome, ordem)
  select new.id, item, ord::int from public.juridico_checklist_modelos m, unnest(m.itens) with ordinality as t(item, ord)
   where m.tipo = new.tipo;
  insert into public.contratos_historico (contrato_id, tipo, para, por) values (new.id, 'etapa', new.etapa, new.criado_por);
  return new;
exception when others then return new;
end $$;
drop trigger if exists trg_contrato_documentos_padrao on public.contratos_gerais;
create trigger trg_contrato_documentos_padrao after insert on public.contratos_gerais
  for each row execute function public.fn_contrato_documentos_padrao();

-- contratos em andamento que ainda não têm lista: recebem a do tipo
insert into public.contratos_documentos (contrato_id, nome, ordem)
select c.id, t.item, t.ord::int
  from public.contratos_gerais c
  join public.juridico_checklist_modelos m on m.tipo = c.tipo
  cross join lateral unnest(m.itens) with ordinality as t(item, ord)
 where c.etapa <> 'encerrado'
   and not exists (select 1 from public.contratos_documentos d where d.contrato_id = c.id);

-- ------------------------------------------------------------ pastas
create table if not exists public.juridico_pastas (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.juridico_pastas(id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 80),
  cor text,
  ordem int not null default 0,
  padrao boolean not null default false,
  criado_por uuid references public.profiles(user_id) on delete set null,
  apagado_em timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_juridico_pastas_parent on public.juridico_pastas (parent_id);

create table if not exists public.juridico_arquivos (
  id uuid primary key default gen_random_uuid(),
  pasta_id uuid references public.juridico_pastas(id) on delete set null,
  nome text not null,
  storage_path text not null unique,
  mime text,
  tamanho bigint,
  modo text not null default 'leitura' check (modo in ('editavel', 'analise', 'leitura')),
  status text not null default 'recebido' check (status in ('rascunho', 'em_revisao', 'aprovado', 'enviado_assinatura', 'assinado', 'recebido', 'conferido', 'pendente', 'vencido')),
  property_id uuid references public.properties(id) on delete set null,
  contrato_id uuid references public.contratos_gerais(id) on delete set null,
  enviado_por uuid references public.profiles(user_id) on delete set null,
  apagado_em timestamptz,
  apagado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_juridico_arquivos_pasta on public.juridico_arquivos (pasta_id) where apagado_em is null;

-- pastas padrão (Setor 02 §4), só se ainda não houver nenhuma
do $$
declare raiz uuid; nome_raiz text; sub text;
  arvore jsonb := '[
    ["Contratos", ["Captação e exclusividade", "Compra e venda", "Permuta", "Parcerias", "Locação"]],
    ["Imóveis", []],
    ["Clientes e negociações", ["Propostas e contrapropostas", "Minutas em andamento", "Documentos dos compradores"]],
    ["Societário e institucional", ["Contrato social e alterações", "Transferência de participação", "Alvarás e licenças"]],
    ["LGPD e termos", ["Termos de uso", "Política de privacidade", "Pedidos de titulares", "Autorizações"]],
    ["Modelos", []],
    ["Processos e consultivo", ["Ações", "Notificações", "Pareceres"]],
    ["Arquivo morto", []]
  ]';
  i int; j int;
begin
  if exists (select 1 from public.juridico_pastas) then return; end if;
  for i in 0 .. jsonb_array_length(arvore) - 1 loop
    nome_raiz := arvore->i->>0;
    insert into public.juridico_pastas (nome, ordem, padrao) values (nome_raiz, i, true) returning id into raiz;
    for j in 0 .. jsonb_array_length(arvore->i->1) - 1 loop
      sub := arvore->i->1->>j;
      insert into public.juridico_pastas (parent_id, nome, ordem, padrao) values (raiz, sub, j, true);
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------ entrada / a conferir
create table if not exists public.juridico_entrada (
  id uuid primary key default gen_random_uuid(),
  origem text not null check (origem in ('documento_cliente', 'documento_imovel', 'manual')),
  property_id uuid references public.properties(id) on delete cascade,
  cliente_nome text,
  cliente_telefone text,
  titulo text not null,
  documentos int not null default 1,
  enviado_por uuid references public.profiles(user_id) on delete set null,
  status text not null default 'nova' check (status in ('nova', 'em_conferencia', 'pendente', 'aprovada', 'ressalva')),
  motivo text,
  responsavel uuid references public.profiles(user_id) on delete set null,
  prazo date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_juridico_entrada_status on public.juridico_entrada (status, created_at);

create table if not exists public.juridico_entrada_historico (
  id uuid primary key default gen_random_uuid(),
  entrada_id uuid not null references public.juridico_entrada(id) on delete cascade,
  de text, para text, motivo text,
  por uuid references public.profiles(user_id) on delete set null,
  em timestamptz not null default now()
);

-- avisa a equipe do Jurídico no sino (uma vez por tarefa)
create or replace function public.fn_juridico_avisar_entrada(p_id uuid, p_titulo text) returns void
language plpgsql security definer set search_path = public as $$
declare u record;
begin
  for u in select user_id from public.profiles
     where ativo is not false and role in ('admin_central', 'analista_arini')
       and (role = 'admin_central' or 'juridico' = any(coalesce(setores, '{}')))
  loop
    perform public.fn_notificar(u.user_id, 'info', 'Documento para conferir', p_titulo, '/admin/juridico/entrada', 'juridico_entrada:' || p_id);
  end loop;
exception when others then null; -- aviso nunca derruba o cadastro
end $$;

-- agrupa: vários documentos do mesmo cliente/imóvel ainda em aberto viram uma tarefa só
create or replace function public.fn_juridico_entrada_doc_cliente() returns trigger
language plpgsql security definer set search_path = public as $$
declare t uuid; v_titulo text;
begin
  select id into t from public.juridico_entrada
   where origem = 'documento_cliente' and status in ('nova', 'em_conferencia', 'pendente')
     and ((new.cliente_telefone is not null and cliente_telefone = new.cliente_telefone)
       or (new.cliente_telefone is null and lower(cliente_nome) = lower(new.cliente_nome)))
   limit 1;
  if t is not null then
    update public.juridico_entrada set documentos = documentos + 1, updated_at = now(),
      status = case when status = 'pendente' then 'nova' else status end where id = t;
    return new;
  end if;
  v_titulo := 'Documentos de ' || new.cliente_nome;
  insert into public.juridico_entrada (origem, property_id, cliente_nome, cliente_telefone, titulo, enviado_por)
    values ('documento_cliente', new.property_id, new.cliente_nome, new.cliente_telefone, v_titulo, new.criado_por) returning id into t;
  perform public.fn_juridico_avisar_entrada(t, v_titulo);
  return new;
exception when others then return new;
end $$;
drop trigger if exists trg_juridico_entrada_doc_cliente on public.crm_documentos_clientes;
create trigger trg_juridico_entrada_doc_cliente after insert on public.crm_documentos_clientes
  for each row execute function public.fn_juridico_entrada_doc_cliente();

create or replace function public.fn_juridico_entrada_doc_imovel() returns trigger
language plpgsql security definer set search_path = public as $$
declare t uuid; v_titulo text; cod text;
begin
  -- fotos e arquivos técnicos não são do Jurídico
  if new.tipo in ('dwg', 'dxf', 'kml', 'foto') then return new; end if;
  select id into t from public.juridico_entrada
   where origem = 'documento_imovel' and property_id = new.property_id and status in ('nova', 'em_conferencia', 'pendente') limit 1;
  if t is not null then
    update public.juridico_entrada set documentos = documentos + 1, updated_at = now(),
      status = case when status = 'pendente' then 'nova' else status end where id = t;
    return new;
  end if;
  select coalesce(p.codigo || ' · ', '') || coalesce(p.titulo, '') into cod from public.properties p where p.id = new.property_id;
  v_titulo := 'Documentos do imóvel ' || coalesce(cod, '');
  insert into public.juridico_entrada (origem, property_id, titulo, enviado_por)
    values ('documento_imovel', new.property_id, v_titulo, new.enviado_por) returning id into t;
  perform public.fn_juridico_avisar_entrada(t, v_titulo);
  return new;
exception when others then return new;
end $$;
drop trigger if exists trg_juridico_entrada_doc_imovel on public.property_documents;
create trigger trg_juridico_entrada_doc_imovel after insert on public.property_documents
  for each row execute function public.fn_juridico_entrada_doc_imovel();

-- ------------------------------------------------------------ rotina (worker, a cada rodada da Central)
-- Aviso de exclusividade vencendo (Setor 02 §17): sino para o Jurídico na
-- antecedência configurada e de novo a 30, 15 e 7 dias e no vencimento. A
-- chave da notificação evita repetir o mesmo aviso.
create or replace function public.fn_juridico_rotina() returns int
language plpgsql security definer set search_path = public as $$
declare c record; u record; padrao int; d int; marco int; n int := 0;
begin
  select coalesce((select (valor #>> '{}')::int from public.settings where chave = 'juridico_aviso_exclusividade_dias'), 60) into padrao;
  for c in select id, codigo, partes, validade, coalesce(aviso_dias, padrao) as aviso from public.contratos_gerais
            where tipo = 'exclusividade' and etapa <> 'encerrado' and validade is not null
              and validade <= current_date + coalesce(aviso_dias, padrao)
  loop
    d := c.validade - current_date;
    marco := case when d < 0 then 0 when d <= 7 then 7 when d <= 15 then 15 when d <= 30 then 30 else c.aviso end;
    for u in select user_id from public.profiles
       where ativo is not false and role in ('admin_central', 'analista_arini')
         and (role = 'admin_central' or 'juridico' = any(coalesce(setores, '{}')))
    loop
      perform public.fn_notificar(u.user_id, case when d <= 7 then 'critico' else 'atencao' end,
        case when d < 0 then 'Exclusividade vencida: ' || c.codigo else 'Exclusividade vence em ' || d || ' dia(s): ' || c.codigo end,
        c.partes, '/admin/juridico/contratos/' || c.id, 'exclusividade_vence:' || c.id || ':' || c.validade || ':' || marco);
    end loop;
    n := n + 1;
  end loop;
  return n;
exception when others then return 0;
end $$;
revoke all on function public.fn_juridico_rotina() from public, anon, authenticated;

-- ------------------------------------------------------------ atestado no ponto
alter table public.ponto_ajustes add column if not exists data_fim date;
alter table public.ponto_ajustes add column if not exists anexo_path text;
alter table public.ponto_ajustes add column if not exists anexo_nome text;
alter table public.ponto_ajustes drop constraint if exists ponto_ajustes_tipo_check;
alter table public.ponto_ajustes add constraint ponto_ajustes_tipo_check
  check (tipo in ('incluir', 'desconsiderar', 'abono', 'atestado'));

-- ------------------------------------------------------------ segurança
alter table public.contratos_historico enable row level security;
alter table public.contratos_documentos enable row level security;
alter table public.juridico_checklist_modelos enable row level security;
alter table public.juridico_pastas enable row level security;
alter table public.juridico_arquivos enable row level security;
alter table public.juridico_entrada enable row level security;
alter table public.juridico_entrada_historico enable row level security;
revoke all on public.contratos_historico, public.contratos_documentos, public.juridico_checklist_modelos,
  public.juridico_pastas, public.juridico_arquivos, public.juridico_entrada, public.juridico_entrada_historico
  from anon, authenticated;
revoke all on function public.fn_juridico_avisar_entrada(uuid, text) from public, anon, authenticated;

-- antecedência padrão do aviso de exclusividade (60, 30, 15 e 7 dias; ajustável)
insert into public.settings (chave, valor) values ('juridico_aviso_exclusividade_dias', '60'::jsonb)
  on conflict (chave) do nothing;
