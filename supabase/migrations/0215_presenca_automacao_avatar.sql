alter table public.atendimento_atendentes add column if not exists visto_em timestamptz;
alter table public.atendimento_conversas add column if not exists avatar_tentativa_em timestamptz,
  add column if not exists avatar_arquivo text,add column if not exists avatar_em timestamptz;

create or replace function public.fn_atendimento_no_expediente(p_caixa uuid,p_quando timestamptz)
returns boolean language sql stable set search_path=public,pg_temp as $$
  select case when jsonb_array_length(f.horarios)=0 then null else exists(
    select from jsonb_array_elements(f.horarios) h
    where (h->>'dia_semana')::int=extract(dow from p_quando at time zone f.fuso) and (h->>'aberto')::boolean
      and (p_quando at time zone f.fuso)::time >= (h->>'abre')::time and (p_quando at time zone f.fuso)::time < (h->>'fecha')::time
  ) end from atendimento_filas f where f.id=p_caixa and f.tipo='caixa';
$$;

-- A visualização ao vivo respeita as mesmas permissões de notificação da conversa.
create or replace function public.fn_atendimento_agentes_ao_vivo(p_ator uuid)
returns table(id uuid,nome text,presenca text,abertas bigint,pendentes bigint,primeira_vencida bigint,proxima_vencida bigint,resolucao_vencida bigint)
language sql stable set search_path=public,pg_temp as $$
  with autorizado as (
    select from profiles p left join atendimento_permissoes ap on ap.user_id=p.user_id where p.user_id=p_ator and p.ativo
      and p.role in ('admin_central','analista_arini') and (p.role='admin_central' or 'diretoria'=any(p.setores)
        or (ap.papel is distinct from 'bloqueado' and (p.atendimento_recepcao or ap.papel='administrador')))
  ), carga as (
    select c.responsavel, count(*) filter(where c.status='aberta') abertas,count(*) filter(where c.status='pendente') pendentes,
      count(*) filter(where s.primeira_ate<now()) primeira,count(*) filter(where s.proxima_ate<now()) proxima,count(*) filter(where s.resolucao_ate<now()) resolucao
    from autorizado cross join atendimento_conversas c left join lateral fn_atendimento_sla_fila(c.id) s on true
    where c.status in ('aberta','pendente') and c.responsavel is not null and fn_atendimento_recebe_aviso(p_ator,c.id) group by c.responsavel
  )
  select p.user_id,p.nome,case when at.visto_em>now()-interval '150 seconds' then at.disponibilidade else 'offline' end,
    coalesce(c.abertas,0),coalesce(c.pendentes,0),coalesce(c.primeira,0),coalesce(c.proxima,0),coalesce(c.resolucao,0)
  from autorizado cross join profiles p left join atendimento_atendentes at on at.user_id=p.user_id left join carga c on c.responsavel=p.user_id
  left join atendimento_permissoes ap on ap.user_id=p.user_id where p.ativo and p.role in ('admin_central','analista_arini')
    and ap.papel is distinct from 'bloqueado' and (at.visto_em>now()-interval '150 seconds' or c.responsavel is not null)
  order by coalesce(c.abertas,0) desc,p.nome,p.user_id;
$$;
revoke all on function public.fn_atendimento_agentes_ao_vivo(uuid),public.fn_atendimento_no_expediente(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.fn_atendimento_agentes_ao_vivo(uuid),public.fn_atendimento_no_expediente(uuid,timestamptz) to service_role;

create or replace function public.fn_atendimento_evento_regra() returns trigger language plpgsql set search_path=public,pg_temp as $$
declare evento_atual text; cid uuid; eid uuid; contexto jsonb; regra record; acao jsonb; execucao uuid; valor text; situacao text;
  mensagem jsonb:='{}'; horario boolean; anterior text:=coalesce(current_setting('arini.executando_regra',true),'');
begin
  if anterior='sim' or not exists(select from atendimento_regras where ativo) then return new; end if;
  if tg_table_name='atendimento_eventos' then
    if new.acao<>'nota' then return new; end if;
    cid:=new.conversa_id; eid:=new.id; evento_atual:='mensagem_criada';
    mensagem:=jsonb_build_object('mensagem',new.texto,'direcao','saida','interna',true);
  elsif tg_table_name='whatsapp_mensagens' then
    if new.conversa_id is null or new.automacao_saida_id is not null then return new; end if;
    if tg_op='UPDATE' and old.conversa_id is not null then return new; end if;
    cid:=new.conversa_id; eid:=new.id; evento_atual:='mensagem_criada';
    mensagem:=jsonb_build_object('mensagem',new.texto,'direcao',new.direcao,'interna',false);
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
  horario:=fn_atendimento_no_expediente((contexto->>'fila_caixa_id')::uuid,now());
  if horario is not null then contexto:=contexto||jsonb_build_object('horario_comercial',horario); end if;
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
drop trigger if exists atendimento_regra_nota on public.atendimento_eventos;
create trigger atendimento_regra_nota after insert on public.atendimento_eventos for each row
  when (new.acao='nota') execute function public.fn_atendimento_evento_regra();
