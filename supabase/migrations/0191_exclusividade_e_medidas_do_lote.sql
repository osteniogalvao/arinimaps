-- Mantém a cota ao retirar a exclusividade e as medidas oficiais após editar a planta.
-- 0186 e 0187 já existem em instalações em produção.
create or replace function public.fn_verificar_cota_imovel() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ativos constant text[] := array['pendente','em_analise','correcao','aprovado','publicado','em_negociacao'];
  titular uuid;
  situacao text;
  conta public.profiles%rowtype;
  plano public.plans%rowtype;
  limite numeric;
  usados integer;
begin
  if new.owner_id is null and new.partner_id is null then
    -- Atribuir um cadastro à Central exige um autor interno identificado.
    if not new.responsavel_central or not exists (
      select 1 from public.profiles p where p.user_id = new.created_by
        and p.role::text in ('admin_central','analista_arini')
    ) then
      raise exception using errcode = 'P7503', message = 'Informe o responsável pelo imóvel.';
    end if;
    return new;
  end if;

  if new.status::text <> all(ativos) then return new; end if;
  -- 0186: imóvel do proprietário com exclusividade da Arini não tem limite
  -- (áudio do Carlos, 02/12/2026). Só as regras de cadastro abaixo valem.
  if tg_op = 'UPDATE' then
    if old.status::text = any(ativos) and new.owner_id is not distinct from old.owner_id
       and new.partner_id is not distinct from old.partner_id
       and (not old.exclusividade or new.exclusividade) then return new; end if;
  end if;

  -- Um anúncio intermediado é da carteira do parceiro, mesmo com proprietário identificado.
  if new.partner_id is not null then
    select p.profile_id, p.status::text into titular, situacao from public.partners p where p.id = new.partner_id;
    if situacao not in ('aprovado','ativo') then
      raise exception using errcode = 'P7503', message = 'O cadastro do parceiro precisa estar aprovado para anunciar.';
    end if;
  else
    select o.profile_id, o.status::text into titular, situacao from public.owners o where o.id = new.owner_id;
    if situacao not in ('solicitado','em_analise','pendente','aprovado','ativo') then
      raise exception using errcode = 'P7503', message = 'O cadastro do proprietário não permite anunciar.';
    end if;
  end if;

  -- O lock dura até o commit. A consulta abaixo, em READ COMMITTED, já vê o
  -- último envio que ganhou a disputa e as unidades anteriores deste envio.
  select * into conta from public.profiles where user_id = titular for update;
  if not found or not conta.ativo
    or conta.role::text not in ('proprietario','corretor','imobiliaria','leiloeiro','franqueado')
    or coalesce(conta.nicho, '') in ('engenheiro','ente_publico','comprador_investidor','consulta') then
    raise exception using errcode = 'P7503', message = 'O perfil do responsável não permite cadastrar anúncios.';
  end if;
  if coalesce(conta.plan_origem,'padrao') = 'padrao' then
    select pl.* into plano from public.organization_members m
      join public.organizations org on org.id = m.org_id and org.ativo
      join public.plans pl on pl.id = org.plan_id and pl.ativo and pl.escopo = 'organizacao'
      where m.user_id = titular and m.nicho_vinculo is not distinct from conta.nicho and m.status = 'ativo'
        and (org.plan_valido_ate is null or org.plan_valido_ate >= now());
  end if;
  if plano.id is null and (conta.plan_valido_ate is null or conta.plan_valido_ate >= now()) then
    select * into plano from public.plans where id = conta.plan_id and ativo;
  end if;
  if plano.id is null or not ('anunciar' = any(plano.recursos)) then
    raise exception using errcode = 'P7501', message = 'O plano ativo do responsável não inclui anúncios.';
  end if;
  limite := (plano.cotas->>'imoveis_ativos')::numeric;
  if limite is null or new.exclusividade then return new; end if;
  select count(*) into usados from public.properties im
    where im.status::text = any(ativos) and im.id <> new.id and not im.exclusividade
      and (im.partner_id in (select p.id from public.partners p where p.profile_id = titular)
        or (im.partner_id is null and im.owner_id in (select o.id from public.owners o where o.profile_id = titular)));
  if usados >= limite then
    raise exception using errcode = 'P7502', message = format('O limite do plano é de %s imóveis ativos. Reduza a quantidade do envio ou amplie o plano.', limite);
  end if;
  return new;
end $$;

revoke all on function public.fn_verificar_cota_imovel() from public, anon, authenticated;

drop trigger if exists trg_cota_anuncio on public.properties;
create trigger trg_cota_anuncio before insert or update of status, owner_id, partner_id,
  responsavel_central, created_by, exclusividade on public.properties
  for each row execute function public.fn_verificar_cota_imovel();

-- A API de lotes envia GeoJSON com sete casas. Somente uma divisa vinda da planta
-- admite essa representação. Entre plantas sobrepostas, o vínculo do anúncio
-- identifica a fonte; sem vínculo, só há medida oficial se as fontes concordam.
create or replace function public.fn_medidas_do_lote(p_geom geometry, p_lote uuid, p_da_planta boolean)
returns table(area_m2 numeric, perimetro_m numeric)
language sql stable set search_path = public, pg_temp as $$
  with candidatos as (
    select u.area_m2, u.perimetro_m,
           dense_rank() over (order by coalesce(p_da_planta and u.id = p_lote, false) desc) prioridade
      from public.urban_lots u
     where u.geom && p_geom and u.area_m2 is not null
       and (st_equals(u.geom, p_geom) or
            (p_da_planta and st_equals(st_geomfromgeojson(st_asgeojson(u.geom, 7)), p_geom)))
  )
  select min(c.area_m2), min(c.perimetro_m) from candidatos c where prioridade = 1
  having min(c.area_m2) = max(c.area_m2)
     and min(c.perimetro_m) is not distinct from max(c.perimetro_m);
$$;
revoke all on function public.fn_medidas_do_lote(geometry, uuid, boolean) from public, anon, authenticated;

create or replace function public.fn_geometry_metrics() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  lote record;
begin
  new.centroid := st_centroid(new.geom);
  if geometrytype(new.geom) in ('POLYGON', 'MULTIPOLYGON') then
    select m.* into lote from public.properties p
      cross join lateral public.fn_medidas_do_lote(new.geom, p.lote_id, new.fonte = 'lote') m
     where p.id = new.property_id;
    new.area_m2 := coalesce(lote.area_m2, st_area(new.geom::geography));
    new.perimeter_m := coalesce(lote.perimetro_m, st_perimeter(new.geom::geography));
  end if;
  return new;
end $$;

-- NULL = conferir a base já existente. No gatilho, o índice espacial limita
-- a consulta às divisas próximas ao lote alterado.
create or replace function public.fn_sincronizar_medidas_anuncios(p_geom geometry, p_imovel uuid default null) returns void
language sql set search_path = public, pg_temp as $$
  update public.property_geometries g
     set area_m2 = m.area_m2, perimeter_m = coalesce(m.perimetro_m, g.perimeter_m)
    from public.property_geometries a join public.properties p on p.id = a.property_id
   cross join lateral public.fn_medidas_do_lote(a.geom, p.lote_id, a.fonte = 'lote') m
   where g.property_id = a.property_id and (p_geom is null or a.geom && p_geom)
     and (p_imovel is null or a.property_id = p_imovel)
     and (g.area_m2 is distinct from m.area_m2
          or (m.perimetro_m is not null and g.perimeter_m is distinct from m.perimetro_m));
$$;
revoke all on function public.fn_sincronizar_medidas_anuncios(geometry, uuid) from public, anon, authenticated;

create or replace function public.fn_lote_area_para_anuncios() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.fn_sincronizar_medidas_anuncios(new.geom);
  return null;
end $$;

-- O editor pode gravar primeiro a geometria e depois o lote escolhido.
create or replace function public.fn_vinculo_lote_medidas() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.fn_sincronizar_medidas_anuncios(null, new.id);
  return null;
end $$;
revoke all on function public.fn_vinculo_lote_medidas() from public, anon, authenticated;
drop trigger if exists trg_vinculo_lote_medidas on public.properties;
create trigger trg_vinculo_lote_medidas after update of lote_id on public.properties
  for each row when (new.lote_id is not null and old.lote_id is distinct from new.lote_id)
  execute function public.fn_vinculo_lote_medidas();

select public.fn_sincronizar_medidas_anuncios(null);
