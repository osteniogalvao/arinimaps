-- Cada conversa identifica um único contato por telefone/conta de canal (0156).
create table if not exists public.atendimento_empresas (
  id uuid primary key default gen_random_uuid(), nome text not null check(length(trim(nome)) between 1 and 150),
  dominio text, email text, telefone text, cidade text, uf text, setor text, observacoes text,
  organizacao_id uuid references public.organizations(id) on delete set null
);
alter table public.atendimento_conversas add column if not exists empresa_contato_id uuid references public.atendimento_empresas(id) on delete set null;
alter table public.atendimento_conversas_origem add column if not exists lead_antigo_id uuid;
alter table public.atendimento_filas add column if not exists pesquisa_satisfacao boolean not null default false;
create table if not exists public.atendimento_segmentos (
  id uuid primary key default gen_random_uuid(), nome text not null, tipo text not null check(tipo in ('conversa','contato')),
  pessoal boolean not null default true, autor uuid not null references public.profiles(user_id), condicoes jsonb not null default '[]'
);
create table if not exists public.atendimento_regras (
  id uuid primary key default gen_random_uuid(), nome text not null, ativo boolean not null default false,
  evento text not null check(evento in ('conversa_criada','conversa_atualizada','mensagem_criada','conversa_resolvida')),
  condicoes jsonb not null default '[]', acoes jsonb not null check(jsonb_typeof(acoes)='array' and jsonb_array_length(acoes) between 1 and 10)
);
create index if not exists atendimento_regras_ativas on public.atendimento_regras(evento) where ativo;
create table if not exists public.atendimento_regra_execucoes (
  id uuid primary key default gen_random_uuid(), regra_id uuid references public.atendimento_regras(id) on delete set null,
  conversa_id uuid not null references public.atendimento_conversas(id) on delete cascade,
  evento_id uuid not null, resultado text not null, created_at timestamptz not null default now(),unique(regra_id,evento_id)
);
create table if not exists public.atendimento_satisfacao (
  id uuid primary key default gen_random_uuid(), conversa_id uuid not null unique references public.atendimento_conversas(id) on delete cascade,
  agente uuid references public.profiles(user_id) on delete set null, token_hash text not null unique,
  estado text not null default 'preparada' check(estado in ('preparada','enviada','falha')),
  created_at timestamptz not null default now(), respondida_em timestamptz, nota int check(nota between 1 and 5), comentario text
);
create table if not exists public.atendimento_regra_saidas (
  id uuid primary key default gen_random_uuid(),execucao_id uuid not null references public.atendimento_regra_execucoes(id),
  conversa_id uuid not null references public.atendimento_conversas(id) on delete cascade,texto text not null,
  estado text not null default 'pendente' check(estado in ('pendente','processando','enviada','falha','conferir','cancelada')),
  criada_em timestamptz not null default now(),tentativa_em timestamptz
);
alter table public.whatsapp_mensagens add column if not exists automacao_saida_id uuid unique references public.atendimento_regra_saidas(id) on delete set null;
do $$ declare t text; begin
  foreach t in array array['atendimento_empresas','atendimento_segmentos','atendimento_regras','atendimento_regra_execucoes','atendimento_regra_saidas','atendimento_satisfacao'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to service_role',t);
  end loop;
end $$;

create or replace view public.atendimento_publico_comercial with (security_invoker=true) as
select c.id,c.codigo,c.telefone,c.nome,c.canal,c.setor,c.responsavel,c.status,c.prioridade,c.perfil_tipo,c.etiquetas,c.ultima_entrada_em,
  c.fila_caixa_id,c.fila_equipe_id,c.empresa_contato_id,(b.telefone is not null) bloqueado,
  coalesce(o.etapa::text,lg.dados->>'stage') etapa,coalesce(l.origem,lg.dados->>'origem') origem
from public.atendimento_conversas c left join public.atendimento_bloqueados b on b.telefone=c.telefone
left join public.opportunities o on o.id=c.opportunity_id left join public.leads l on l.id=o.lead_id
left join lateral (select r.dados from public.atendimento_conversas_origem m join public.crm_antigo_registros r
    on r.tabela='leads' and r.id_antigo=m.lead_antigo_id where m.conversa_id=c.id
    group by r.id_antigo,r.dados having (select count(distinct x.lead_antigo_id) from public.atendimento_conversas_origem x where x.conversa_id=c.id)=1) lg on true;
revoke all on public.atendimento_publico_comercial from public,anon,authenticated;
grant select on public.atendimento_publico_comercial to service_role;

create or replace function public.fn_atendimento_condicoes(p_ctx jsonb,p_condicoes jsonb) returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare cond jsonb; v jsonb; termo text; igual boolean; contem boolean; existe boolean;
begin
  if p_condicoes is null or jsonb_typeof(p_condicoes)<>'array' or jsonb_array_length(p_condicoes)>12 then return false; end if;
  for cond in select value from jsonb_array_elements(p_condicoes) loop
    if not p_ctx ? (cond->>'campo') then return false; end if;
    v:=p_ctx->(cond->>'campo'); termo:=lower(coalesce(cond->>'valor',''));
    existe:=v is not null and v not in ('null','[]','""');
    if jsonb_typeof(v)='array' then
      select coalesce(bool_or(lower(x)=termo),false) into igual from jsonb_array_elements_text(v) x;
      contem:=igual;
    else
      igual:=lower(coalesce(v#>>'{}',''))=termo; contem:=strpos(lower(coalesce(v#>>'{}','')),termo)>0;
    end if;
    if not (case cond->>'operador' when 'igual' then igual when 'diferente' then not igual
      when 'contem' then contem when 'nao_contem' then not contem when 'existe' then existe when 'nao_existe' then not existe else false end)
      then return false; end if;
  end loop;
  return true;
end $$;

create or replace function public.fn_atendimento_resultados_segmento(p_ator uuid,p_condicoes jsonb,p_pagina integer)
returns table(id uuid,nome text,codigo text,status text,total bigint) language sql stable set search_path=public,pg_temp as $$
  select v.id,v.nome,v.codigo,v.status,count(*) over() from atendimento_publico_comercial v
  where fn_atendimento_recebe_aviso(p_ator,v.id) and fn_atendimento_condicoes(to_jsonb(v),p_condicoes)
  order by v.nome nulls last,v.id limit 50 offset (greatest(1,least(p_pagina,100000))-1)*50;
$$;

create or replace function public.fn_atendimento_evento_regra() returns trigger language plpgsql set search_path=public,pg_temp as $$
declare evento_atual text; cid uuid; eid uuid; contexto jsonb; regra record; acao jsonb; execucao uuid; valor text; situacao text;
  mensagem jsonb:='{}'; anterior text:=coalesce(current_setting('arini.executando_regra',true),'');
begin
  if anterior='sim' or not exists(select from atendimento_regras where ativo) then return new; end if;
  if tg_table_name='whatsapp_mensagens' then
    if new.conversa_id is null or new.automacao_saida_id is not null then return new; end if;
    if tg_op='UPDATE' and old.conversa_id is not null then return new; end if;
    cid:=new.conversa_id; eid:=new.id; evento_atual:='mensagem_criada';
    mensagem:=jsonb_build_object('mensagem',new.texto,'direcao',new.direcao);
  else
    cid:=new.id; eid:=gen_random_uuid();
    if tg_op='INSERT' then evento_atual:='conversa_criada';
    elsif new.status='resolvida' and old.status is distinct from new.status then evento_atual:='conversa_resolvida';
    elsif (new.status,new.setor,new.responsavel,new.prioridade,new.etiquetas,new.fila_equipe_id,new.fila_caixa_id,new.empresa_contato_id)
      is distinct from (old.status,old.setor,old.responsavel,old.prioridade,old.etiquetas,old.fila_equipe_id,old.fila_caixa_id,old.empresa_contato_id) then evento_atual:='conversa_atualizada';
    else return new; end if;
  end if;
  if not exists(select from atendimento_regras where ativo and atendimento_regras.evento=evento_atual) then return new; end if;
  select to_jsonb(v)||mensagem into contexto from atendimento_publico_comercial v where id=cid;
  perform set_config('arini.executando_regra','sim',true);
  for regra in select * from atendimento_regras r where ativo and r.evento=evento_atual order by id loop
    if not fn_atendimento_condicoes(contexto,regra.condicoes) then continue; end if;
    insert into atendimento_regra_execucoes(regra_id,conversa_id,evento_id,resultado) values(regra.id,cid,eid,'executando')
      on conflict(regra_id,evento_id) do nothing returning id into execucao;
    if execucao is null then continue; end if;
    begin
      for acao in select value from jsonb_array_elements(regra.acoes) loop
        valor:=trim(acao->>'valor');
        case acao->>'tipo'
          when 'prioridade' then update atendimento_conversas set prioridade=valor where id=cid;
          when 'status' then
            if valor not in ('aberta','pendente','resolvida') then raise exception 'Status inválido'; end if;
            update atendimento_conversas set status=valor,resolvida_em=case when valor='resolvida' then coalesce(resolvida_em,now()) end where id=cid;
          when 'etiqueta' then update atendimento_conversas set etiquetas=array_append(etiquetas,valor) where id=cid and not valor=any(etiquetas);
          when 'remover_etiqueta' then update atendimento_conversas set etiquetas=array_remove(etiquetas,valor) where id=cid;
          when 'equipe' then
            if not exists(select from atendimento_filas where id=valor::uuid and tipo='equipe' and ativo) then raise exception 'Equipe indisponível'; end if;
            update atendimento_conversas set fila_equipe_id=valor::uuid where id=cid;
          when 'responsavel' then
            if not exists(select from profiles p left join atendimento_permissoes ap on ap.user_id=p.user_id
              where p.user_id=valor::uuid and p.ativo and p.role in ('admin_central','analista_arini') and ap.papel is distinct from 'bloqueado') then raise exception 'Responsável indisponível'; end if;
            update atendimento_conversas set responsavel=valor::uuid where id=cid;
          when 'nota' then insert into atendimento_eventos(conversa_id,acao,texto) values(cid,'nota',valor);
          when 'mensagem' then insert into atendimento_regra_saidas(execucao_id,conversa_id,texto) values(execucao,cid,valor);
          else raise exception 'Ação desconhecida';
        end case;
      end loop;
      situacao:='concluida';
    exception when others then situacao:='falha_'||sqlstate;
    end;
    update atendimento_regra_execucoes set resultado=situacao where id=execucao;
  end loop;
  perform set_config('arini.executando_regra',anterior,true);
  return new;
end $$;
drop trigger if exists atendimento_regra_conversa on public.atendimento_conversas;
create trigger atendimento_regra_conversa after insert or update on public.atendimento_conversas for each row execute function public.fn_atendimento_evento_regra();
drop trigger if exists atendimento_regra_mensagem on public.whatsapp_mensagens;
create trigger atendimento_regra_mensagem after insert or update of conversa_id on public.whatsapp_mensagens for each row execute function public.fn_atendimento_evento_regra();

create or replace function public.fn_atendimento_reservar_saida_regra()
returns table(id uuid,conversa_id uuid,telefone text,texto text) language plpgsql set search_path=public,pg_temp as $$
begin
  -- Uma queda após entregar ao provedor exige conferência; repetir poderia duplicar a mensagem.
  update atendimento_regra_saidas s set estado='conferir' where estado='processando' and tentativa_em<now()-interval '10 minutes';
  update atendimento_regra_saidas s set estado='cancelada' from atendimento_regra_execucoes e left join atendimento_regras r on r.id=e.regra_id,
    atendimento_conversas c where s.estado='pendente' and s.execucao_id=e.id and c.id=s.conversa_id
    and (r.ativo is not true or exists(select from atendimento_bloqueados b where b.telefone=c.telefone));
  return query with proxima as (select s.id from atendimento_regra_saidas s where s.estado='pendente' order by s.criada_em,s.id for update skip locked limit 1),
    reservada as (update atendimento_regra_saidas s set estado='processando',tentativa_em=now() from proxima p where s.id=p.id
    returning s.id,s.conversa_id,s.texto)
    select r.id,r.conversa_id,c.telefone,r.texto from reservada r join atendimento_conversas c on c.id=r.conversa_id;
end $$;
revoke all on function public.fn_atendimento_reservar_saida_regra() from public,anon,authenticated;
grant execute on function public.fn_atendimento_reservar_saida_regra() to service_role;

create or replace function public.fn_atendimento_metricas_csat(p_dias integer)
returns table(agente uuid,enviadas bigint,respostas bigint,media numeric,notas int[]) language sql stable set search_path=public,pg_temp as $$
  select s.agente,count(*) filter(where estado='enviada' or nota is not null),count(nota),round(avg(nota),2),
    array[(count(*) filter(where nota=1))::int,(count(*) filter(where nota=2))::int,(count(*) filter(where nota=3))::int,
          (count(*) filter(where nota=4))::int,(count(*) filter(where nota=5))::int]
  from atendimento_satisfacao s where created_at>=now()-make_interval(days=>least(greatest(p_dias,1),365))
  group by s.agente order by count(nota) desc;
$$;
revoke all on function public.fn_atendimento_condicoes(jsonb,jsonb),public.fn_atendimento_resultados_segmento(uuid,jsonb,int),
  public.fn_atendimento_evento_regra(),public.fn_atendimento_metricas_csat(int) from public,anon,authenticated;
grant execute on function public.fn_atendimento_condicoes(jsonb,jsonb),public.fn_atendimento_resultados_segmento(uuid,jsonb,int),
  public.fn_atendimento_evento_regra(),public.fn_atendimento_metricas_csat(int) to service_role;
