create table if not exists public.atendimento_linhas_whatsapp (
 id uuid primary key default gen_random_uuid(), nome text not null check(length(trim(nome)) between 1 and 120),
 provedor text not null check(provedor in('evolution','cloud_api','cloud_api_coexistence')),
 identificador text not null check(length(identificador) between 1 and 100),
 caixa_id uuid not null references public.atendimento_filas(id),
 setor text not null check(setor<>'diretoria' and setor=any(public.setores_da_matriz())),
 ativa boolean not null default false
);
create unique index if not exists atendimento_linha_whatsapp_identificador on public.atendimento_linhas_whatsapp
 ((case when provedor='evolution' then 'evolution' else 'cloud' end),identificador);
create table if not exists public.atendimento_referencias_whatsapp (
 mensagem_id uuid primary key references public.whatsapp_mensagens(id) on delete cascade,
 linha_id uuid not null references public.atendimento_linhas_whatsapp(id), evento text not null,
 midia_id text, mime text, nome text
);
alter table public.atendimento_linhas_whatsapp enable row level security;
alter table public.atendimento_referencias_whatsapp enable row level security;
revoke all on public.atendimento_linhas_whatsapp,public.atendimento_referencias_whatsapp from public,anon,authenticated;
grant select,insert,update on public.atendimento_linhas_whatsapp,public.atendimento_referencias_whatsapp to service_role;

create or replace function public.fn_entrada_linha_whatsapp(p_linha uuid,p_numero text,p_evento text,p_tipo text,p_texto text,p_nome text,
  p_instante timestamptz,p_midia text default null,p_mime text default null,p_arquivo text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.atendimento_linhas_whatsapp%rowtype; telefone_linha text; chave text; msg uuid; conversa uuid; agora timestamptz:=now();
begin
 select linhas.* into l from public.atendimento_linhas_whatsapp linhas join public.atendimento_filas f on f.id=linhas.caixa_id
   where linhas.id=p_linha and linhas.ativa and f.tipo='caixa' and f.ativo for share of linhas,f;
 if not found then raise exception using errcode='42501',message='Linha inativa.'; end if;
 if p_numero is null or p_numero !~ '^[1-9][0-9]{7,14}$' or nullif(trim(p_evento),'') is null or length(p_evento)>512 or p_tipo is null
    or p_tipo not in ('text','image','audio','document','video','sticker','location') or octet_length(coalesce(p_texto,''))>262144 then
   raise exception using errcode='22023',message='Mensagem inválida.'; end if;
 telefone_linha:='wa:'||l.id::text||':'||p_numero;
 chave:='waL:'||l.id::text||':'||encode(sha256(convert_to(p_evento,'UTF8')),'hex');
 if exists(select from public.atendimento_bloqueados where telefone=telefone_linha) then return jsonb_build_object('bloqueado',true); end if;
 insert into public.whatsapp_mensagens(wa_id,telefone,direcao,tipo,texto,canal,recebida_em)
   values(chave,telefone_linha,'entrada',p_tipo,p_texto,'whatsapp',coalesce(p_instante,agora)) on conflict(wa_id) do nothing returning id into msg;
 if msg is null then
   select id,conversa_id into msg,conversa from public.whatsapp_mensagens where wa_id=chave and telefone=telefone_linha and direcao='entrada'
     and tipo=p_tipo and texto is not distinct from p_texto;
   if msg is null then raise exception using errcode='22023',message='Identificador já utilizado.'; end if;
   return jsonb_build_object('duplicate',true,'conversation_id',conversa,'mensagem_id',msg);
 end if;
 insert into public.atendimento_conversas as c(telefone,canal,nome,setor,fila_caixa_id,status,nao_lidas,ultima_entrada_em,ultima_mensagem_em,ultimo_texto)
   values(telefone_linha,'whatsapp',coalesce(nullif(left(p_nome,120),''),p_numero),l.setor,l.caixa_id,'aberta',1,agora,agora,left(p_texto,300))
   on conflict(telefone) do update set status='aberta',resolvida_em=null,nao_lidas=c.nao_lidas+1,
   ultima_entrada_em=agora,ultima_mensagem_em=agora,ultimo_texto=left(p_texto,300) returning id into conversa;
 insert into public.atendimento_referencias_whatsapp(mensagem_id,linha_id,evento,midia_id,mime,nome)
   values(msg,l.id,p_evento,p_midia,left(p_mime,160),left(p_arquivo,200));
 update public.whatsapp_mensagens set conversa_id=conversa where id=msg;
 return jsonb_build_object('duplicate',false,'conversation_id',conversa,'mensagem_id',msg);
end $$;
revoke all on function public.fn_entrada_linha_whatsapp(uuid,text,text,text,text,text,timestamptz,text,text,text) from public,anon,authenticated;
grant execute on function public.fn_entrada_linha_whatsapp(uuid,text,text,text,text,text,timestamptz,text,text,text) to service_role;
