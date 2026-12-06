-- Os setores da antiga imobiliária também participam do chat, agenda, prazos e carga da Matriz.
create or replace function public.setores_da_matriz()
returns text[] language sql immutable set search_path = '' as $$
  select array['diretoria', 'operacoes', 'comercial', 'financeiro', 'juridico', 'marketing', 'marketing_trafego', 'cartografia', 'suporte', 'seguranca', 'captacao', 'administrativo', 'recepcao', 'locacao']::text[];
$$;

alter table public.agenda_reunioes drop constraint if exists agenda_reunioes_setor_check;
alter table public.agenda_reunioes add constraint agenda_reunioes_setor_check
  check (setor = any(public.setores_da_matriz()));

alter table public.atendimento_setores_horario drop constraint if exists atendimento_setores_horario_setor_check;
alter table public.atendimento_setores_horario add constraint atendimento_setores_horario_setor_check
  check (setor = any(public.setores_da_matriz()));

alter table public.automacao_regras drop constraint if exists automacao_regras_setor_check;
alter table public.automacao_regras add constraint automacao_regras_setor_check
  check (setor = any(public.setores_da_matriz()));

alter table public.imovel_observacoes drop constraint if exists imovel_observacoes_setor_check;
alter table public.imovel_observacoes add constraint imovel_observacoes_setor_check
  check (setor = any(public.setores_da_matriz()));

insert into public.chat_conversas (tipo, setor)
select 'setor', s from unnest(public.setores_da_matriz()) s
on conflict (setor) where tipo = 'setor' do nothing;

insert into public.matriz_prazos (setor, regra)
select s, '' from unnest(public.setores_da_matriz()) s
on conflict (setor, regra) do nothing;

create or replace function public.fn_matriz_carga()
returns table (setor text, abertas int, vencidas int, nivel3 int, novas24 int, concluidas24 int,
               pessoas int, capacidade int, deficit boolean)
language sql stable security definer set search_path = '' as $$
  with s(setor) as (
    select unnest(public.setores_da_matriz())
  ), t as (
    select t.setor,
      count(*) filter (where t.status in ('aberta','andamento','aguardando','bloqueada'))::int abertas,
      count(*) filter (where t.status in ('aberta','andamento','aguardando','bloqueada')
                         and t.prazo < (now() at time zone 'America/Sao_Paulo')::date)::int vencidas,
      count(*) filter (where t.status in ('aberta','andamento','aguardando','bloqueada') and t.nivel_cobranca = 3)::int nivel3,
      count(*) filter (where t.created_at > now() - interval '24 hours')::int novas24,
      count(*) filter (where t.status = 'concluida' and t.concluida_em > now() - interval '24 hours')::int concluidas24
    from public.tasks t group by t.setor
  ), p as (
    select x.setor, count(*)::int pessoas, coalesce(sum(pr.capacidade_tarefas), 0)::int capacidade
      from s x join public.profiles pr
        on pr.ativo and (pr.role = 'admin_central' and x.setor = 'diretoria'
                         or pr.role = 'analista_arini' and x.setor = any(pr.setores))
     group by x.setor
  )
  select s.setor, coalesce(t.abertas,0), coalesce(t.vencidas,0), coalesce(t.nivel3,0), coalesce(t.novas24,0),
         coalesce(t.concluidas24,0), coalesce(p.pessoas,0), coalesce(p.capacidade,0),
         (coalesce(t.abertas,0) > 0 and coalesce(p.pessoas,0) = 0)
           or coalesce(t.abertas,0) > coalesce(p.capacidade,0)
           or coalesce(t.vencidas,0) >= (public.fn_matriz_prazo(s.setor, null)).critico
  from s left join t on t.setor = s.setor left join p on p.setor = s.setor;
$$;

create or replace function public.fn_matriz_resumo(p_forcar boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r record; txt text; partes text[] := '{}'; deficit text[] := '{}'; g uuid; n int := 0;
  tot_ab int := 0; tot_ve int := 0; tot_n3 int := 0; tot_co int := 0;
  nomes jsonb := '{"operacoes":"Operações","comercial":"Comercial","financeiro":"Financeiro","juridico":"Jurídico",
    "marketing":"Marketing Produção","marketing_trafego":"Marketing Tráfego","cartografia":"Cartografia e Dados",
    "suporte":"Suporte","seguranca":"Segurança","diretoria":"Diretoria","captacao":"Captação","administrativo":"Administrativo imobiliário","recepcao":"Recepção","locacao":"Locação"}';
begin
  -- uma vez por dia, a partir das 7 h (ou quando a Diretoria pede na tela)
  if not p_forcar and (exists (select 1 from public.matriz_resumos where dia = hoje and setor = '')
                       or extract(hour from now() at time zone 'America/Sao_Paulo') < 7) then
    return 0;
  end if;

  for r in select * from public.fn_matriz_carga() order by vencidas desc, abertas desc loop
    tot_ab := tot_ab + r.abertas; tot_ve := tot_ve + r.vencidas; tot_n3 := tot_n3 + r.nivel3; tot_co := tot_co + r.concluidas24;
    txt := case
      when r.abertas = 0 then 'Sem tarefas abertas.'
      else r.abertas || ' aberta(s), ' || r.vencidas || ' vencida(s)'
           || case when r.nivel3 > 0 then ', ' || r.nivel3 || ' além do limite' else '' end
           || '. ' || r.concluidas24 || ' concluída(s) e ' || r.novas24 || ' nova(s) nas últimas 24 h.'
    end
    || case
      when r.abertas > 0 and r.pessoas = 0 then ' Ninguém está no setor: defina a equipe.'
      when r.deficit then ' Acima do que o setor consegue entregar (' || r.pessoas || ' pessoa(s), capacidade ' || r.capacidade || ').'
      else '' end;
    insert into public.matriz_resumos (dia, setor, texto, dados)
    values (hoje, r.setor, txt, to_jsonb(r))
    on conflict (dia, setor) do update set texto = excluded.texto, dados = excluded.dados, created_at = now();
    n := n + 1;
    if r.vencidas > 0 or r.deficit then
      partes := partes || ((nomes->>r.setor) || ': ' || r.vencidas || ' vencida(s)');
    end if;
    if r.deficit then deficit := deficit || (nomes->>r.setor); end if;

    -- gestor recebe o resumo do próprio setor quando há algo vencido
    if r.vencidas > 0 then
      for g in select user_id from public.profiles where ativo and role = 'analista_arini' and r.setor = any(setores_gestor) loop
        perform public.fn_notificar(g, 'info', 'Resumo do setor ' || (nomes->>r.setor), txt,
          '/admin/tarefas?setor=' || r.setor, 'resumo:' || hoje || ':' || r.setor);
      end loop;
    end if;
  end loop;

  txt := case when tot_ab = 0 then 'Nenhuma tarefa aberta em toda a Matriz.'
    else tot_ab || ' tarefa(s) aberta(s) e ' || tot_ve || ' vencida(s) na Matriz'
         || case when tot_n3 > 0 then ', ' || tot_n3 || ' além do limite do setor' else '' end
         || '. ' || tot_co || ' concluída(s) nas últimas 24 h.' end
    || case when array_length(partes, 1) > 0 then ' Pede atenção: ' || array_to_string(partes[1:4], '; ') || '.' else ' Nada vencido.' end
    || case when array_length(deficit, 1) > 0 then ' Setor(es) com déficit: ' || array_to_string(deficit, ', ') || '.' else '' end;
  insert into public.matriz_resumos (dia, setor, texto, dados)
  values (hoje, '', txt, jsonb_build_object('abertas', tot_ab, 'vencidas', tot_ve, 'nivel3', tot_n3, 'concluidas24', tot_co, 'deficit', to_jsonb(deficit)))
  on conflict (dia, setor) do update set texto = excluded.texto, dados = excluded.dados, created_at = now();

  for g in select user_id from public.profiles where ativo and role = 'admin_central' loop
    perform public.fn_notificar(g, 'info', 'Resumo do dia da Ari', txt, '/admin', 'resumo:' || hoje);
  end loop;
  insert into public.audit_log (user_id, acao, entidade, dados_depois)
  values (null, 'resumo_diario_ari', 'matriz_resumos', jsonb_build_object('regra', 'matriz_resumo', 'dia', hoje, 'texto', txt));
  return n + 1;
end $$;

alter table public.agenda_reunioes add column if not exists oportunidade_id uuid
  references public.opportunities(id) on delete set null;
create index if not exists agenda_reunioes_oportunidade on public.agenda_reunioes(oportunidade_id, inicio)
  where oportunidade_id is not null;

-- Cria o compromisso e seu vínculo na mesma transação. Reutiliza a alçada, o
-- lembrete, a auditoria e a validação de horários que a agenda setorial já usa.
create or replace function public.fn_agendar_lead(p_oportunidade uuid, p_tipo text, p_inicio timestamptz,
  p_fim timestamptz, p_observacoes text, p_setor text)
returns uuid language plpgsql security definer set search_path='' as $$
declare codigo_op text; encontro uuid;
begin
  if p_setor not in ('comercial','recepcao','administrativo') or not public.fn_tem_setor(p_setor) then
    raise exception 'Sem acesso à agenda comercial.' using errcode='42501';
  end if;
  if p_tipo is null or p_tipo not in ('Visita','Reunião','Ligação','Retorno','Assinatura') then
    raise exception 'Tipo de compromisso inválido.' using errcode='22023';
  end if;
  select codigo into strict codigo_op from public.oportunidades_oficiais where id=p_oportunidade;
  encontro := public.fn_agenda_reuniao_salvar(null,null,p_setor,p_tipo || ' · ' || codigo_op,
    auth.uid(),p_inicio,p_fim,coalesce(p_observacoes,''),60,null,'agendada');
  update public.agenda_reunioes set oportunidade_id=p_oportunidade where id=encontro;
  return encontro;
end $$;
revoke all on function public.fn_agendar_lead(uuid,text,timestamptz,timestamptz,text,text) from public,anon;
grant execute on function public.fn_agendar_lead(uuid,text,timestamptz,timestamptz,text,text) to authenticated;
