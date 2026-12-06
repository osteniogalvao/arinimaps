-- Reconciliação individual das despesas da Arini Negócios. A instalação só cria estrutura.
alter table public.crm_antigo_registros add column if not exists despesa_id uuid references public.despesas(id);
create unique index if not exists crm_antigo_despesa_unica on public.crm_antigo_registros (despesa_id) where despesa_id is not null;

create or replace function public.aplicar_conciliacao_despesa_antiga(p_ator uuid, p_id uuid, p_acao text, p_codigo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  origem public.crm_antigo_registros%rowtype;
  destino public.despesas%rowtype;
  valor_antigo numeric;
  vencimento_antigo date;
  paga boolean;
  descricao_antiga text;
begin
  if p_acao is null or p_acao not in ('conferir','vincular','criar') then
    raise exception using errcode='22023', message='Ação inválida.';
  end if;
  select * into strict origem from public.crm_antigo_registros
    where tabela='expenses' and id_antigo=p_id for update;
  if origem.trazido_em is not null then
    if (p_acao='conferir' and origem.despesa_id is null) or
       (p_acao='criar' and origem.despesa_id is not null) or
       (p_acao='vincular' and exists (select from public.despesas where id=origem.despesa_id and codigo=upper(trim(p_codigo)))) then return; end if;
    raise exception using errcode='22023', message='Esta despesa já foi conciliada de outra forma.';
  end if;
  descricao_antiga := coalesce(nullif(trim(origem.dados->>'descricao'),''), nullif(trim(origem.dados->>'fornecedor'),''));
  paga := coalesce(origem.dados->>'status','') in ('pago','paga') or nullif(origem.dados->>'pago_em','') is not null;
  if p_acao='conferir' then
    if not paga then raise exception using errcode='22023', message='A origem não indica pagamento.'; end if;
  else
    valor_antigo := (origem.dados->>'valor')::numeric;
    if valor_antigo is null or valor_antigo<=0 or valor_antigo<>round(valor_antigo,2) then
      raise exception using errcode='22023', message='Confira o valor da despesa na origem.';
    end if;
    if p_acao='vincular' then
      select * into destino from public.despesas where codigo=upper(trim(p_codigo)) for update;
      if not found or destino.valor<>valor_antigo or (paga and destino.status<>'paga') then
        raise exception using errcode='22023', message='Confira o código, o valor e a situação da despesa.';
      end if;
    else
      if paga or coalesce(origem.dados->>'status','') not in ('pendente','vencido','vencida','aprovado','aprovada') or descricao_antiga is null then
        raise exception using errcode='22023', message='A despesa não está em aberto na origem.';
      end if;
      vencimento_antigo := nullif(origem.dados->>'vencimento','')::date;
      perform pg_advisory_xact_lock(hashtextextended(lower(descricao_antiga) || '/' || round(valor_antigo,2)::text || '/' || coalesce(vencimento_antigo::text,''),0));
      if exists (select from public.despesas d where lower(trim(d.descricao))=lower(descricao_antiga)
        and d.valor=valor_antigo and d.vencimento is not distinct from vencimento_antigo) then
        raise exception using errcode='22023', message='Já existe uma despesa equivalente. Confira e vincule o código.';
      end if;
      insert into public.despesas(descricao,valor,vencimento,competencia,status,solicitante,observacoes)
        values (descricao_antiga,valor_antigo,vencimento_antigo,
          coalesce(nullif(origem.dados->>'data_inicio','')::date, vencimento_antigo, origem.criado_em_antigo::date, current_date),
          'pendente',p_ator,concat_ws(' · ','Importada da Arini Negócios',nullif(origem.dados->>'fornecedor',''),case when origem.dados->>'recorrencia'='mensal' then 'Ocorrência mensal na origem' end))
        returning * into destino;
    end if;
  end if;
  update public.crm_antigo_registros set despesa_id=destino.id,trazido_por=p_ator,trazido_em=now()
    where tabela='expenses' and id_antigo=p_id;
  insert into public.audit_log(user_id,acao,entidade,entidade_id,dados_depois)
    values (p_ator,case when p_ator is null then 'importacao_despesa_antiga_' else 'despesa_antiga_' end||p_acao,'crm_antigo_registros',p_id,jsonb_build_object('despesa_id',destino.id));
end $$;
revoke all on function public.aplicar_conciliacao_despesa_antiga(uuid,uuid,text,text) from public,anon,authenticated,service_role;

create or replace function public.conciliar_despesa_antiga(p_ator uuid, p_id uuid, p_acao text, p_codigo text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.user_id = p_ator and p.ativo and (
      p.role = 'admin_central' or (
        p.role = 'analista_arini' and p.equipe_acesso <> 'leitura' and (
          'financeiro' = any(p.setores) or (p_acao = 'criar' and 'administrativo' = any(p.setores))
        )
      )
    )
  ) then
    raise exception using errcode='42501', message='Sem acesso à conciliação desta despesa.';
  end if;
  perform public.aplicar_conciliacao_despesa_antiga(p_ator,p_id,p_acao,p_codigo);
end $$;
revoke all on function public.conciliar_despesa_antiga(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.conciliar_despesa_antiga(uuid,uuid,text,text) to service_role;

-- A tela de configurações consulta o número disponível sem consumir a sequência do imóvel.
create or replace function public.proximo_numero_imovel()
returns bigint language sql stable security definer set search_path = '' as $$
  select case when is_called then last_value + 1 else last_value end from public.property_codigo_seq
$$;
revoke all on function public.proximo_numero_imovel() from public, anon, authenticated;
grant execute on function public.proximo_numero_imovel() to service_role;
