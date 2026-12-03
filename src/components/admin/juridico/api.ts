/** Chamada às rotas do Jurídico; devolve a mensagem de erro (ou null quando deu certo). */
export async function chamar(url: string, metodo: "POST" | "PATCH" | "DELETE", corpo?: unknown): Promise<string | null> {
  const r = await fetch(url, {
    method: metodo,
    ...(corpo instanceof FormData ? { body: corpo } : corpo !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {}),
  });
  if (r.ok) return null;
  return (await r.json().catch(() => ({}))).error ?? "Não foi possível salvar.";
}
