-- 0189 · Jurídico, etapa 2 (pedido do Stenio, 03/12/2026, "Tudo agora"):
-- editor de documentos (modelos, cláusulas numeradas, campos automáticos,
-- biblioteca de cláusulas, modo sugestão, comentários, versões), modo análise
-- de minuta de advogado, assinatura eletrônica própria (link por signatário)
-- e leitura do texto dos arquivos (OCR) para busca por conteúdo.
-- Depende da 0188 (contratos por etapa e pastas do Jurídico). Idempotente.

-- ------------------------------------------------------------ modelos e cláusulas
-- blocos = [{ "id": "...", "titulo": "...", "texto": "..." }]; {{campo}} vira dado do contrato
create table if not exists public.juridico_modelos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text check (tipo is null or tipo in ('captacao', 'exclusividade', 'venda', 'parceria', 'permuta', 'locacao', 'outro')),
  descricao text,
  blocos jsonb not null default '[]'::jsonb,
  ativo boolean not null default true,
  criado_por uuid references public.profiles(user_id) on delete set null,
  atualizado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.juridico_clausulas (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  texto text not null,
  tags text[] not null default '{}',
  ativo boolean not null default true,
  usos int not null default 0,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------ documentos do editor
create sequence if not exists public.juridico_documento_seq;
create table if not exists public.juridico_documentos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default ('DOC-' || lpad(nextval('public.juridico_documento_seq')::text, 5, '0')),
  titulo text not null,
  modo text not null default 'editavel' check (modo in ('editavel', 'analise')),
  contrato_id uuid references public.contratos_gerais(id) on delete set null,
  property_id uuid references public.properties(id) on delete set null,
  modelo_id uuid references public.juridico_modelos(id) on delete set null,
  arquivo_origem_id uuid references public.juridico_arquivos(id) on delete set null,
  blocos jsonb not null default '[]'::jsonb,
  campos jsonb not null default '{}'::jsonb,      -- valores digitados para campos sem dado no sistema
  status text not null default 'rascunho'
    check (status in ('rascunho', 'em_revisao', 'aprovado', 'enviado_assinatura', 'assinado', 'cancelado')),
  com_quem text not null default 'arini' check (com_quem in ('arini', 'outra_parte')),
  rodada int not null default 1,
  parecer text,
  congelado_em timestamptz,
  editando_por uuid references public.profiles(user_id) on delete set null,
  editando_em timestamptz,
  criado_por uuid references public.profiles(user_id) on delete set null,
  atualizado_por uuid references public.profiles(user_id) on delete set null,
  apagado_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_juridico_documentos_contrato on public.juridico_documentos (contrato_id) where apagado_em is null;

create table if not exists public.juridico_documento_versoes (
  id uuid primary key default gen_random_uuid(),
  documento_id uuid not null references public.juridico_documentos(id) on delete cascade,
  numero int not null,
  blocos jsonb not null,
  campos jsonb not null default '{}'::jsonb,
  nota text,
  por uuid references public.profiles(user_id) on delete set null,
  em timestamptz not null default now(),
  unique (documento_id, numero)
);

create table if not exists public.juridico_comentarios (
  id uuid primary key default gen_random_uuid(),
  documento_id uuid not null references public.juridico_documentos(id) on delete cascade,
  bloco_id text,
  parent_id uuid references public.juridico_comentarios(id) on delete cascade,
  texto text not null,
  por uuid references public.profiles(user_id) on delete set null,
  em timestamptz not null default now(),
  resolvido_em timestamptz,
  resolvido_por uuid references public.profiles(user_id) on delete set null
);
create index if not exists idx_juridico_comentarios_doc on public.juridico_comentarios (documento_id, em);

create table if not exists public.juridico_sugestoes (
  id uuid primary key default gen_random_uuid(),
  documento_id uuid not null references public.juridico_documentos(id) on delete cascade,
  tipo text not null check (tipo in ('alterar', 'inserir', 'remover')),
  bloco_id text,            -- cláusula alterada/removida
  apos_bloco text,          -- inserir: depois desta cláusula (null = no fim)
  titulo_antes text,
  texto_antes text,
  titulo_novo text,
  texto_novo text,
  motivo text,
  status text not null default 'pendente' check (status in ('pendente', 'aceita', 'recusada')),
  por uuid references public.profiles(user_id) on delete set null,
  em timestamptz not null default now(),
  decidido_por uuid references public.profiles(user_id) on delete set null,
  decidido_em timestamptz
);
create index if not exists idx_juridico_sugestoes_doc on public.juridico_sugestoes (documento_id) where status = 'pendente';

-- ------------------------------------------------------------ assinatura eletrônica
-- Assinatura eletrônica (Lei 14.063/2020 e MP 2.200-2/2001, art. 10 §2º): link
-- pessoal por signatário; grava nome e CPF digitados, data e hora, IP, aparelho
-- e o hash SHA-256 do PDF que a pessoa viu. Ao fim, o PDF assinado ganha a
-- página de registro das assinaturas.
create table if not exists public.juridico_assinaturas (
  id uuid primary key default gen_random_uuid(),
  documento_id uuid references public.juridico_documentos(id) on delete set null,
  contrato_id uuid references public.contratos_gerais(id) on delete set null,
  titulo text not null,
  conteudo jsonb not null default '[]'::jsonb,   -- cláusulas já preenchidas, como foram enviadas
  status text not null default 'aberta' check (status in ('aberta', 'concluida', 'cancelada')),
  pdf_path text unique,
  pdf_hash text,
  final_path text unique,
  final_hash text,
  mensagem text,
  prazo date,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  concluida_em timestamptz,
  cancelada_em timestamptz,
  cancelada_por uuid references public.profiles(user_id) on delete set null,
  prazo_avisado boolean not null default false
);
create index if not exists idx_juridico_assinaturas_status on public.juridico_assinaturas (status, created_at desc);

create table if not exists public.juridico_signatarios (
  id uuid primary key default gen_random_uuid(),
  assinatura_id uuid not null references public.juridico_assinaturas(id) on delete cascade,
  ordem int not null default 0,
  nome text not null,
  cpf text,
  email text,
  telefone text,
  papel text not null default 'Parte',
  token uuid not null unique default gen_random_uuid(),
  status text not null default 'pendente' check (status in ('pendente', 'visualizou', 'assinou', 'recusou')),
  enviado_em timestamptz,
  canais text[] not null default '{}',
  visto_em timestamptz,
  assinado_em timestamptz,
  recusado_em timestamptz,
  motivo text,
  nome_digitado text,
  cpf_digitado text,
  hash_conferido text,
  ip text,
  agente text,
  lembretes int not null default 0,
  ultimo_lembrete timestamptz
);
create index if not exists idx_juridico_signatarios_env on public.juridico_signatarios (assinatura_id, ordem);

-- ------------------------------------------------------------ OCR dos arquivos
alter table public.juridico_arquivos add column if not exists texto_ocr text;
alter table public.juridico_arquivos add column if not exists ocr_em timestamptz;
alter table public.juridico_arquivos add column if not exists ocr_erro text;
create index if not exists idx_juridico_arquivos_ocr on public.juridico_arquivos
  using gin (to_tsvector('portuguese', coalesce(nome, '') || ' ' || coalesce(texto_ocr, '')));

-- busca por conteúdo (nome + texto lido), ignorando acentos de forma simples
create or replace function public.fn_juridico_buscar_arquivos(p_termo text) returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from public.juridico_arquivos
   where apagado_em is null and length(trim(coalesce(p_termo, ''))) >= 3
     and (to_tsvector('portuguese', coalesce(nome, '') || ' ' || coalesce(texto_ocr, '')) @@ plainto_tsquery('portuguese', p_termo)
          or texto_ocr ilike '%' || replace(replace(p_termo, '%', ''), '_', '') || '%')
   limit 200
$$;

-- ------------------------------------------------------------ biblioteca inicial
-- Pontos de partida editáveis pela equipe (o Jurídico revisa antes de usar).
insert into public.juridico_clausulas (titulo, texto, tags)
select * from (values
  ('Objeto', 'O presente instrumento tem por objeto {{objeto}}, referente ao imóvel {{imovel.titulo}} (código {{imovel.codigo}}), situado em {{imovel.municipio}}.', array['geral']),
  ('Prazo', 'Este instrumento vigora de {{contrato.inicio}} até {{contrato.validade}}, podendo ser renovado por escrito, mediante acordo entre as partes.', array['geral', 'exclusividade']),
  ('Exclusividade', 'Durante a vigência, o PROPRIETÁRIO concede à ARINI a exclusividade na intermediação do imóvel, comprometendo-se a encaminhar à ARINI todo interessado que o procurar diretamente.', array['exclusividade']),
  ('Remuneração', 'Pela intermediação, a ARINI fará jus à comissão de {{comissao}} sobre o valor efetivo da negociação, devida na assinatura do instrumento de compra e venda ou no recebimento do sinal, o que ocorrer primeiro.', array['exclusividade', 'captacao', 'venda']),
  ('Preço e pagamento', 'O preço total é de {{contrato.valor}}, a ser pago da seguinte forma: {{forma_pagamento}}.', array['venda', 'permuta']),
  ('ITBI e despesas', 'O Imposto de Transmissão de Bens Imóveis (ITBI), as custas de escritura e de registro ficam a cargo do {{responsavel_itbi}}, salvo ajuste diverso por escrito.', array['venda', 'permuta']),
  ('Documentação', 'As partes se obrigam a apresentar, no prazo de {{prazo_documentos}} dias, os documentos pessoais e do imóvel necessários à conferência pelo Jurídico da ARINI.', array['geral']),
  ('Proteção de dados (LGPD)', 'As partes autorizam o tratamento dos seus dados pessoais exclusivamente para a execução deste instrumento, nos termos da Lei nº 13.709/2018 (LGPD).', array['geral', 'lgpd']),
  ('Assinatura eletrônica', 'As partes reconhecem como válida a assinatura deste instrumento por meio eletrônico, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001 e da Lei nº 14.063/2020.', array['geral']),
  ('Foro', 'Fica eleito o foro da comarca de {{foro}} para dirimir quaisquer dúvidas oriundas deste instrumento.', array['geral'])
) as v(titulo, texto, tags)
where not exists (select 1 from public.juridico_clausulas);

insert into public.juridico_modelos (nome, tipo, descricao, blocos)
select 'Termo de exclusividade (modelo inicial)', 'exclusividade',
  'Ponto de partida. O Jurídico revisa o texto antes do primeiro uso.',
  jsonb_build_array(
    jsonb_build_object('id', 'qualificacao', 'titulo', 'Das partes', 'texto', 'De um lado, {{proprietario.nome}}, doravante PROPRIETÁRIO; de outro, {{arini.nome}}, inscrita no CNPJ sob o nº {{arini.cnpj}}, doravante ARINI.'),
    jsonb_build_object('id', 'objeto', 'titulo', 'Do objeto', 'texto', 'O PROPRIETÁRIO concede à ARINI a exclusividade na intermediação da venda do imóvel {{imovel.titulo}} (código {{imovel.codigo}}), situado em {{imovel.municipio}}, pelo valor de {{contrato.valor}}.'),
    jsonb_build_object('id', 'prazo', 'titulo', 'Do prazo', 'texto', 'A exclusividade vigora de {{contrato.inicio}} até {{contrato.validade}}.'),
    jsonb_build_object('id', 'comissao', 'titulo', 'Da remuneração', 'texto', 'Concretizada a venda, a ARINI fará jus à comissão de {{comissao}} sobre o valor efetivo da negociação.'),
    jsonb_build_object('id', 'assinatura', 'titulo', 'Da assinatura eletrônica', 'texto', 'As partes reconhecem como válida a assinatura deste instrumento por meio eletrônico, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001 e da Lei nº 14.063/2020.'),
    jsonb_build_object('id', 'foro', 'titulo', 'Do foro', 'texto', 'Fica eleito o foro da comarca de {{foro}}.')
  )
where not exists (select 1 from public.juridico_modelos);

-- ------------------------------------------------------------ segurança
alter table public.juridico_modelos enable row level security;
alter table public.juridico_clausulas enable row level security;
alter table public.juridico_documentos enable row level security;
alter table public.juridico_documento_versoes enable row level security;
alter table public.juridico_comentarios enable row level security;
alter table public.juridico_sugestoes enable row level security;
alter table public.juridico_assinaturas enable row level security;
alter table public.juridico_signatarios enable row level security;
revoke all on public.juridico_modelos, public.juridico_clausulas, public.juridico_documentos, public.juridico_documento_versoes,
  public.juridico_comentarios, public.juridico_sugestoes, public.juridico_assinaturas, public.juridico_signatarios
  from anon, authenticated;
revoke all on function public.fn_juridico_buscar_arquivos(text) from public, anon, authenticated;
