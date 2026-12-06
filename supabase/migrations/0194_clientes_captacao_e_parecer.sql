-- O padrão de properties.codigo também precisa funcionar sob search_path vazio.
create or replace function public.fn_next_property_codigo() returns text language sql set search_path = '' as
  $$ select 'AIB-' || lpad(nextval('public.property_codigo_seq'::regclass)::text,6,'0') $$;

-- Cadastros internos da imobiliária e vínculo explícito com os imóveis já integrados.
create table public.crm_clientes_equipe (
  id uuid primary key default gen_random_uuid(),
  origem_negocios_id uuid unique,
  nome text not null check (length(trim(nome)) > 0),
  tipo text not null check (tipo in ('comprador','vendedor','locatario','locador','proprietario','fornecedor','parceiro','investidor','outro')),
  cpf_cnpj text, telefone text, whatsapp text, email text, endereco text, cidade text, uf text,
  observacoes text, ativo boolean not null default true,
  criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.crm_proprietarios_equipe add column origem_negocios_id uuid unique, add column cpf_cnpj text;
alter table public.crm_documentos_clientes add column cliente_id uuid references public.crm_clientes_equipe(id), add column arquivo_privado text;
create index idx_crm_documentos_cliente_id on public.crm_documentos_clientes(cliente_id) where cliente_id is not null;
create table public.crm_negocios_imoveis (
  origem_id uuid primary key, property_id uuid not null unique references public.properties(id)
);
-- Cópias privadas de fotos que ficaram somente na origem. Usam a identidade
-- histórica inclusive quando o respectivo rascunho ainda depende de conferência.
create table public.crm_negocios_materiais (
  id uuid primary key, origem_imovel uuid not null, finalidade text not null check (finalidade in ('capa','galeria')),
  storage_path text not null unique, sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  tamanho bigint not null check (tamanho > 0), criado_em timestamptz not null default now()
);
create index idx_crm_negocios_materiais_origem on public.crm_negocios_materiais(origem_imovel);
alter table public.crm_negocios_materiais enable row level security;
revoke all on public.crm_negocios_materiais from public,anon,authenticated;
grant select,insert,update,delete on public.crm_negocios_materiais to service_role;

create table public.crm_imovel_partes (
  id uuid primary key default gen_random_uuid(), property_id uuid not null references public.properties(id),
  cliente_id uuid references public.crm_clientes_equipe(id),
  proprietario_id uuid references public.crm_proprietarios_equipe(id),
  papel text not null check (papel in ('comprador','vendedor','locatario','locador','proprietario','fornecedor','parceiro','investidor','outro')),
  observacao text, criado_por uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(cliente_id,proprietario_id)=1),
  unique(property_id,cliente_id,papel), unique(property_id,proprietario_id,papel)
);
create table public.crm_pareceres_imovel (
  property_id uuid primary key references public.properties(id),
  status text not null check (status in ('nao_iniciado','em_analise','pendente','aprovado','reprovado')),
  matricula_atualizada boolean not null, tem_onus boolean not null, apto_juridicamente boolean not null,
  observacoes text not null default '', responsavel uuid references public.profiles(user_id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger trg_cliente_touch before update on public.crm_clientes_equipe
  for each row execute function public.fn_touch_updated_at();
create trigger trg_parecer_touch before update on public.crm_pareceres_imovel
  for each row execute function public.fn_touch_updated_at();
alter table public.crm_clientes_equipe enable row level security;
alter table public.crm_negocios_imoveis enable row level security;
alter table public.crm_imovel_partes enable row level security;
alter table public.crm_pareceres_imovel enable row level security;
revoke all on public.crm_clientes_equipe,public.crm_negocios_imoveis,public.crm_imovel_partes,public.crm_pareceres_imovel from public,anon,authenticated;
grant select,insert,update,delete on public.crm_clientes_equipe,public.crm_negocios_imoveis,public.crm_imovel_partes,public.crm_pareceres_imovel to service_role;

-- Chave usada pela própria integração Negócios ↔ Brasil. Impede duplicação concorrente.
create unique index uq_properties_negocios_codigo on public.properties ((caracteristicas->>'origem_codigo'))
  where caracteristicas->>'origem'='arini_negocios' and nullif(caracteristicas->>'origem_codigo','') is not null;

insert into public.crm_clientes_equipe (origem_negocios_id,nome,tipo,cpf_cnpj,telefone,whatsapp,email,endereco,cidade,uf,observacoes,ativo,created_at)
select id_antigo,dados->>'nome',coalesce(nullif(dados->>'tipo',''),'outro'),dados->>'cpf_cnpj',dados->>'telefone',
  dados->>'whatsapp',dados->>'email',dados->>'endereco',dados->>'cidade',dados->>'uf',dados->>'observacoes',
  coalesce((dados->>'ativo')::boolean,true),coalesce(criado_em_antigo,now())
from public.crm_antigo_registros where tabela='clients' and nullif(trim(dados->>'nome'),'') is not null
on conflict (origem_negocios_id) do nothing;

-- Um proprietário já cadastrado manualmente só se une por documento único.
-- Coincidência de nome não prova identidade. O arquivo de origem permanece intacto.
with pares as (
  select a.id_antigo,p.id,count(*) over(partition by a.id_antigo) por_origem,count(*) over(partition by p.id) por_destino
  from public.crm_antigo_registros a join public.crm_proprietarios_equipe p
  on nullif(regexp_replace(a.dados->>'cpf_cnpj','[^0-9]','','g'),'')=nullif(regexp_replace(p.cpf_cnpj,'[^0-9]','','g'),'')
  where a.tabela='owners' and p.origem_negocios_id is null
)
update public.crm_proprietarios_equipe p set origem_negocios_id=c.id_antigo from pares c
where c.id=p.id and c.por_origem=1 and c.por_destino=1;
insert into public.crm_proprietarios_equipe(origem_negocios_id,nome,cpf_cnpj,telefone,email,observacoes,created_at)
select id_antigo,dados->>'nome',dados->>'cpf_cnpj',dados->>'telefone',dados->>'email',dados->>'observacoes',coalesce(criado_em_antigo,now())
from public.crm_antigo_registros where tabela='owners' and nullif(trim(dados->>'nome'),'') is not null
on conflict (origem_negocios_id) do nothing;

create function public.fn_crm_vincular_imovel_negocios(p_origem uuid, p_imovel uuid) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.crm_negocios_imoveis(origem_id,property_id) values(p_origem,p_imovel) on conflict(origem_id) do nothing;
  if not exists(select 1 from public.crm_negocios_imoveis where origem_id=p_origem and property_id=p_imovel) then
    raise exception 'O cadastro de origem já está associado a outro imóvel.';
  end if;
  insert into public.crm_imovel_partes(property_id,cliente_id,papel,observacao,created_at)
  select p_imovel,c.id,v.dados->>'papel',v.dados->>'observacao',coalesce(v.criado_em_antigo,now())
  from public.crm_antigo_registros v join public.crm_clientes_equipe c on c.origem_negocios_id::text=v.dados->>'client_id'
  where v.tabela='property_clients' and v.dados->>'property_id'=p_origem::text
  on conflict (property_id,cliente_id,papel) do nothing;
  insert into public.crm_imovel_partes(property_id,proprietario_id,papel)
  select p_imovel,p.id,'proprietario' from public.crm_antigo_registros a join public.crm_proprietarios_equipe p
    on p.origem_negocios_id::text=a.dados->>'owner_id' where a.tabela='properties' and a.id_antigo=p_origem
  on conflict (property_id,proprietario_id,papel) do nothing;
end $$;
revoke all on function public.fn_crm_vincular_imovel_negocios(uuid,uuid) from public,anon,authenticated;
grant execute on function public.fn_crm_vincular_imovel_negocios(uuid,uuid) to service_role;
select public.fn_crm_vincular_imovel_negocios(a.id_antigo,p.id) from public.crm_antigo_registros a
join public.properties p on p.caracteristicas->>'origem'='arini_negocios' and p.caracteristicas->>'origem_codigo'=a.dados->>'codigo'
where a.tabela='properties' and nullif(a.dados->>'codigo','') is not null;

-- O título só sinaliza a necessidade de conferência. A identidade vem do código
-- oficial e do UUID de cada registro no arquivo, inclusive para homônimos.
create function public.fn_crm_situacao_captacao() returns table(origem_id uuid, situacao text)
language sql stable set search_path = '' as $$
  select a.id_antigo,
    case when m.property_id is not null then 'vinculado'
      when nullif(trim(a.dados->>'codigo'),'') is null then 'conferir'
      when exists (select 1 from public.properties p where p.caracteristicas->>'origem'='arini_negocios'
        and p.caracteristicas->>'origem_codigo'=a.dados->>'codigo') then 'origem_exata'
      when not exists (select 1 from public.properties p where lower(trim(p.titulo))=lower(trim(a.dados->>'titulo'))) then 'novo'
      when exists (select 1 from public.properties p where lower(trim(p.titulo))=lower(trim(a.dados->>'titulo'))
        and not exists (select 1 from public.crm_antigo_registros outro where outro.tabela='properties'
          and outro.id_antigo<>a.id_antigo and p.caracteristicas->>'origem'='arini_negocios'
          and outro.dados->>'codigo'=p.caracteristicas->>'origem_codigo'
          and outro.dados->>'codigo'<>a.dados->>'codigo')) then 'conferir'
      else 'origens_distintas' end
  from public.crm_antigo_registros a left join public.crm_negocios_imoveis m on m.origem_id=a.id_antigo
  where a.tabela='properties'
$$;
revoke all on function public.fn_crm_situacao_captacao() from public,anon,authenticated;
grant execute on function public.fn_crm_situacao_captacao() to service_role;

-- Só o dono desta tabela pode reservar o UUID de um novo rascunho de migração.
-- A FK + igualdade à chave primária impedem reutilizar a reserva de outro imóvel.
create table public.crm_reservas_rascunho_negocios (
  property_id uuid primary key, origem_id uuid not null unique
);
alter table public.crm_reservas_rascunho_negocios enable row level security;
revoke all on public.crm_reservas_rascunho_negocios from public,anon,authenticated,service_role;
alter table public.properties add column migracao_rascunho_id uuid references public.crm_reservas_rascunho_negocios(property_id);
alter table public.properties drop constraint chk_property_responsavel;
alter table public.properties add constraint chk_property_responsavel check (
  owner_id is not null or partner_id is not null or (responsavel_central and created_by is not null)
  or (responsavel_central and status='rascunho' and migracao_rascunho_id is not null and migracao_rascunho_id=id)
);
-- As cotas e exigências da 0191 continuam em vigor para todos os outros cadastros,
-- inclusive para enviar um desses rascunhos sem antes atribuir um responsável.
drop trigger trg_cota_anuncio on public.properties;
create trigger trg_cota_anuncio before insert or update of status, owner_id, partner_id,
  responsavel_central, created_by, exclusividade, migracao_rascunho_id on public.properties
  for each row when (not (new.migracao_rascunho_id is not null and new.migracao_rascunho_id=new.id
    and new.status='rascunho' and new.responsavel_central and new.created_by is null
    and new.owner_id is null and new.partner_id is null))
  execute function public.fn_verificar_cota_imovel();

-- Pelo botão do arquivo histórico, sob a identidade da pessoa que executa a operação.
create function public.fn_crm_importar_captacao(p_origem uuid,p_autor uuid,p_confirmar_titulo boolean default false) returns uuid
language plpgsql set search_path = '' as $$
declare v jsonb; im uuid; codigo_origem text; rural boolean; municipio uuid; classificacao text; reservado uuid;
begin
  if p_autor is null then
    if current_user::regrole::oid <> (select relowner from pg_catalog.pg_class where oid='public.crm_reservas_rascunho_negocios'::regclass) then
      raise exception 'A migração exige o executor interno do banco.' using errcode='42501';
    end if;
    if not exists (select 1 from public.fn_crm_situacao_captacao() where origem_id=p_origem and situacao='novo') then
      raise exception 'A migração aceita somente rascunhos inequivocamente novos.';
    end if;
  elsif not exists(select 1 from public.profiles where user_id=p_autor and ativo and
    (role='admin_central' or (role='analista_arini' and equipe_acesso<>'leitura' and setores && array['operacoes','administrativo','comercial','diretoria']))) then
    raise exception 'Sem acesso à captação.' using errcode='42501';
  end if;
  select dados into strict v from public.crm_antigo_registros where tabela='properties' and id_antigo=p_origem for update;
  select property_id into im from public.crm_negocios_imoveis where origem_id=p_origem;
  if im is not null then return im; end if;
  codigo_origem:=nullif(trim(v->>'codigo'),'');
  if codigo_origem is null then raise exception 'Falta o código de origem.'; end if;
  select id into im from public.properties where caracteristicas->>'origem'='arini_negocios' and caracteristicas->>'origem_codigo'=codigo_origem;
  if im is null then
    select situacao into strict classificacao from public.fn_crm_situacao_captacao() where origem_id=p_origem;
    if classificacao='conferir' then
      raise exception 'Confira a correspondência deste imóvel com os cadastros existentes.';
    elsif classificacao='origens_distintas' and p_confirmar_titulo is not true then
      raise exception 'Confira a correspondência: dois códigos oficiais distintos têm o mesmo título.';
    end if;
    rural:=v->>'type' in ('rural','terreno','fazenda','sitio','chacara','rancho');
    select m.id into municipio from public.municipalities m where upper(m.uf)=upper(v->>'uf') and lower(m.nome)=lower(v->>'cidade')
      and (select count(*) from public.municipalities m2 where upper(m2.uf)=upper(v->>'uf') and lower(m2.nome)=lower(v->>'cidade'))=1;
    if p_autor is null then
      if classificacao <> 'novo' then raise exception 'O cadastro mudou após a conferência.'; end if;
      reservado:=gen_random_uuid();
      insert into public.crm_reservas_rascunho_negocios(property_id,origem_id) values(reservado,p_origem);
    end if;
    insert into public.properties(id,migracao_rascunho_id,tipo,responsavel_central,created_by,titulo,descricao,valor,area_declarada,caracteristicas,municipality_id,status)
    values (coalesce(reservado, gen_random_uuid()), reservado, (case when rural then 'rural' else 'urbano' end)::public.property_type,true,p_autor,coalesce(nullif(v->>'titulo',''),'Imóvel '||codigo_origem),
      coalesce(v->>'descricao',''),nullif(v->>'valor','')::numeric,nullif(v->>'area_total','')::numeric,
      jsonb_strip_nulls(jsonb_build_object('origem','arini_negocios','origem_codigo',codigo_origem,'tipo_no_negocios',v->>'type',
        'categoria_negocios',v->>'category','unidade_area',case when rural then 'ha' else 'm2' end,'bairro',v->>'bairro',
        'area_construida',v->'area_construida','quartos',v->'dormitorios','suites',v->'suites','banheiros',v->'banheiros','vagas',v->'vagas','ano_construcao',v->'ano_construcao')),
      municipio,'rascunho')
    on conflict ((caracteristicas->>'origem_codigo')) where caracteristicas->>'origem'='arini_negocios' and nullif(caracteristicas->>'origem_codigo','') is not null do nothing
    returning id into im;
    if reservado is not null and im is null then
      delete from public.crm_reservas_rascunho_negocios where property_id=reservado;
    end if;
    if im is null then select id into strict im from public.properties where caracteristicas->>'origem'='arini_negocios' and caracteristicas->>'origem_codigo'=codigo_origem; end if;
  end if;
  if reservado=im then
    insert into public.audit_log(user_id,acao,entidade,entidade_id,property_id,dados_depois)
      values(null,'migracao_rascunho_negocios','properties',im,im,jsonb_build_object('origem','arini_negocios','origem_id',p_origem));
  end if;
  perform public.fn_crm_vincular_imovel_negocios(p_origem,im);
  update public.crm_antigo_registros set trazido_em=coalesce(trazido_em,now()),trazido_por=coalesce(trazido_por,p_autor) where tabela='properties' and id_antigo=p_origem;
  return im;
end $$;
revoke all on function public.fn_crm_importar_captacao(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.fn_crm_importar_captacao(uuid,uuid,boolean) to service_role;

create function public.fn_crm_migrar_rascunhos_novos() returns integer
language plpgsql set search_path = '' as $$
declare total integer;
begin
  select count(public.fn_crm_importar_captacao(origem_id,null))::integer into total
    from public.fn_crm_situacao_captacao() where situacao='novo';
  return total;
end $$;
revoke all on function public.fn_crm_migrar_rascunhos_novos() from public,anon,authenticated,service_role;
