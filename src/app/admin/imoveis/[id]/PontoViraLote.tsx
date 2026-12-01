"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { enviarJson } from "@/lib/api/enviar";
import { CAMPO } from "@/components/ui/Pagina";

type Lote = { id: string; quadra: string | null; numero: string | null; area_m2: number; anuncio: string | null; distancia_m?: number };

const nomeLote = (l: Lote) => `Lote ${l.numero ?? "sem número"} · quadra ${l.quadra ?? "sem número"} · ${Number(l.area_m2).toLocaleString("pt-BR")} m²`;
const mesmoNumero = (a: string | null, b: string | null) => !!a && !!b && /^\d+$/.test(a) && Number(a) === Number(b);

/**
 * Anúncio urbano salvo como ponto: a equipe troca o ponto pelo lote inteiro
 * (áudio do Carlos, 28/11/2026 09h17). Mostra o lote sob o ponto e deixa
 * procurar pela quadra e número, porque o ponto pode ter sido marcado no lote vizinho.
 */
export default function PontoViraLote({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const [carregando, setCarregando] = useState(true);
  const [sob, setSob] = useState<Lote | null>(null);
  const [noTitulo, setNoTitulo] = useState<string | null>(null);
  const [quadra, setQuadra] = useState("");
  const [numero, setNumero] = useState("");
  const [achados, setAchados] = useState<Lote[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");

  useEffect(() => {
    let vivo = true;
    fetch(`/api/admin/imoveis/${propertyId}/lote`).then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (!vivo) return;
      if (!r.ok) setErro(d.error ?? "Não foi possível ler o lote sob o ponto.");
      else { setSob(d.sob_ponto ?? null); setNoTitulo(d.numero_no_titulo ?? null); if (d.numero_no_titulo) setNumero(d.numero_no_titulo); }
      setCarregando(false);
    }).catch(() => { if (vivo) { setErro("Sem conexão."); setCarregando(false); } });
    return () => { vivo = false; };
  }, [propertyId]);

  async function procurar(e: React.FormEvent) {
    e.preventDefault();
    setErro(""); setAchados(null);
    const r = await fetch(`/api/admin/imoveis/${propertyId}/lote?${new URLSearchParams({ quadra, numero })}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(d.error ?? "Não foi possível procurar."); return; }
    setAchados(d.lotes ?? []);
  }

  async function usar(l: Lote) {
    setOcupado(true); setErro("");
    const r = await enviarJson(`/api/admin/imoveis/${propertyId}/lote`, "POST", { lote_id: l.id });
    setOcupado(false);
    if (!r.ok) { setErro(r.erro.mensagem); return; }
    setOk(`Pronto: o anúncio agora mostra o ${nomeLote(l).toLowerCase()} inteiro no mapa.`);
    router.refresh();
  }

  if (ok) return <p role="status" className="text-sm font-semibold text-verde">{ok}</p>;
  if (carregando) return <p className="text-sm text-texto-2">Procurando o lote sob o ponto…</p>;

  const botao = (l: Lote) => (
    <button type="button" className="btn-verde" disabled={ocupado || !!(l.anuncio)} onClick={() => usar(l)}>
      {ocupado ? "Salvando…" : l.anuncio ? `Já é do anúncio ${l.anuncio}` : "Usar este lote"}
    </button>
  );

  return <div className="space-y-4 text-sm">
    {sob ? (
      <div className="flex flex-wrap items-center gap-3">
        <span>O ponto cai no <strong>{nomeLote(sob)}</strong>.</span>
        {botao(sob)}
      </div>
    ) : <p>O ponto não cai em nenhum lote da planta. Procure o lote pela quadra e pelo número.</p>}
    {sob && noTitulo && !mesmoNumero(sob.numero, noTitulo) && (
      <p role="alert" className="rounded-xl border border-alerta/40 bg-alerta/10 px-4 py-3 text-alerta">
        O título fala em lote {noTitulo}, mas o ponto foi marcado no lote {sob.numero ?? "sem número"}. Confira e, se for o caso, procure o lote certo abaixo.
      </p>
    )}
    <form onSubmit={procurar} className="flex flex-wrap items-end gap-3">
      <label className="font-semibold">Quadra
        <input className={CAMPO + " mt-1 w-28"} maxLength={20} value={quadra} onChange={(e) => setQuadra(e.target.value)} placeholder="Ex.: 13" />
      </label>
      <label className="font-semibold">Lote *
        <input required className={CAMPO + " mt-1 w-28"} maxLength={20} value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Ex.: 18" />
      </label>
      <button type="submit" className="btn-contorno">Procurar lote</button>
    </form>
    {achados && (achados.length ? (
      <ul className="space-y-2">
        {achados.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-3">
            <span>{nomeLote(l)}{l.distancia_m != null ? ` · a ${l.distancia_m.toLocaleString("pt-BR")} m do ponto` : ""}</span>
            {botao(l)}
          </li>
        ))}
      </ul>
    ) : <p className="text-texto-2">Nenhum lote com esse número perto do ponto. Confira a quadra ou rode “Ler quadra, lote e área do DXF” na planta.</p>)}
    {erro && <p role="alert" className="text-alerta">{erro}</p>}
  </div>;
}
