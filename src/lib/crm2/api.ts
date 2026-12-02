/**
 * Chamada às rotas do Arini Brasil a partir das telas do CRM versão 2. As
 * regras (quem pode, o que muda, auditoria) ficam nas rotas, as mesmas que a
 * versão 1 usa. Devolve { ok, dados } ou { ok: false, erro } sem lançar.
 */
export async function chamar<T = Record<string, unknown>>(url: string, metodo: "POST" | "PATCH" | "PUT" | "DELETE", corpo?: unknown): Promise<{ ok: true; dados: T } | { ok: false; erro: string }> {
  try {
    const r = await fetch(url, {
      method: metodo,
      headers: corpo instanceof FormData ? undefined : { "Content-Type": "application/json" },
      body: corpo instanceof FormData ? corpo : corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok || j.ok === false && typeof j.error === "string") {
      const e = j.error;
      const msg = typeof e === "string" ? e : e && typeof e === "object" && "mensagem" in e ? String((e as { mensagem: unknown }).mensagem) : typeof j.mensagem === "string" ? j.mensagem : `Não foi possível concluir (erro ${r.status}).`;
      return { ok: false, erro: msg };
    }
    return { ok: true, dados: j as T };
  } catch {
    return { ok: false, erro: "Sem conexão com o servidor. Tente de novo." };
  }
}
