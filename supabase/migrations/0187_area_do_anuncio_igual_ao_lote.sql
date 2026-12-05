-- Arini Maps — migration 0187: a área do anúncio urbano é a área oficial do lote.
--
-- Áudio do Carlos (02/12/2026, 18h30) e Stenio: "tem cartografias que nos
-- dados oficiais mostram um valor de m² e o sistema recalcula para outro
-- quando ajusta a planta".
--
-- A 0181 já fez o LOTE guardar a área oficial (a escrita no DXF ou a do
-- desenho original, sem a escala da calibração). Mas o ANÚNCIO que usa esse
-- lote tinha a área recalculada pelo gatilho de property_geometries a cada
-- ajuste da planta (st_area da divisa na posição calibrada), e por isso a
-- ficha do imóvel mostrava outro número.
--
-- Agora:
--   1. Quando a divisa do anúncio é exatamente um lote da planta, a área do
--      anúncio é a área do lote (perímetro idem).
--   2. Quando a área do lote muda (ex.: "Ler quadra, lote e área do DXF"),
--      os anúncios com aquela divisa recebem a área nova.
--   3. Os anúncios atuais são corrigidos agora.
--
-- Idempotente: pode rodar de novo sem efeito colateral.

create or replace function public.fn_geometry_metrics() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  lote record;
begin
  new.centroid = st_centroid(new.geom);
  if geometrytype(new.geom) in ('POLYGON','MULTIPOLYGON') then
    new.area_m2 = st_area(new.geom::geography);
    new.perimeter_m = st_perimeter(new.geom::geography);
    -- 0187: divisa igual a um lote da planta → vale a medida oficial do lote
    select u.area_m2, u.perimetro_m into lote from public.urban_lots u
      where u.geom && new.geom and st_equals(u.geom, new.geom) and u.area_m2 is not null
      limit 1;
    if found then
      new.area_m2 = lote.area_m2;
      new.perimeter_m = coalesce(lote.perimetro_m, new.perimeter_m);
    end if;
  end if;
  return new;
end $$;

create or replace function public.fn_lote_area_para_anuncios() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.property_geometries g
     set area_m2 = new.area_m2, perimeter_m = coalesce(new.perimetro_m, g.perimeter_m)
   where g.geom && new.geom and st_equals(g.geom, new.geom)
     and g.area_m2 is distinct from new.area_m2;
  return null;
end $$;

drop trigger if exists trg_lote_area_para_anuncios on public.urban_lots;
create trigger trg_lote_area_para_anuncios after update of area_m2, perimetro_m, geom on public.urban_lots
  for each row when (new.area_m2 is not null) execute function public.fn_lote_area_para_anuncios();

revoke all on function public.fn_lote_area_para_anuncios() from public, anon, authenticated;

-- 3. corrige os anúncios que já estão sobre um lote
update public.property_geometries g
   set area_m2 = u.area_m2, perimeter_m = coalesce(u.perimetro_m, g.perimeter_m)
  from public.urban_lots u
 where u.geom && g.geom and st_equals(u.geom, g.geom)
   and u.area_m2 is not null and g.area_m2 is distinct from u.area_m2;

-- Conferência: anúncios sobre um lote com área diferente da do lote (deve ser 0)
select count(*) as anuncios_com_area_diferente_do_lote
  from public.property_geometries g join public.urban_lots u on u.geom && g.geom and st_equals(u.geom, g.geom)
 where u.area_m2 is not null and g.area_m2 is distinct from u.area_m2;
