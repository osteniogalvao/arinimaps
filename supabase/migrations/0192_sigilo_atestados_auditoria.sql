-- Decisões anteriores registravam a linha inteira de ponto no histórico.
-- Preserva a trilha de auditoria e restringe as entradas com dados médicos.
drop policy if exists audit_log_atestado_privado on public.audit_log;
create policy audit_log_atestado_privado on public.audit_log
  as restrictive for select
  using (
    not (
      entidade = 'ponto_ajustes'
      and coalesce(dados_antes->>'tipo', '') = 'atestado'
      and dados_antes ?| array['motivo', 'anexo_path', 'anexo_nome']
    )
    or public.fn_tem_setor('diretoria')
  );
