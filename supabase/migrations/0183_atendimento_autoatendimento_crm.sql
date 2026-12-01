-- 0183 · Áudios do Carlos de 01/12/2026
--
-- 1. O menu do WhatsApp ganha opções de AUTOATENDIMENTO, configuráveis em
--    CRM › Atendimento › Configurações como qualquer outra opção:
--      · localizacao: pede a localização (ou o código do CAR) e responde com a
--        consulta da área (o mesmo atendimento automático que já existia);
--      · cotacao: responde na hora a cotação (boi gordo por padrão; a palavra
--        da etiqueta escolhe outro produto, ex.: "milho");
--      · safra: responde a safra da Conab.
-- 2. A conversa que chega a um setor (pelo menu, pelo telefone reconhecido ou
--    transferida por alguém) abre sozinha um item no funil "Atendimento" do
--    setor, para o setor delegar e acompanhar no CRM. O Comercial fica de fora:
--    ele já recebe leads pelo rodízio. Liga/desliga em Configurações.
-- Idempotente.

-- 1. Novas ações das opções do menu
alter table public.atendimento_menu_opcoes drop constraint if exists atendimento_menu_opcoes_acao_check;
alter table public.atendimento_menu_opcoes add constraint atendimento_menu_opcoes_acao_check
  check (acao in ('setor', 'ari', 'localizacao', 'cotacao', 'safra'));

-- opções prontas, com a próxima tecla livre (1 a 20); "0" continua por último
do $$
declare
  v_chave text;
  v_ordem int;
  r record;
begin
  for r in select * from (values
    ('localizacao', 'Consultar uma área (enviar a localização)', 'consulta-area'),
    ('cotacao', 'Cotação do boi gordo', 'cotacao')
  ) as t(acao, rotulo, etiqueta)
  loop
    continue when exists (select 1 from public.atendimento_menu_opcoes where acao = r.acao);
    select g.n::text into v_chave from generate_series(1, 20) as g(n)
      where not exists (select 1 from public.atendimento_menu_opcoes o where o.chave = g.n::text) order by g.n limit 1;
    continue when v_chave is null;
    select coalesce(max(ordem), 0) + 1 into v_ordem from public.atendimento_menu_opcoes where chave <> '0';
    insert into public.atendimento_menu_opcoes (ordem, chave, rotulo, setor, etiqueta, acao)
      values (v_ordem, v_chave, r.rotulo, null, r.etiqueta, r.acao)
      on conflict (chave) do nothing;
  end loop;
  update public.atendimento_menu_opcoes set ordem = 99 where chave = '0';
end $$;

-- 2. Item automático no CRM do setor
insert into public.settings (chave, valor) values ('atendimento_crm_automatico', 'true'::jsonb)
  on conflict (chave) do nothing;

create or replace function public.fn_atendimento_crm_automatico(p_conversa uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c atendimento_conversas%rowtype;
  p crm_pipelines%rowtype;
  e crm_etapas%rowtype;
  i crm_itens%rowtype;
  v_atual record;
  v_canal text;
  v_contato text;
  v_responsavel uuid;
begin
  select * into c from atendimento_conversas where id = p_conversa for update;
  if not found or c.setor is null or c.setor in ('comercial', 'diretoria') then return null; end if;
  -- já tem item aberto no CRM deste setor: só acompanha o responsável
  if c.crm_item_id is not null then
    select it.id, it.status, it.responsavel, pl.setor into v_atual
      from crm_itens it join crm_pipelines pl on pl.id = it.pipeline_id where it.id = c.crm_item_id;
    if found and v_atual.status = 'aberto' and v_atual.setor = c.setor then
      if c.responsavel is not null and v_atual.responsavel is distinct from c.responsavel then
        update crm_itens set responsavel = c.responsavel where id = v_atual.id;
      end if;
      return jsonb_build_object('id', v_atual.id, 'novo', false);
    end if;
  end if;
  -- funil "Atendimento" do setor (criado na primeira vez)
  select * into p from crm_pipelines where setor = c.setor and nome = 'Atendimento' order by created_at limit 1;
  if not found then
    insert into crm_pipelines (setor, nome, descricao)
      values (c.setor, 'Atendimento', 'Conversas do WhatsApp e das redes que chegaram ao setor.') returning * into p;
    insert into crm_etapas (pipeline_id, nome, ordem, sla_horas, final) values
      (p.id, 'Novo', 1, 24, false), (p.id, 'Em atendimento', 2, 72, false),
      (p.id, 'Aguardando o cliente', 3, 168, false), (p.id, 'Resolvido', 4, null, true);
  end if;
  if not p.ativo then return null; end if;
  select * into e from crm_etapas where pipeline_id = p.id order by ordem, id limit 1;
  if not found then return null; end if;
  v_canal := case when c.telefone like 'ig:%' then 'Instagram' when c.telefone like 'fb:%' then 'Messenger'
    when c.telefone like 'site:%' then 'Chat do site' when c.telefone like 'tg:%' then 'Telegram' else 'WhatsApp' end;
  v_contato := case when v_canal = 'WhatsApp' then '+' || c.telefone else 'Contato do ' || v_canal end;
  select user_id into v_responsavel from profiles where user_id = c.responsavel and ativo and role in ('admin_central', 'analista_arini');
  insert into crm_itens (pipeline_id, etapa_id, titulo, responsavel, descricao, dados, prazo_etapa, opportunity_id)
    values (p.id, e.id, left(v_canal || ' · ' || coalesce(c.nome, v_contato), 200), v_responsavel,
      left('Aberto automaticamente pelo Atendimento (' || c.codigo || '). Contato: ' || v_contato || E'.\nÚltima mensagem: ' || coalesce(c.ultimo_texto, ''), 5000),
      jsonb_build_object('telefone', v_contato, 'atendimento', c.codigo),
      case when e.sla_horas is not null and not e.final then now() + make_interval(hours => e.sla_horas) else null end,
      c.opportunity_id)
    returning * into i;
  insert into crm_item_eventos (item_id, tipo, autor, texto)
    values (i.id, 'criado', null, 'Criado em "' || e.nome || '" automaticamente pelo Atendimento ' || c.codigo);
  update atendimento_conversas set crm_item_id = i.id where id = c.id;
  insert into atendimento_eventos (conversa_id, acao, texto)
    values (c.id, 'crm', 'Item ' || i.codigo || ' aberto automaticamente no CRM de ' || c.setor || ' (funil "Atendimento").');
  return jsonb_build_object('id', i.id, 'codigo', i.codigo, 'novo', true);
end $$;
revoke all on function public.fn_atendimento_crm_automatico(uuid) from public, anon, authenticated;
grant execute on function public.fn_atendimento_crm_automatico(uuid) to service_role;
