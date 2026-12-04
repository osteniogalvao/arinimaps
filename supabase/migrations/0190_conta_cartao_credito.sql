-- 0190: cartão de crédito como conta do caixa (documento do Carlos, 03/12/2026, seção 5:
-- "registrar o saldo de cada conta e dos cartões vinculados").
-- Roda depois da 0157. Idempotente.

alter table public.contas_bancarias drop constraint if exists contas_bancarias_tipo_check;
alter table public.contas_bancarias add constraint contas_bancarias_tipo_check
  check (tipo in ('conta_corrente', 'poupanca', 'caixa', 'investimento', 'gateway', 'cartao'));
