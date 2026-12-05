-- Em um PostgreSQL descartável com PostGIS, execute:
-- psql -X -d <banco_descartavel> -f scripts/testa-exclusividade-medidas.sql
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts = on;
create extension if not exists postgis;
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create table public.plans(id integer primary key, ativo boolean, escopo text, recursos text[], cotas jsonb);
create table public.profiles(user_id uuid primary key, ativo boolean, role text, nicho text,
  plan_origem text, plan_valido_ate timestamptz, plan_id int);
create table public.owners(id uuid primary key, profile_id uuid, status text);
create table public.partners(id uuid primary key, profile_id uuid, status text);
create table public.organizations(id uuid, ativo boolean, plan_id int, plan_valido_ate timestamptz);
create table public.organization_members(org_id uuid, user_id uuid, nicho_vinculo text, status text);
create table public.properties(id uuid primary key default gen_random_uuid(), owner_id uuid, partner_id uuid,
  created_by uuid, responsavel_central boolean default false, status text, exclusividade boolean not null, lote_id uuid);
create table public.urban_lots(id uuid primary key default gen_random_uuid(), geom geometry(Polygon,4326),
  area_m2 numeric not null, perimetro_m numeric not null);
create table public.property_geometries(property_id uuid primary key, geom geometry(Geometry,4326),
  fonte text, centroid geometry(Point,4326), area_m2 numeric, perimeter_m numeric);

\ir ../supabase/migrations/0186_exclusividade_sem_limite.sql
\ir ../supabase/migrations/0187_area_do_anuncio_igual_ao_lote.sql
create trigger trg_geometry_metrics before insert or update of geom on public.property_geometries
  for each row execute function public.fn_geometry_metrics();

insert into public.plans values (1, true, 'conta', array['anunciar'], '{"imoveis_ativos":1}');
insert into public.profiles (user_id,ativo,role,plan_id) values ('00000000-0000-0000-0000-000000000001',true,'proprietario',1);
insert into public.owners values ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','aprovado');
insert into public.urban_lots (id, geom, area_m2, perimetro_m) values ('00000000-0000-0000-0000-000000000003',
  st_makeenvelope(-50.000187621, -19.00012234, -50.00000004, -19.00000004, 4326), 240, 64);
insert into public.properties (id,owner_id,status,exclusividade,lote_id) values
  ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000002','pendente',false,'00000000-0000-0000-0000-000000000003');
insert into public.property_geometries(property_id, geom, fonte)
  select p.id, st_geomfromgeojson(st_asgeojson(u.geom,7)), 'lote' from public.properties p join public.urban_lots u on u.id=p.lote_id;
-- Área já correta mas perímetro desatualizado, como em bases com a 0187.
update public.property_geometries set area_m2 = 240, perimeter_m = 50;
\ir ../supabase/migrations/0191_exclusividade_e_medidas_do_lote.sql
\ir ../supabase/migrations/0191_exclusividade_e_medidas_do_lote.sql

do $$
declare
  titular uuid := '00000000-0000-0000-0000-000000000002';
  lote uuid := '00000000-0000-0000-0000-000000000003';
  anuncio uuid := '00000000-0000-0000-0000-000000000004';
  exclusivo uuid;
  outro uuid;
  vizinho uuid;
begin
  assert (select area_m2 = 240 and perimeter_m = 64 from property_geometries where property_id = anuncio);
  update urban_lots set perimetro_m = 68 where id = lote;
  assert (select perimeter_m = 68 from property_geometries where property_id = anuncio);

  insert into properties(owner_id,status,exclusividade) values(titular,'pendente',true) returning id into exclusivo;
  begin
    update properties set exclusividade=false where id=exclusivo;
    raise exception 'Converter exclusividade deveria respeitar a cota cheia';
  exception when sqlstate 'P7502' then null; end;
  update properties set exclusividade=true where id=anuncio;
  update properties set exclusividade=false where id=exclusivo;
  begin
    insert into properties(owner_id,status,exclusividade) values(titular,'pendente',false);
    raise exception 'Segundo anúncio sem exclusividade deveria exceder a cota';
  exception when sqlstate 'P7502' then null; end;

  insert into urban_lots(geom, area_m2, perimetro_m) select geom, 270, 75 from urban_lots where id=lote returning id into outro;
  update urban_lots set perimetro_m=76 where id=outro;
  assert (select area_m2=240 and perimeter_m=68 from property_geometries where property_id=anuncio);
  insert into property_geometries(property_id,geom,fonte)
    select exclusivo, st_geomfromgeojson(st_asgeojson(geom,7)), 'lote' from urban_lots where id=lote;
  assert (select abs(area_m2-st_area(geom::geography))<0.001 from property_geometries where property_id=exclusivo);
  update properties set lote_id=outro where id=exclusivo;
  assert (select area_m2=270 and perimeter_m=76 from property_geometries where property_id=exclusivo);

  insert into properties(owner_id,status,exclusividade) values(titular,'pendente',true) returning id into vizinho;
  insert into property_geometries(property_id,geom,fonte)
    select vizinho, st_translate(geom,0.001,0), 'desenho' from urban_lots where id=lote;
  update urban_lots set area_m2=255 where id=lote;
  assert (select area_m2=255 and perimeter_m=68 from property_geometries where property_id=anuncio);
  assert (select abs(area_m2-st_area(geom::geography))<0.001 from property_geometries where property_id=vizinho);
end $$;
rollback;
