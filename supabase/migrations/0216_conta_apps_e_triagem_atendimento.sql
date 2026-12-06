-- Valores de operação conferidos na conta de origem. Não há apps a importar.
alter table public.atendimento_menu
 add column idioma_conta text not null default 'pt-BR' check (idioma_conta in ('pt-BR','en','es')),
 add column fuso_conta text not null default 'America/Sao_Paulo' check (fuso_conta in
  ('America/Sao_Paulo','America/Manaus','America/Cuiaba','America/Belem','America/Fortaleza','America/Rio_Branco')),
 add column recepcao_ve_atribuidas boolean not null default false;
update public.atendimento_menu set recepcao_ve_atribuidas=true where id=1;

create table public.atendimento_apps_painel(
 id uuid primary key default gen_random_uuid(),
 nome text not null check(length(trim(nome)) between 1 and 100),
 origem text not null check(length(origem)<=255),
 endereco text not null check(length(endereco)<=1000),
 ativo boolean not null default false,
 unique(origem,endereco)
);
alter table public.atendimento_apps_painel enable row level security;
revoke all on table public.atendimento_apps_painel from public,anon,authenticated;
grant select,insert,update,delete on table public.atendimento_apps_painel to service_role;

create or replace function public.fn_atendimento_recebe_aviso(p_pessoa uuid,p_conversa uuid)
returns boolean language sql stable set search_path=public,pg_temp as $$
 select exists(select from profiles p cross join atendimento_conversas c
   left join atendimento_permissoes perm on perm.user_id=p_pessoa
   where p.user_id=p_pessoa and p.ativo and c.id=p_conversa and p.role in ('analista_arini','admin_central')
     and (p.role='admin_central' or 'diretoria'=any(p.setores) or (perm.papel is distinct from 'bloqueado' and (
       perm.papel='administrador' or c.responsavel=p_pessoa
       or (p.atendimento_recepcao and (
         coalesce((select recepcao_ve_atribuidas from atendimento_menu where id=1),false)
         or (c.responsavel is null and c.setor is null and c.fila_equipe_id is null)))
       or exists(select from atendimento_filas_membros m where m.user_id=p_pessoa and m.fila_id=coalesce(c.fila_equipe_id,c.fila_caixa_id))
       or (c.fila_equipe_id is null and c.setor=any(p.setores))))))
$$;
revoke all on function public.fn_atendimento_recebe_aviso(uuid,uuid) from public,anon,authenticated;
grant execute on function public.fn_atendimento_recebe_aviso(uuid,uuid) to service_role;

-- O restante da função vigente, inclusive trilha e bloqueio por conversa, é preservado.
do $mig$
declare
 anterior text := replace(pg_get_functiondef('public.fn_atendimento_abrir_crm(uuid,uuid,uuid,text)'::regprocedure),chr(13),'');
 regra text := $ant$if not (v_diretoria or coalesce(a.atendimento_recepcao,false)
    or coalesce(c.responsavel=p_autor,false) or coalesce(c.setor=any(coalesce(a.setores,'{}')),false)) then$ant$;
begin
 regra := replace(regra,chr(13),'');
 if position(regra in anterior)=0 then raise exception 'Conferir versão da autorização de abrir CRM'; end if;
 execute replace(anterior,regra,'if not public.fn_atendimento_recebe_aviso(p_autor,p_conversa) then');
end $mig$;

-- Avisos já emitidos deixam de exibir o conteúdo se a conversa sair do escopo do destinatário.
create view public.atendimento_notificacoes_visiveis with(security_invoker=true) as
 select n.* from public.notificacoes n where case
   when n.link ~* '^/admin/atendimento[?]conversa=[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     then public.fn_atendimento_recebe_aviso(n.user_id,split_part(n.link,'=',2)::uuid)
   else true end;
revoke all on public.atendimento_notificacoes_visiveis from public,anon,authenticated;
grant select on public.atendimento_notificacoes_visiveis to service_role;
