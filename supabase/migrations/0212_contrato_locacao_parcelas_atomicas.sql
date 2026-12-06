-- O worker e o operador compartilham o bloqueio do contrato ao gerar parcelas.
create or replace function public.fn_aluguel_gerar_parcela(p_contrato uuid, p_competencia date)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  c public.contratos_locacao%rowtype;
  v_competencia date := date_trunc('month',p_competencia)::date;
  v_vencimento date;
  id_parcela uuid;
begin
  select * into c from public.contratos_locacao where id=p_contrato for share;
  if not found or c.status <> 'ativo' then return null; end if;
  if v_competencia < date_trunc('month',c.inicio)::date or (c.fim is not null and v_competencia > c.fim) then return null; end if;
  v_vencimento := v_competencia + (c.dia_vencimento - 1);
  insert into public.alugueis_parcelas as parcela(contrato_id,competencia,vencimento,valor,valor_repasse,repasse_vencimento)
    values(c.id,v_competencia,v_vencimento,c.valor_aluguel,round(c.valor_aluguel*(1-c.taxa_administracao/100),2),v_vencimento+c.dias_repasse)
    on conflict(contrato_id,competencia) do nothing returning parcela.id into id_parcela;
  return id_parcela;
end $$;

create or replace function public.fn_contrato_locacao_parcelas() returns trigger
language plpgsql security definer set search_path='' as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if tg_op='UPDATE' and new.status=old.status then return new; end if;
  if new.status='ativo' then
    perform public.fn_aluguel_gerar_parcela(new.id,hoje);
    perform public.fn_aluguel_gerar_parcela(new.id,(date_trunc('month',hoje)+interval '1 month')::date);
  elsif new.status='encerrado' then
    update public.alugueis_parcelas set status='cancelado'
      where contrato_id=new.id and status='pendente' and competencia>hoje;
  end if;
  return new;
end $$;
drop trigger if exists contrato_locacao_parcelas on public.contratos_locacao;
create trigger contrato_locacao_parcelas after insert or update of status on public.contratos_locacao
  for each row execute function public.fn_contrato_locacao_parcelas();

create or replace function public.fn_contrato_locacao_acao(p_contrato uuid,p_ator uuid,p_acao text,p_motivo text)
returns void language plpgsql security definer set search_path='' as $$
declare c public.contratos_locacao%rowtype;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  observacao text;
begin
  if not exists(select from public.profiles where user_id=p_ator and ativo and
    (role='admin_central' or (role='analista_arini' and coalesce(equipe_acesso,'operador')<>'leitura' and
       setores && array['diretoria','financeiro','locacao','administrativo']::text[]))) then
    raise exception using errcode='42501',message='Sem permissão para alterar este contrato.';
  end if;
  select * into c from public.contratos_locacao where id=p_contrato for update;
  if not found then raise exception using errcode='P0002',message='Contrato não encontrado.'; end if;
  if p_acao in ('suspender','encerrar') and nullif(btrim(p_motivo),'') is null then
    raise exception using errcode='22023',message='Informe o motivo da alteração.';
  end if;
  if p_acao='reativar' and c.status='suspenso' then
    update public.contratos_locacao set status='ativo' where id=c.id;
  elsif p_acao='suspender' and c.status='ativo' then
    observacao := 'Suspenso em '||hoje||': '||btrim(p_motivo);
    update public.contratos_locacao set status='suspenso', observacoes=concat_ws(E'\n',nullif(c.observacoes,''),observacao) where id=c.id;
  elsif p_acao='encerrar' and c.status in ('ativo','suspenso') then
    observacao := 'Encerrado em '||hoje||': '||btrim(p_motivo);
    update public.contratos_locacao set status='encerrado', fim=coalesce(c.fim,hoje),
      observacoes=concat_ws(E'\n',nullif(c.observacoes,''),observacao) where id=c.id;
  else
    raise exception using errcode='22023',message='A situação atual do contrato impede esta ação.';
  end if;
end $$;
revoke all on function public.fn_contrato_locacao_parcelas() from public,anon,authenticated;
revoke all on function public.fn_contrato_locacao_acao(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.fn_contrato_locacao_acao(uuid,uuid,text,text) to service_role;
