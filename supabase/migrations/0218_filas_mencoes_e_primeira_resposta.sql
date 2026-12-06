-- Filtros do inbox anterior preservam os identificadores das menções e a primeira resposta humana.
alter table public.atendimento_eventos add column mencionados uuid[] not null default '{}';
alter table public.atendimento_conversas_origem add column primeira_resposta_em timestamptz;
create index atendimento_eventos_mencoes_conversa on public.atendimento_eventos(conversa_id)
  where cardinality(mencionados)>0;

create view public.atendimento_fila_mencoes with (security_invoker=true) as
 select f.*, pessoas.mencionado from public.atendimento_fila_operacional f
 join lateral (
   select distinct pessoa as mencionado from public.atendimento_eventos e
   cross join lateral unnest(e.mencionados) as pessoa
   where e.conversa_id=f.id and cardinality(e.mencionados)>0
 ) pessoas on true;

create view public.atendimento_fila_sem_resposta with (security_invoker=true) as
 select f.* from public.atendimento_fila_operacional f
 where f.status<>'resolvida'
   and not exists(select from public.atendimento_conversas_origem o where o.conversa_id=f.id and o.primeira_resposta_em is not null)
   and not exists(select from public.whatsapp_mensagens m where m.conversa_id=f.id and m.direcao='saida' and m.enviado_por is not null
        and coalesce(m.status,'') not in ('falha','failed','preparando'));

revoke all on public.atendimento_fila_mencoes,public.atendimento_fila_sem_resposta from public,anon,authenticated;
grant select on public.atendimento_fila_mencoes,public.atendimento_fila_sem_resposta to service_role;
