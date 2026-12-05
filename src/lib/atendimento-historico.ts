type Registro = { id: string; created_at: string };

export function compararRegistros(a: Registro, b: Registro) {
  const diferenca = Date.parse(a.created_at) - Date.parse(b.created_at);
  if (diferenca) return diferenca;
  // PostgreSQL mantém microssegundos, enquanto Date só conserva milissegundos.
  const fracao = (data: string) => (data.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0");
  return fracao(a.created_at).localeCompare(fracao(b.created_at)) || a.id.localeCompare(b.id);
}

/** Os dados mais recentes substituem o mesmo UUID que já está na tela. */
export function unirMensagens<T extends Registro>(anteriores: T[], recentes: T[]): T[] {
  const porId = new Map(anteriores.map((m) => [m.id, m]));
  for (const m of recentes) porId.set(m.id, m);
  return [...porId.values()].sort(compararRegistros);
}
