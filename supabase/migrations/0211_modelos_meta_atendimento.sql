-- Catálogo obtido da Cloud API e reserva de um envio por solicitação.
create table public.atendimento_catalogo_meta (
  conta text primary key, modelos jsonb not null check(jsonb_typeof(modelos)='array'),
  sincronizado_em timestamptz not null default now()
);
create table public.atendimento_envios_modelo (
  id uuid primary key, conversa_id uuid not null references public.atendimento_conversas(id),
  autor uuid not null references public.profiles(user_id), assinatura text not null,
  modelo text not null, texto text not null, criado_em timestamptz not null default now(),
  situacao text not null default 'reservado' check(situacao in ('reservado','recusado','incerto','confirmado')),
  wa_id text unique
);
alter table public.atendimento_catalogo_meta enable row level security;
alter table public.atendimento_envios_modelo enable row level security;
revoke all on public.atendimento_catalogo_meta,public.atendimento_envios_modelo from public,anon,authenticated;
grant select,insert,update on public.atendimento_catalogo_meta,public.atendimento_envios_modelo to service_role;

create function public.fn_atendimento_confirmar_modelo(p_pedido uuid,p_wa_id text) returns void
language plpgsql set search_path = '' as $$
declare e public.atendimento_envios_modelo%rowtype; c public.atendimento_conversas%rowtype; agora timestamptz:=now();
begin
  if nullif(trim(p_wa_id),'') is null then raise exception 'Falta a confirmação do WhatsApp.'; end if;
  select * into strict e from public.atendimento_envios_modelo where id=p_pedido for update;
  if e.situacao='confirmado' and e.wa_id=p_wa_id then return; end if;
  if e.situacao not in ('reservado','incerto') then raise exception 'Envio já encerrado.'; end if;
  select * into strict c from public.atendimento_conversas where id=e.conversa_id for update;
  insert into public.whatsapp_mensagens(id,wa_id,telefone,direcao,canal,tipo,texto,conversa_id,opportunity_id,enviado_por,status,created_at)
  values(e.id,p_wa_id,c.telefone,'saida','whatsapp','template',e.texto,c.id,c.opportunity_id,e.autor,'sent',agora);
  update public.atendimento_conversas set ultima_mensagem_em=agora,ultima_saida_em=agora,ultimo_texto=left(e.texto,300),nao_lidas=0,
    responsavel=coalesce(responsavel,e.autor),status=case when status='resolvida' then 'aberta' else status end,
    resolvida_em=case when status='resolvida' then null else resolvida_em end where id=c.id;
  if c.responsavel is null then
    insert into public.atendimento_eventos(conversa_id,acao,autor,para_user,de_setor,para_setor,texto)
    values(c.id,'assumir',e.autor,e.autor,c.setor,c.setor,'Assumiu ao responder com modelo do WhatsApp.');
  end if;
  if c.opportunity_id is not null then
    insert into public.opportunity_events(opportunity_id,tipo,descricao,autor) values(c.opportunity_id,'contato','Modelo do WhatsApp enviado: '||e.modelo,e.autor);
  end if;
  insert into public.audit_log(user_id,acao,entidade,entidade_id,dados_depois) values(e.autor,'atendimento_modelo_confirmado','atendimento_conversas',c.id,jsonb_build_object('pedido',e.id));
  update public.atendimento_envios_modelo set situacao='confirmado',wa_id=p_wa_id where id=e.id;
end $$;
revoke all on function public.fn_atendimento_confirmar_modelo(uuid,text) from public,anon,authenticated;
grant execute on function public.fn_atendimento_confirmar_modelo(uuid,text) to service_role;

create function public.fn_atendimento_salvar_catalogo_meta(p_conta text,p_modelos jsonb,p_inicio timestamptz) returns void
language sql set search_path = '' as $$
  insert into public.atendimento_catalogo_meta(conta,modelos,sincronizado_em) values(p_conta,p_modelos,p_inicio)
  on conflict(conta) do update set modelos=excluded.modelos,sincronizado_em=excluded.sincronizado_em
  where atendimento_catalogo_meta.sincronizado_em<=excluded.sincronizado_em
$$;
revoke all on function public.fn_atendimento_salvar_catalogo_meta(text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.fn_atendimento_salvar_catalogo_meta(text,jsonb,timestamptz) to service_role;
