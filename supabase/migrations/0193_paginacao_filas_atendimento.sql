-- As caixas e a ordem precisam ser aplicadas antes da paginação do histórico.
create or replace view public.atendimento_fila_consulta with (security_invoker = true) as
select c.*,
  (c.setor is null and c.responsavel is null and
   (c.ari_ativa_em is not null or (c.menu_enviado_em is not null and c.menu_respondido_em is null))) as automatica,
  (c.status <> 'resolvida' and c.adiada_ate is not null and c.adiada_ate > now() and
   (c.ultima_entrada_em is null or c.adiada_em is null or c.ultima_entrada_em <= c.adiada_em)) as adiada,
  (case c.prioridade when 'urgente' then 0 when 'alta' then 1 when 'baixa' then 3 else 2 end) as ordem_prioridade,
  (coalesce(c.nao_lidas, 0) > 0) as tem_nao_lidas
from public.atendimento_conversas c;

revoke all on public.atendimento_fila_consulta from public, anon, authenticated;
grant select on public.atendimento_fila_consulta to service_role;
