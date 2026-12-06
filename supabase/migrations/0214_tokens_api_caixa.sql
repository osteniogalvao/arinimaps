-- Credenciais emitidas pela Diretoria para uma caixa específica de atendimento.
create table if not exists public.atendimento_api_tokens (
  id uuid primary key default gen_random_uuid(),
  caixa_id uuid not null references public.atendimento_filas(id),
  destinatario text not null check(length(btrim(destinatario)) between 1 and 120),
  token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
  prefixo text not null,
  leitura boolean not null default false,
  escrita boolean not null default false,
  criado_por uuid not null references public.profiles(user_id),
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null check(expira_em>criado_em and expira_em<=criado_em + interval '366 days'),
  revogado_em timestamptz,
  revogado_por uuid references public.profiles(user_id),
  ultimo_uso_em timestamptz,
  check(leitura or escrita)
);
alter table public.atendimento_api_tokens enable row level security;
revoke all on public.atendimento_api_tokens from public,anon,authenticated;
grant select,insert,update on public.atendimento_api_tokens to service_role;

-- A autorização e a operação ocorrem na mesma transação. Revogar a chave,
-- desativar a caixa ou transferir a conversa fecha o acesso subsequente.
create or replace function public.fn_atendimento_api_caixa(
  p_hash text,p_operacao text,p_conversa uuid default null,p_status text default null,p_apos uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare chave public.atendimento_api_tokens%rowtype;
  anterior text;
  lista jsonb;
begin
  select t.* into chave from public.atendimento_api_tokens t join public.atendimento_filas f on f.id=t.caixa_id
    where t.token_hash=p_hash and t.revogado_em is null and f.ativo and f.tipo='caixa'
    for update of t for share of f;
  if not found or chave.expira_em<=clock_timestamp() then
    raise exception using errcode='28000',message='Credencial indisponível.';
  end if;
  if p_operacao='ler' and chave.leitura then
    select coalesce(jsonb_agg(to_jsonb(sub) order by sub.id),'[]'::jsonb) into lista from (
      select c.id,c.codigo,c.status,c.canal from public.atendimento_conversas c
      where c.fila_caixa_id=chave.caixa_id and (p_conversa is null or c.id=p_conversa) and (p_apos is null or c.id>p_apos)
      order by c.id limit 101
    ) sub;
    if p_conversa is not null and jsonb_array_length(lista)=0 then
      raise exception using errcode='P0002',message='Conversa indisponível.';
    end if;
  elsif p_operacao='situacao' and chave.escrita then
    if p_status is null or p_status not in ('aberta','pendente','resolvida') or p_conversa is null then
      raise exception using errcode='22023',message='Situação inválida.';
    end if;
    select c.status into anterior from public.atendimento_conversas c where c.id=p_conversa and c.fila_caixa_id=chave.caixa_id for update;
    if not found then raise exception using errcode='P0002',message='Conversa indisponível.'; end if;
    if anterior<>p_status then
      update public.atendimento_conversas set status=p_status,nao_lidas=0,
        resolvida_em=case when p_status='resolvida' then now() else null end where id=p_conversa;
      insert into public.atendimento_eventos(conversa_id,acao,texto)
        values(p_conversa,'automatica','API ('||chave.destinatario||', '||chave.prefixo||'): '||anterior||' → '||p_status);
    end if;
  else
    raise exception using errcode='42501',message='Escopo insuficiente.';
  end if;
  update public.atendimento_api_tokens set ultimo_uso_em=clock_timestamp() where id=chave.id;
  if p_operacao='situacao' then return jsonb_build_object('id',p_conversa,'status',p_status,'alterada',anterior<>p_status); end if;
  return jsonb_build_object('conversas',case when jsonb_array_length(lista)>100 then lista-100 else lista end,
    'proximo',case when jsonb_array_length(lista)>100 then lista->99->>'id' else null end);
end $$;
revoke all on function public.fn_atendimento_api_caixa(text,text,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.fn_atendimento_api_caixa(text,text,uuid,text,uuid) to service_role;

create or replace function public.fn_auditar_token_caixa() returns trigger
language plpgsql security definer set search_path='' as $$
declare pessoa uuid; evento text;
begin
  if tg_op='INSERT' then
    if not exists(select from public.atendimento_filas where id=new.caixa_id and tipo='caixa' and ativo) then
      raise exception using errcode='22023',message='Caixa indisponível.';
    end if;
    evento:='atendimento_api_token_emitido'; pessoa:=new.criado_por;
  elsif old.revogado_em is null and new.revogado_em is not null then
    evento:='atendimento_api_token_revogado'; pessoa:=new.revogado_por;
  else return new;
  end if;
  if not exists(select from public.profiles where user_id=pessoa and ativo and
      (role='admin_central' or (role='analista_arini' and 'diretoria'=any(setores) and coalesce(equipe_acesso,'operador')<>'leitura'))) then
    raise exception using errcode='42501',message='Acesso de escrita da Diretoria necessário.';
  end if;
  insert into public.audit_log(user_id,acao,entidade,entidade_id,dados_depois)
    values(pessoa,evento,'atendimento_api_tokens',new.id,jsonb_build_object('caixa_id',new.caixa_id,'leitura',new.leitura,'escrita',new.escrita,'expira_em',new.expira_em));
  return new;
end $$;
drop trigger if exists atendimento_api_token_auditado on public.atendimento_api_tokens;
create trigger atendimento_api_token_auditado after insert or update of revogado_em on public.atendimento_api_tokens
  for each row execute function public.fn_auditar_token_caixa();
revoke all on function public.fn_auditar_token_caixa() from public,anon,authenticated;
