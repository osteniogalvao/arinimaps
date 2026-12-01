"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MLMap, Marker } from "maplibre-gl";
import { carregarMaplibre } from "@/lib/map/maplibre";
import { estiloSatelite } from "@/lib/map/ortofotos";
import { CAMPO } from "@/components/ui/Pagina";
import { MapPin, X } from "lucide-react";

type Ponto = [number, number];

/**
 * Localizador da planta (áudio do Carlos, 30/11/2026): "como o geo não está
 * encontrando, eu navego no mapa, vou onde fica aquela cartografia e marco o
 * ponto; quando publico, ela vai direto naquele ponto".
 *
 * O mapa abre no município escolhido (contorno do IBGE) e um clique marca o
 * ponto. Também aceita colar "-19,70, -50,69" ou "-19.70 -50.69" (lat, lng).
 */
export default function MarcarPontoPlanta({ codigoIbge, ponto, aoMudar }: {
  codigoIbge?: string | null;
  ponto: Ponto | null;
  aoMudar: (p: Ponto | null) => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const mapa = useRef<MLMap | null>(null);
  const pino = useRef<Marker | null>(null);
  const lib = useRef<Awaited<ReturnType<typeof carregarMaplibre>> | null>(null);
  const aoMudarRef = useRef(aoMudar);
  useEffect(() => { aoMudarRef.current = aoMudar; }, [aoMudar]);
  const [colado, setColado] = useState("");
  const [erroColado, setErroColado] = useState(false);

  useEffect(() => {
    if (!caixa.current || mapa.current) return;
    let vivo = true;
    (async () => {
      const ml = await carregarMaplibre();
      if (!vivo || !caixa.current) return;
      lib.current = ml;
      const m = new ml.Map({
        container: caixa.current, style: estiloSatelite(),
        center: [-50.2, -19.73], zoom: 9, attributionControl: { compact: true },
      });
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.getCanvas().style.cursor = "crosshair";
      m.on("click", (e) => aoMudarRef.current([Math.round(e.lngLat.lng * 1e6) / 1e6, Math.round(e.lngLat.lat * 1e6) / 1e6]));
      mapa.current = m;
    })();
    return () => { vivo = false; mapa.current?.remove(); mapa.current = null; pino.current = null; };
  }, []);

  // enquadra o município escolhido e desenha o contorno dele
  useEffect(() => {
    if (!codigoIbge || !/^\d{7}$/.test(codigoIbge)) return;
    let vivo = true;
    fetch(`/api/geo/municipio-busca?cod=${codigoIbge}&malha=1`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { bbox?: [number, number, number, number]; geometria?: GeoJSON.Geometry } | null) => {
        const m = mapa.current;
        if (!vivo || !m || !d?.bbox) return;
        const aplicar = () => {
          if (d.geometria) {
            const dados = { type: "Feature" as const, geometry: d.geometria, properties: {} };
            const fonte = m.getSource("municipio") as { setData?: (x: unknown) => void } | undefined;
            if (fonte?.setData) fonte.setData(dados);
            else {
              m.addSource("municipio", { type: "geojson", data: dados });
              m.addLayer({ id: "municipio-linha", type: "line", source: "municipio",
                paint: { "line-color": "#FFD400", "line-width": 2, "line-dasharray": [2, 1.5] } });
            }
          }
          if (!ponto) m.fitBounds([[d.bbox![0], d.bbox![1]], [d.bbox![2], d.bbox![3]]], { padding: 20, duration: 0 });
        };
        if (m.isStyleLoaded()) aplicar(); else m.once("load", aplicar);
      })
      .catch(() => {});
    return () => { vivo = false; };
    // o ponto não reenquadra: só a troca de município
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codigoIbge]);

  // pino no ponto marcado
  useEffect(() => {
    const m = mapa.current, ml = lib.current;
    if (!ponto) { pino.current?.remove(); pino.current = null; return; }
    if (!m || !ml) return;
    if (!pino.current) pino.current = new ml.Marker({ color: "#D9BD6F" }).setLngLat(ponto).addTo(m);
    else pino.current.setLngLat(ponto);
  }, [ponto]);

  function usarColado() {
    const n = colado.match(/-?\d+(?:[.,]\d+)?/g)?.map((x) => Number(x.replace(",", ".")));
    // "lat, lng" como o Google Maps copia; se vier invertido, a longitude é a que passa de 34
    if (!n || n.length !== 2) { setErroColado(true); return; }
    const [a, b] = n;
    const [lat, lng] = Math.abs(a) > 34 ? [b, a] : [a, b];
    if (!(lng > -75 && lng < -33 && lat > -34 && lat < 6)) { setErroColado(true); return; }
    setErroColado(false);
    aoMudar([lng, lat]);
    mapa.current?.jumpTo({ center: [lng, lat], zoom: 15 });
  }

  return (
    <div className="space-y-2">
      <div ref={caixa} className="h-72 w-full overflow-hidden rounded-xl border border-linha" />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {ponto ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-verde bg-verde/12 px-3 py-1 font-semibold text-texto">
            <MapPin className="size-3.5" /> {ponto[1].toFixed(5)}, {ponto[0].toFixed(5)}
            <button type="button" onClick={() => aoMudar(null)} aria-label="Tirar o ponto" className="ml-1 text-texto-2 hover:text-texto">
              <X className="size-3.5" />
            </button>
          </span>
        ) : (
          <span className="text-texto-2">Navegue até onde fica a planta e clique no mapa.</span>
        )}
        <span className="ml-auto flex min-w-[240px] flex-1 gap-2 sm:flex-none">
          <input className={`${CAMPO} !mt-0 py-1.5 text-sm`} placeholder="ou cole: -19.705, -50.690"
            value={colado} onChange={(e) => { setColado(e.target.value); setErroColado(false); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); usarColado(); } }} />
          <button type="button" className="btn-contorno px-3 py-1.5 text-sm" onClick={usarColado}>Ir</button>
        </span>
      </div>
      {erroColado && <p className="text-xs text-alerta">Não entendi as coordenadas. Use latitude e longitude, ex.: -19.705, -50.690.</p>}
    </div>
  );
}
