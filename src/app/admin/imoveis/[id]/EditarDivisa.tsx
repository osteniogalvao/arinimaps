"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { enviarJson } from "@/lib/api/enviar";
import { CAMPO } from "@/components/ui/Pagina";
import type { GeometriaEscolhida } from "@/components/map/DesenhoMapa";

const DesenhoMapa = dynamic(() => import("@/components/map/DesenhoMapa"), { ssr: false });

const NOME_FONTE: Record<string, string> = {
  desenho: "desenho", ponto: "ponto", car: "área do CAR", lote: "lote da planta", kml: "arquivo KML", kmz: "arquivo KMZ",
};

/**
 * Trocar a divisa ou a localização do imóvel em qualquer fase, inclusive
 * publicado (áudio do Carlos, 03/12/2026 08h12). Selecionar a área do CAR ou
 * o lote da planta no mapa, desenhar o perímetro, marcar outro ponto ou subir
 * KML/KMZ. Salvar troca a divisa na hora; a anterior fica no histórico.
 */
export default function EditarDivisa({ propertyId, atual, ehPonto }: {
  propertyId: string; atual: GeoJSON.Geometry | null; ehPonto: boolean;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(ehPonto);
  const [inicial, setInicial] = useState<GeometriaEscolhida | null>(
    atual ? { geometry: atual, fonte: atual.type === "Point" ? "ponto" : "desenho" } : null);
  const [escolha, setEscolha] = useState<GeometriaEscolhida | null>(null);
  const [ref, setRef] = useState<{ car?: string; lote?: string }>({});
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");

  function selecionar(s: { tipo: "car"; cod: string } | { tipo: "lote"; id: string }) {
    setErro("");
    const url = s.tipo === "car" ? `/api/geo/car/${encodeURIComponent(s.cod)}` : `/api/geo/lotes/${encodeURIComponent(s.id)}?para=anunciar`;
    fetch(url).then((r) => (r.ok ? r.json() : null)).then((f) => {
      if (!f?.geometry) { setErro("Não consegui trazer essa divisa. Use “Redesenhar” e clique nos cantos da área."); return; }
      const g: GeometriaEscolhida = { geometry: f.geometry, fonte: s.tipo };
      setRef(s.tipo === "car" ? { car: s.cod } : { lote: s.id });
      setInicial(g); setEscolha(g);
    }).catch(() => setErro("Sem conexão."));
  }

  async function salvar() {
    if (!escolha) return;
    setOcupado(true); setErro("");
    const r = await enviarJson(`/api/admin/imoveis/${propertyId}/divisa`, "POST", {
      geometry: escolha.geometry, fonte: escolha.fonte,
      car_codigo: escolha.fonte === "car" ? ref.car : undefined,
      lote_id: escolha.fonte === "lote" ? ref.lote : undefined,
      motivo: motivo.trim() || undefined,
    });
    setOcupado(false);
    if (!r.ok) { setErro(r.erro.mensagem); return; }
    const area = (r.dados as { area_m2?: number | null }).area_m2;
    setOk(`Divisa salva (${NOME_FONTE[escolha.fonte] ?? escolha.fonte}${area ? `, ${Math.round(area).toLocaleString("pt-BR")} m²` : ""}). Já vale no mapa do site.`);
    setEscolha(null); setAberto(false);
    router.refresh();
  }

  if (!aberto) {
    return <div className="space-y-2 text-sm">
      {ok && <p role="status" className="font-semibold text-verde">{ok}</p>}
      <button type="button" className="btn-contorno" onClick={() => { setOk(""); setAberto(true); }}>Trocar divisa ou localização</button>
    </div>;
  }

  return <div className="space-y-3 text-sm">
    <p className="text-texto-2">
      Clique na área do CAR ou no lote tracejado para usar a divisa oficial, ou use “Redesenhar” e clique nos cantos do terreno
      (duplo clique fecha). Também dá para marcar outro ponto ou subir KML/KMZ.
    </p>
    <DesenhoMapa onChange={setEscolha} inicial={inicial} onSelecionar={selecionar} />
    {escolha && (
      <div className="flex flex-wrap items-end gap-3">
        <label className="font-semibold">Motivo (opcional)
          <input className={CAMPO + " mt-1 w-72"} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ex.: perímetro conferido com a matrícula" />
        </label>
        <button type="button" className="btn-verde" disabled={ocupado} onClick={salvar}>
          {ocupado ? "Salvando…" : `Salvar ${NOME_FONTE[escolha.fonte] ?? "divisa"}`}
        </button>
      </div>
    )}
    {escolha?.fonte === "ponto" && <p className="text-alerta">Ponto mostra só a localização no mapa. Para aparecer o perímetro, selecione o CAR/lote ou desenhe a área.</p>}
    <button type="button" className="text-texto-2 underline" onClick={() => { setAberto(false); setEscolha(null); }}>Cancelar</button>
    {erro && <p role="alert" className="text-alerta">{erro}</p>}
  </div>;
}
