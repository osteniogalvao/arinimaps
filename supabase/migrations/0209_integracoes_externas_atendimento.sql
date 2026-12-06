-- Bots e webhooks são ligados por caixa, por ação explícita da Diretoria.
-- A fila registra referências; a entrega reconfere a alçada no momento do envio.
create table public.atendimento_integracoes_externas (
  id uuid primary key default gen_random_uuid(), tipo text not null check(tipo in ('bot','webhook')),
  nome text not null, url text not null, caixa_id uuid references public.atendimento_filas(id),
  eventos text[] not null default '{}', token_hash text unique, segredo_cifrado text,
  ativa boolean not null default false, ligada_em timestamptz,
  check(not ativa or (caixa_id is not null and segredo_cifrado is not null and ligada_em is not null
    and (tipo<>'bot' or token_hash is not null)))
);
create unique index atendimento_bot_ativo_caixa on public.atendimento_integracoes_externas(caixa_id)
  where tipo='bot' and ativa;
alter table public.atendimento_conversas add column bot_transferido_em timestamptz;
create table public.atendimento_entregas_externas (
  id uuid primary key default gen_random_uuid(), destino_id uuid not null references public.atendimento_integracoes_externas(id),
  conversa_id uuid not null references public.atendimento_conversas(id), mensagem_id uuid,
  evento text not null, chave text not null, estado text not null default 'pendente',
  tentativas int not null default 0, proxima_em timestamptz not null default now(), reserva uuid,
  retorno int, criado_em timestamptz not null default now(), unique(destino_id,chave)
);
create index atendimento_entregas_prontas on public.atendimento_entregas_externas(proxima_em) where estado in ('pendente','reservada');
create table public.atendimento_bot_comandos (
  bot_id uuid not null references public.atendimento_integracoes_externas(id), chave text not null,
  conversa_id uuid not null references public.atendimento_conversas(id), criado_em timestamptz not null default now(),
  estado text not null, mensagem_id uuid, primary key(bot_id,chave)
);
alter table public.atendimento_integracoes_externas enable row level security;
alter table public.atendimento_entregas_externas enable row level security;
alter table public.atendimento_bot_comandos enable row level security;
revoke all on public.atendimento_integracoes_externas,public.atendimento_entregas_externas,public.atendimento_bot_comandos from public,anon,authenticated;
grant select,insert,update on public.atendimento_integracoes_externas,public.atendimento_entregas_externas,public.atendimento_bot_comandos to service_role;

create function public.fn_caixa_evento_externo(p_conversa uuid,p_mensagem uuid,p_evento text,p_chave text,p_em timestamptz)
returns void language sql security definer set search_path='' as $$
  insert into public.atendimento_entregas_externas(destino_id,conversa_id,mensagem_id,evento,chave)
  select d.id,c.id,p_mensagem,case when d.tipo='bot' then 'mensagem' else p_evento end,p_chave
  from public.atendimento_conversas c join public.atendimento_integracoes_externas d on d.caixa_id=c.fila_caixa_id
  where c.id=p_conversa and d.ativa and p_em>=d.ligada_em and (
    (d.tipo='webhook' and p_evento=any(d.eventos)) or
    (d.tipo='bot' and p_evento='mensagem_criada' and c.bot_transferido_em is null and c.responsavel is null and c.status<>'resolvida'
      and exists(select 1 from public.whatsapp_mensagens m where m.id=p_mensagem and m.direcao='entrada')))
  on conflict(destino_id,chave) do nothing
$$;

create function public.fn_externo_mensagem_atendimento() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.conversa_id is not null and coalesce(new.status,'') not in ('preparando','falha','failed','apagada','deleted') and not exists(select from public.atendimento_bloqueados where telefone=new.telefone) then
    perform public.fn_caixa_evento_externo(new.conversa_id,new.id,'mensagem_criada','m:'||new.id,new.created_at);
  end if;
  return new;
end $$;
create trigger trg_externo_mensagem_atendimento after insert or update of conversa_id,status on public.whatsapp_mensagens
 for each row when(new.conversa_id is not null) execute function public.fn_externo_mensagem_atendimento();

create function public.fn_externo_conversa_atendimento() returns trigger language plpgsql security definer set search_path='' as $$
declare ev text; agora timestamptz:=clock_timestamp();
begin
 if new.fila_caixa_id is null then return new; end if;
 if tg_op='INSERT' then ev:='conversa_criada';
 elsif old.fila_caixa_id is null and new.fila_caixa_id is not null then ev:='conversa_criada';
 elsif old.status is distinct from new.status and new.status='resolvida' then ev:='conversa_resolvida';
 elsif (old.status,old.fila_caixa_id,old.responsavel,old.prioridade,old.etiquetas) is distinct from
       (new.status,new.fila_caixa_id,new.responsavel,new.prioridade,new.etiquetas) then ev:='conversa_atualizada';
 else return new; end if;
 perform public.fn_caixa_evento_externo(new.id,null,ev,ev||':'||new.id||':'||extract(epoch from agora),agora);
 if tg_op='UPDATE' and old.fila_caixa_id is null then
   perform public.fn_caixa_evento_externo(new.id,m.id,'mensagem_criada','m:'||m.id,m.created_at)
   from public.whatsapp_mensagens m
   where m.conversa_id=new.id and coalesce(m.status,'') not in ('preparando','falha','failed','apagada','deleted')
     and not exists(select from public.atendimento_bloqueados b where b.telefone=new.telefone)
     and exists(select from public.atendimento_integracoes_externas d where d.ativa and d.caixa_id=new.fila_caixa_id and d.ligada_em<=m.created_at);
 end if;
 if ev='conversa_criada' and new.created_at>agora-interval '5 minutes' then
   perform public.fn_caixa_evento_externo(new.id,null,'contato_criado','contato:'||new.id,new.created_at);
 end if;
 return new;
end $$;
create trigger trg_externo_conversa_atendimento after insert or update of status,fila_caixa_id,responsavel,prioridade,etiquetas
 on public.atendimento_conversas for each row execute function public.fn_externo_conversa_atendimento();

create function public.fn_reservar_entregas_caixa() returns setof public.atendimento_entregas_externas
language sql security definer set search_path='' as $$
 with candidatas as (
   select id from public.atendimento_entregas_externas where estado in ('pendente','reservada') and proxima_em<=now()
   order by criado_em,id limit 12 for update skip locked
 )
 update public.atendimento_entregas_externas t set reserva=gen_random_uuid(),tentativas=t.tentativas+1,
   estado='reservada',proxima_em=now()+interval '5 minutes' from candidatas c where t.id=c.id returning t.*
$$;
revoke all on function public.fn_caixa_evento_externo(uuid,uuid,text,text,timestamptz),public.fn_externo_mensagem_atendimento(),
  public.fn_externo_conversa_atendimento(),public.fn_reservar_entregas_caixa() from public,anon,authenticated;
grant execute on function public.fn_reservar_entregas_caixa() to service_role;

create function public.fn_bot_alterar_conversa(p_bot uuid,p_conversa uuid,p_acao text,p_adicionar text[],p_remover text[],p_motivo text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.atendimento_conversas%rowtype; novas text[];
begin
 select c1.* into c from public.atendimento_conversas c1 join public.atendimento_integracoes_externas b
   on b.id=p_bot and b.ativa and b.tipo='bot' and b.caixa_id=c1.fila_caixa_id
   where c1.id=p_conversa and c1.bot_transferido_em is null and c1.responsavel is null and c1.status<>'resolvida'
   for update of c1;
 if not found then raise exception 'Conversa indisponível para este bot.' using errcode='42501'; end if;
 if p_acao='etiquetas' then
   select coalesce(array_agg(distinct v order by v),'{}') into novas from unnest(coalesce(c.etiquetas,'{}') || coalesce(p_adicionar,'{}')) v
    where length(v) between 1 and 30 and not(v=any(coalesce(p_remover,'{}')));
   if cardinality(novas)>12 then raise exception 'O limite é de 12 etiquetas.' using errcode='22023'; end if;
   update public.atendimento_conversas set etiquetas=novas where id=c.id;
   return jsonb_build_object('ok',true,'etiquetas',novas);
 elsif p_acao='transferir' then
   update public.atendimento_conversas set bot_transferido_em=now(),status='aberta' where id=c.id;
   insert into public.atendimento_eventos(conversa_id,acao,de_setor,para_setor,texto)
     values(c.id,'transferir',c.setor,c.setor,coalesce(nullif(left(p_motivo,500),''),'Bot solicitou atendimento humano.'));
   return jsonb_build_object('ok',true,'conversation_id',c.id,'bot_status','transferida');
 end if;
 raise exception 'Ação inválida.' using errcode='22023';
end $$;
revoke all on function public.fn_bot_alterar_conversa(uuid,uuid,text,text[],text[],text) from public,anon,authenticated;
grant execute on function public.fn_bot_alterar_conversa(uuid,uuid,text,text[],text[],text) to service_role;
