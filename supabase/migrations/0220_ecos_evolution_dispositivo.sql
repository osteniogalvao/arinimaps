create table if not exists public.atendimento_ecos_whatsapp(
 id uuid primary key default gen_random_uuid(), wa_id text not null unique, telefone text not null,
 linha_id uuid references public.atendimento_linhas_whatsapp(id), instancia text not null,
 evento text not null,tipo text not null,texto text,evento_em timestamptz not null,criado_em timestamptz not null default now(),
 disponivel_em timestamptz not null default (now()+interval '90 seconds'),conferido_em timestamptz,
 conversa_id uuid references public.atendimento_conversas(id) on delete cascade
);
create index if not exists atendimento_ecos_whatsapp_prontos on public.atendimento_ecos_whatsapp(disponivel_em) where conferido_em is null;
create index if not exists atendimento_ecos_whatsapp_historico on public.atendimento_ecos_whatsapp(conversa_id,evento_em desc,id desc);
create table if not exists public.atendimento_recibos_whatsapp(wa_id text primary key,status text not null check(status in('sent','delivered','read','failed')),alterado_em timestamptz not null default now());
create index if not exists atendimento_recibos_whatsapp_idade on public.atendimento_recibos_whatsapp(alterado_em);
alter table public.atendimento_ecos_whatsapp enable row level security;
alter table public.atendimento_recibos_whatsapp enable row level security;
revoke all on public.atendimento_ecos_whatsapp,public.atendimento_recibos_whatsapp from public,anon,authenticated;
grant select on public.atendimento_ecos_whatsapp,public.atendimento_recibos_whatsapp to service_role;

create or replace function public.fn_guardar_eco_evolution(p_linha uuid,p_instancia text,p_numero text,p_evento text,p_tipo text,p_texto text,p_instante timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare chave text; tel text; reserva uuid;
begin
 if p_instancia is null or p_instancia !~ '^[A-Za-z0-9._-]{1,100}$' or p_numero is null or p_numero !~ '^[1-9][0-9]{7,14}$'
  or nullif(trim(p_evento),'') is null or length(p_evento)>250 or p_tipo is null or p_tipo not in ('text','image','audio','video','document','sticker','location')
  or octet_length(coalesce(p_texto,''))>262144 then raise exception using errcode='22023',message='Eco inválido.';end if;
 if p_linha is not null and not exists(select from public.atendimento_linhas_whatsapp l join public.atendimento_filas f on f.id=l.caixa_id
   where l.id=p_linha and l.ativa and l.provedor='evolution' and l.identificador=p_instancia and f.ativo and f.tipo='caixa' and f.canal='whatsapp') then
   raise exception using errcode='42501',message='Linha indisponível.';end if;
 chave:=case when p_linha is null then p_evento else 'waL:'||p_linha||':'||encode(sha256(convert_to(p_evento,'UTF8')),'hex') end;
 tel:=case when p_linha is null then p_numero else 'wa:'||p_linha||':'||p_numero end;
 if exists(select from public.atendimento_bloqueados where telefone=tel) then return null; end if;
 if exists(select from public.whatsapp_mensagens where wa_id=chave and direcao='saida' and telefone=tel) then return null; end if;
 insert into public.atendimento_ecos_whatsapp(wa_id,telefone,linha_id,instancia,evento,tipo,texto,evento_em)
   values(chave,tel,p_linha,p_instancia,p_evento,p_tipo,p_texto,least(coalesce(p_instante,now()),now()))
   on conflict(wa_id) do nothing returning id into reserva;
 return reserva;
end $$;

create or replace function public.fn_recibo_eco_evolution(p_wa_id text,p_status text) returns void language plpgsql security definer set search_path='' as $$
begin
 if nullif(p_wa_id,'') is null or length(p_wa_id)>250 or p_status is null or p_status not in ('sent','delivered','read','failed') then return;end if;
 insert into public.atendimento_recibos_whatsapp as r(wa_id,status) values(p_wa_id,p_status)
   on conflict(wa_id) do update set status=excluded.status,alterado_em=now()
   where (r.status in('sent','failed') and excluded.status in('delivered','read')) or (r.status='sent' and excluded.status='failed') or (r.status='delivered' and excluded.status='read');
 update public.whatsapp_mensagens m set status=r.status from public.atendimento_recibos_whatsapp r
   where m.wa_id=p_wa_id and r.wa_id=p_wa_id and m.direcao='saida' and m.status is distinct from r.status
     and (coalesce(m.status,'sent') in('sent','preparando','failed','enviada') or (m.status='delivered' and r.status='read'));
end $$;
create or replace function public.fn_confirmacao_eco_evolution() returns trigger language plpgsql security definer set search_path='' as $$
declare recibo text;
begin
 if new.direcao='saida' and new.wa_id is not null then
   select r.status into recibo from public.atendimento_recibos_whatsapp r where r.wa_id=new.wa_id;
   if recibo is not null and (coalesce(new.status,'sent') in('sent','enviada','preparando') or new.status in('delivered','failed') and recibo='read' or new.status='failed' and recibo='delivered') then new.status:=recibo; end if;
 end if;
 return new;
end $$;
drop trigger if exists atendimento_eco_confirmacao on public.whatsapp_mensagens;
create trigger atendimento_eco_confirmacao before insert or update of wa_id,status on public.whatsapp_mensagens
  for each row execute function public.fn_confirmacao_eco_evolution();

create or replace function public.fn_reconciliar_ecos_evolution() returns integer language plpgsql security definer set search_path='' as $$
declare e record; ref uuid; nome_setor text; caixa uuid; total integer:=0;
begin
 for e in select * from public.atendimento_ecos_whatsapp where conferido_em is null and disponivel_em<=now() order by disponivel_em,id limit 100 for update skip locked loop
  ref:=null;nome_setor:=null;caixa:=null;
  select m.conversa_id into ref from public.whatsapp_mensagens m where m.wa_id=e.wa_id;
  if not found and not exists(select from public.atendimento_bloqueados where telefone=e.telefone) then
   if e.linha_id is not null then
    select l.setor,l.caixa_id into nome_setor,caixa from public.atendimento_linhas_whatsapp l where l.id=e.linha_id;
   end if;
   insert into public.atendimento_conversas as c(telefone,canal,setor,fila_caixa_id,status,nao_lidas,ultima_saida_em,ultima_mensagem_em,ultimo_texto)
    values(e.telefone,'whatsapp',nome_setor,caixa,'aberta',0,e.evento_em,e.evento_em,left(e.texto,300))
    on conflict(telefone) do update set ultima_saida_em=greatest(c.ultima_saida_em,excluded.ultima_saida_em),
      ultima_mensagem_em=greatest(c.ultima_mensagem_em,excluded.ultima_mensagem_em),
      ultimo_texto=case when c.ultima_mensagem_em<=excluded.ultima_mensagem_em then excluded.ultimo_texto else c.ultimo_texto end
    returning id into ref;
  end if;
  update public.atendimento_ecos_whatsapp set conferido_em=now(),conversa_id=ref where id=e.id;
  total:=total+1;
 end loop;
 delete from public.atendimento_recibos_whatsapp where wa_id in (
   select r.wa_id from public.atendimento_recibos_whatsapp r where r.alterado_em<now()-interval '30 days'
     and not exists(select from public.atendimento_ecos_whatsapp preservado where preservado.wa_id=r.wa_id)
   order by r.alterado_em limit 500
 );
 return total;
end $$;

create or replace view public.atendimento_historico_mensagens with (security_invoker=true) as
 select m.id,m.wa_id,m.telefone,m.direcao,m.tipo,m.texto,m.status,m.erro,m.enviado_por,m.created_at,m.editada_em,m.conversa_id,m.canal,false as origem_dispositivo,null::text as instancia_dispositivo,aceite.id as copia_dispositivo_id
 from public.whatsapp_mensagens m left join public.atendimento_ecos_whatsapp aceite on aceite.wa_id=m.wa_id and aceite.telefone=m.telefone
 union all
 select e.id,e.wa_id,e.telefone,'saida',e.tipo,e.texto,coalesce(r.status,'sent'),null::text,null::uuid,e.evento_em,null::timestamptz,e.conversa_id,'whatsapp',true,e.instancia,e.id
 from public.atendimento_ecos_whatsapp e left join public.atendimento_recibos_whatsapp r on r.wa_id=e.wa_id
 where e.conferido_em is not null and e.conversa_id is not null and not exists(select from public.whatsapp_mensagens m where m.wa_id=e.wa_id);
revoke all on public.atendimento_historico_mensagens from public,anon,authenticated;
grant select on public.atendimento_historico_mensagens to service_role;
revoke all on function public.fn_confirmacao_eco_evolution(), public.fn_guardar_eco_evolution(uuid,text,text,text,text,text,timestamptz),public.fn_recibo_eco_evolution(text,text),public.fn_reconciliar_ecos_evolution() from public,anon,authenticated;
grant execute on function public.fn_guardar_eco_evolution(uuid,text,text,text,text,text,timestamptz),public.fn_recibo_eco_evolution(text,text),public.fn_reconciliar_ecos_evolution() to service_role;

-- Uma resposta realmente originada no aparelho retira a conversa da fila sem resposta humana.
create or replace view public.atendimento_fila_sem_resposta with (security_invoker=true) as
 select f.* from public.atendimento_fila_operacional f
 where f.status<>'resolvida'
   and not exists(select from public.atendimento_conversas_origem o where o.conversa_id=f.id and o.primeira_resposta_em is not null)
   and not exists(select from public.whatsapp_mensagens m where m.conversa_id=f.id and m.direcao='saida' and m.enviado_por is not null
        and coalesce(m.status,'') not in ('falha','failed','preparando'))
   and not exists(select from public.atendimento_historico_mensagens h where h.conversa_id=f.id and h.origem_dispositivo and h.status<>'failed');
