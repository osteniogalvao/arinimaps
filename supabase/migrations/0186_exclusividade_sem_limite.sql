-- 0186 — Proprietário que anuncia com EXCLUSIVIDADE da Arini não tem limite de imóveis.
--
-- Áudio do Carlos (02/12/2026, 13h36/13h37): "quando você me dá exclusividade,
-- você não tem limite... se a pessoa tem 10 imóveis, ela cadastra os 10". O
-- limite "imóveis ativos" do plano só vale para anúncio SEM exclusividade
-- (ex.: parceiro/corretor). O cofre da aba Proprietário (propriedades_cofre)
-- continua com o limite do plano: é o "outro pacote" que o Carlos citou.
--
-- Muda só fn_verificar_cota_imovel (trigger trg_cota_anuncio, já existente):
--   · imóvel novo/reativado com exclusividade = true não passa pelo limite;
--   · imóveis com exclusividade não entram na contagem dos ativos.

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
       and new.partner_id is not distinct from old.partner_id then return new; end if;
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
