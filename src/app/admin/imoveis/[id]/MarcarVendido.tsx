"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { enviarJson } from "@/lib/api/enviar";
import { CAMPO } from "@/components/ui/Pagina";

/** Tirar o anúncio e marcar como vendido com o valor real (Carlos, 28/11/2026). */
export default function MarcarVendido({ propertyId, valorPedido }: { propertyId: string; valorPedido: number | null }) {
  const router = useRouter();
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje);
  const [comprador, setComprador] = useState("");
  const [observacao, setObservacao] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true); setErro("");
    const r = await enviarJson<{ sem_comissao?: boolean }>(`/api/admin/imoveis/${propertyId}/vendido`, "POST", { valor, data, comprador, observacao });
    setOcupado(false);
    if (!r.ok) { setErro(r.erro.mensagem); return; }
    setOk(r.dados.sem_comissao ? "Vendido. O anúncio saiu do ar e o valor foi guardado. A comissão não foi gerada automaticamente: confira no financeiro." : "Vendido. O anúncio saiu do ar e o valor foi guardado.");
    router.refresh();
  }

  if (ok) return <p role="status" className="text-sm font-semibold text-verde">{ok}</p>;
  if (!aberto) return <button type="button" className="btn-ouro" onClick={() => setAberto(true)}>Marcar como vendido</button>;
  return <form onSubmit={salvar} className="grid gap-3 sm:grid-cols-2">
    <label className="text-sm font-semibold">Valor real da venda (R$) *
      <input required inputMode="decimal" className={CAMPO + " mt-1"} placeholder="Ex.: 230.000" value={valor} onChange={(e) => setValor(e.target.value)} />
      {valorPedido ? <span className="mt-1 block text-xs font-normal text-texto-2">Valor pedido no anúncio: {valorPedido.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span> : null}
    </label>
    <label className="text-sm font-semibold">Data da venda
      <input type="date" max={hoje} className={CAMPO + " mt-1"} value={data} onChange={(e) => setData(e.target.value)} />
    </label>
    <label className="text-sm font-semibold">Comprador (opcional)
      <input maxLength={200} className={CAMPO + " mt-1"} placeholder="Ex.: Construtora X" value={comprador} onChange={(e) => setComprador(e.target.value)} />
    </label>
    <label className="text-sm font-semibold">Observação (opcional)
      <input maxLength={1000} className={CAMPO + " mt-1"} placeholder="Forma de pagamento, permuta..." value={observacao} onChange={(e) => setObservacao(e.target.value)} />
    </label>
    <p className="text-xs text-texto-2 sm:col-span-2">O valor real não aparece no site. Ele fica guardado para a avaliação de preços da região.</p>
    {erro && <p role="alert" className="text-sm text-alerta sm:col-span-2">{erro}</p>}
    <div className="flex gap-3 sm:col-span-2">
      <button type="submit" disabled={ocupado} className="btn-verde">{ocupado ? "Salvando…" : "Confirmar venda"}</button>
      <button type="button" className="btn-contorno" onClick={() => setAberto(false)}>Cancelar</button>
    </div>
  </form>;
}
