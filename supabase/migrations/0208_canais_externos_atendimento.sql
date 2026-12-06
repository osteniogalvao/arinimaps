-- Caixa configurável por provedor. Nenhuma conta ou credencial é provisionada nesta migration.
create table if not exists public.atendimento_canais_externos (
  id uuid primary key default gen_random_uuid(),tipo text not null check(tipo in ('email','sms','api')),
  nome text not null,setor text not null check(setor <> 'diretoria' and setor = any(public.setores_da_matriz())), remetente text,endpoint_saida text,ativo boolean not null default false
);
create unique index if not exists atendimento_externo_remetente on public.atendimento_canais_externos(tipo,remetente)
  where remetente is not null and ativo;
create table if not exists public.atendimento_contatos_externos (
  telefone text primary key, canal_id uuid not null references public.atendimento_canais_externos(id),
  destino text not null, unique(canal_id,destino)
);
alter table public.atendimento_canais_externos enable row level security;
alter table public.atendimento_contatos_externos enable row level security;
revoke all on public.atendimento_canais_externos,public.atendimento_contatos_externos from public,anon,authenticated;
grant select,insert,update,delete on public.atendimento_canais_externos,public.atendimento_contatos_externos to service_role;
alter table public.atendimento_conversas drop constraint if exists atendimento_conversas_canal_check;
alter table public.atendimento_conversas add constraint atendimento_conversas_canal_check
 check(canal in('whatsapp','instagram','messenger','site','telegram','email','sms','api'));

create or replace function public.fn_entrada_canal_externo(p_canal uuid,p_tipo text,p_destino text,p_evento text,p_nome text,p_texto text,p_momento timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.atendimento_canais_externos%rowtype; chave text; evento text; ref uuid; msg uuid; agora timestamptz:=now();
begin
  select * into c from public.atendimento_canais_externos where id=p_canal and tipo=p_tipo and ativo for share;
  if not found then raise exception using errcode='42501',message='Canal indisponível.'; end if;
  if nullif(trim(p_destino),'') is null or length(p_destino)>320 or nullif(trim(p_evento),'') is null or length(p_evento)>500
    or nullif(trim(p_texto),'') is null or octet_length(p_texto)>262144 then
    raise exception using errcode='22023',message='Mensagem inválida.'; end if;
  chave:=c.tipo||':'||c.id::text||':'||left(encode(sha256(convert_to(p_destino,'UTF8')),'hex'),32);
  evento:=c.tipo||':'||c.id::text||':'||encode(sha256(convert_to(p_evento,'UTF8')),'hex');
  if exists(select from public.atendimento_bloqueados where telefone=chave) then return jsonb_build_object('bloqueado',true); end if;
  -- O INSERT é a reserva do evento. Concorrência e erros posteriores respeitam a mesma transação.
  insert into public.whatsapp_mensagens(wa_id,telefone,direcao,tipo,texto,canal,recebida_em)
    values(evento,chave,'entrada','text',p_texto,c.tipo,coalesce(p_momento,agora))
    on conflict(wa_id) do nothing returning id into msg;
  if msg is null then
    select conversa_id into ref from public.whatsapp_mensagens where wa_id=evento and telefone=chave and texto=p_texto;
    if ref is null then raise exception using errcode='22023',message='Identificador de evento em conflito.'; end if;
    return jsonb_build_object('duplicate',true,'conversation_id',ref);
  end if;
  insert into public.atendimento_contatos_externos(telefone,canal_id,destino) values(chave,c.id,p_destino) on conflict(telefone) do nothing;
  insert into public.atendimento_conversas as a(telefone,canal,nome,setor,status,nao_lidas,ultima_entrada_em,ultima_mensagem_em,ultimo_texto)
    values(chave,c.tipo,coalesce(nullif(left(p_nome,120),''),left(p_destino,120)),c.setor,'aberta',1,agora,agora,left(p_texto,300))
    on conflict(telefone) do update set status='aberta',resolvida_em=null,ultima_entrada_em=agora,ultima_mensagem_em=agora,
      ultimo_texto=left(p_texto,300),nao_lidas=coalesce(a.nao_lidas,0)+1
    returning id into ref;
  update public.whatsapp_mensagens set conversa_id=ref where id=msg;
  return jsonb_build_object('duplicate',false,'conversation_id',ref);
end $$;
revoke all on function public.fn_entrada_canal_externo(uuid,text,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.fn_entrada_canal_externo(uuid,text,text,text,text,text,timestamptz) to service_role;
