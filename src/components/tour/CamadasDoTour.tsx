"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { CAMADAS_OFICIAIS, type CamadaOficialId } from "@/lib/map/camadasOficiais";
import type { CamadasTour } from "@/lib/map/acesso-tour";
import { GerenciadorCamadasOficiais, type EstadoCamada } from "@/components/map/camadasOficiaisMapa";
import { CAMADAS_RELEVO, GerenciadorRelevo, type RelevoId } from "@/components/map/camadasRelevo";
import { LEGENDA_NDVI } from "@/components/map/CenasCopernicus";
import { imagemCdse } from "@/lib/map/historico";
import { CORES_LOCAIS, faixaDeAltitude, rampaLocal } from "./altitudeLocal";
import RelevoNasAreas from "@/components/map/RelevoNasAreas";
import Link from "next/link";
import { Lock } from "lucide-react";

function alternar<T>(atual: Set<T>, id: T) {
  const proximo = new Set(atual);
  if (proximo.has(id)) proximo.delete(id);
  else proximo.add(id);
  return proximo;
}

export default function CamadasDoTour({ mapa, geometria, permitidas, aoGerente, aoRelevo, claro = false }: {
  mapa: MLMap; geometria: GeoJSON.Polygon | GeoJSON.MultiPolygon; permitidas: CamadasTour;
  /** o cartão "Neste ponto" pergunta a este gerente o que as camadas ligadas têm no clique */
  aoGerente?: (g: GerenciadorCamadasOficiais | null) => void;
  /** camadas de relevo ligadas (para a altitude no clique) */
  aoRelevo?: (ativas: ReadonlySet<RelevoId>) => void;
  /** no mapa da consulta (fundo claro), sem o dourado do painel escuro do tour */
  claro?: boolean;
}) {
  const [oficiais, setOficiais] = useState(new Set<CamadaOficialId>());
  const [relevo, setRelevo] = useState(new Set<RelevoId>());
  const [estado, setEstado] = useState<Partial<Record<CamadaOficialId, EstadoCamada>>>({});
  const [avisos, setAvisos] = useState<Partial<Record<RelevoId, string>>>({});
  const [gerenteRelevo, setGerenteRelevo] = useState<GerenciadorRelevo | null>(null);
  const gerente = useRef<GerenciadorCamadasOficiais | null>(null);
  // altitude com a rampa da própria área (áudio do Carlos, 29/11/2026, 12h42)
  const [faixa, setFaixa] = useState<{ min: number; max: number } | null | "lendo">(null);
  // NDVI do Sentinel-2 dentro do tour (mesmo áudio): antes só existia no mapa principal
  const [ndvi, setNdvi] = useState<{ ligado: boolean; data?: string; nuvem?: number; aviso?: string }>({ ligado: false });
  const areas = useMemo<GeoJSON.Polygon[]>(() => geometria.type === "Polygon" ? [geometria]
    : geometria.coordinates.map(coordinates => ({type: "Polygon", coordinates})), [geometria]);
  const aoErro = useCallback((id: RelevoId, aviso: string) => setAvisos(anterior => anterior[id] === aviso ? anterior : { ...anterior, [id]: aviso }), []);
  useEffect(() => {
    const oficiais = new GerenciadorCamadasOficiais(mapa, setEstado, true);
    gerente.current = oficiais;
    aoGerente?.(oficiais);
    return () => { gerente.current = null; aoGerente?.(null); oficiais.destruir(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapa]);
  useEffect(() => { aoRelevo?.(relevo); }, [relevo, aoRelevo]);
  useEffect(() => () => gerenteRelevo?.destruir(), [gerenteRelevo]);
  useEffect(() => {
    gerente.current?.atualizarSelecao(new Set(), areas.map((geometria, i) => ({
      id: String(i), nome: "Área do tour", geometria, camadas: oficiais, car: false, relevo: new Set(),
    })));
  }, [areas, oficiais]);
  const rampa = useMemo(() => faixa && faixa !== "lendo" && Number.isFinite(faixa.min) ? rampaLocal(faixa.min, faixa.max) : undefined, [faixa]);

  // a divisa dourada pintava por cima das cores: fica bem leve com camada ligada
  const algumaLigada = relevo.size > 0 || oficiais.size > 0 || ndvi.ligado;
  useEffect(() => {
    if (!mapa.getLayer("imovel-fill")) return;
    mapa.setPaintProperty("imovel-fill", "fill-opacity", algumaLigada ? 0.04 : 0.22);
  }, [mapa, algumaLigada]);

  useEffect(() => {
    if (!ndvi.ligado) return;
    let cancelado = false;
    const fonte = "tour-ndvi";
    const pts = areas.flatMap((a) => a.coordinates[0]);
    const lngs = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    const folga = 0.01;
    const caixa = [Math.min(...lngs) - folga, Math.min(...lats) - folga, Math.max(...lngs) + folga, Math.max(...lats) + folga];
    const bbox = caixa.map((v) => v.toFixed(4)).join(",");
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const desde = (dias: number) => new Date(Date.now() - dias * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    (async () => {
      type Cena = { data: string; nuvem: number };
      let cenas: Cena[] = [];
      for (const [dias, nuvem] of [[90, 20], [365, 30]] as const) {
        const r = await fetch(`/api/sentinel/cenas?bbox=${bbox}&de=${desde(dias)}&ate=${hoje}&nuvem=${nuvem}`).catch(() => null);
        const j = await r?.json().catch(() => null) as { cenas?: Cena[]; processamento?: boolean; error?: string } | null;
        if (cancelado) return;
        if (!r?.ok) { setNdvi({ ligado: true, aviso: j?.error ?? "O NDVI não respondeu agora." }); return; }
        if (j?.processamento === false) { setNdvi({ ligado: true, aviso: "O NDVI depende da conta da Arini no Copernicus, que ainda não foi configurada." }); return; }
        cenas = j?.cenas ?? [];
        if (cenas.length) break;
      }
      if (!cenas.length) { setNdvi({ ligado: true, aviso: "Sem passagem do satélite com pouca nuvem nesta área no último ano." }); return; }
      // a passagem mais recente com pouca nuvem
      const cena = [...cenas].sort((a, b) => b.data.localeCompare(a.data))[0];
      const img = imagemCdse(cena.data, "ndvi");
      if (mapa.getLayer(fonte)) mapa.removeLayer(fonte);
      if (mapa.getSource(fonte)) mapa.removeSource(fonte);
      mapa.addSource(fonte, { ...img.fonte, bounds: caixa as [number, number, number, number] } as never);
      mapa.addLayer({ id: fonte, type: "raster", source: fonte, paint: { "raster-opacity": 0.85, "raster-fade-duration": 0 } },
        mapa.getLayer("imovel-linha") ? "imovel-linha" : undefined);
      setNdvi({ ligado: true, data: cena.data, nuvem: cena.nuvem });
    })();
    return () => {
      cancelado = true;
      if (mapa.style && mapa.getLayer(fonte)) mapa.removeLayer(fonte);
      if (mapa.style && mapa.getSource(fonte)) mapa.removeSource(fonte);
    };
  }, [mapa, ndvi.ligado, areas]);

  const bloqueadas = [
    ...CAMADAS_RELEVO.filter(c => !permitidas.relevo.includes(c.id)).map(c => c.nome),
    ...CAMADAS_OFICIAIS.filter(c => !permitidas.oficiais.includes(c.id)).map(c => c.nome),
  ];
  return <>
    <details className="mt-3 text-sm" open>
      <summary className={"cursor-pointer font-semibold " + (claro ? "text-verde" : "text-[#FFE299]")}>Camadas nesta área</summary>
      <div className={"mt-2 space-y-1 overflow-auto " + (claro ? "grid gap-x-4 sm:grid-cols-2" : "max-h-[30vh]")}>
        {CAMADAS_RELEVO.filter(c => permitidas.relevo.includes(c.id)).map(c =>
          <label key={c.id} className="block"><input type="checkbox" checked={relevo.has(c.id)} onChange={() => {
            if (!gerenteRelevo) setGerenteRelevo(new GerenciadorRelevo(mapa, () => {}, "escuro"));
            setAvisos(v => ({...v, [c.id]: ""})); setRelevo(v => alternar(v, c.id));
            if (c.id === "altitude" && faixa === null) {
              setFaixa("lendo");
              void faixaDeAltitude(areas).then((f) => setFaixa(f ?? { min: NaN, max: NaN }));
            }
          }} /> {c.nome}{relevo.has(c.id) && avisos[c.id] && <small className="block">{avisos[c.id]}</small>}
          {c.id === "altitude" && relevo.has("altitude") && (faixa === "lendo" ? <small className="block">Lendo a altitude da área…</small>
            : faixa && Number.isFinite(faixa.min) && <span className="mt-1 block">
              <span className="block h-2 rounded" style={{ background: `linear-gradient(to right, ${CORES_LOCAIS.join(",")})` }} />
              <small className="flex justify-between tabular-nums"><span>{Math.round(faixa.min)} m</span><span>{Math.round(faixa.max)} m</span></small>
            </span>)}
          </label>)}
        <label className="block"><input type="checkbox" checked={ndvi.ligado} onChange={() => setNdvi(v => ({ ligado: !v.ligado }))} /> Vegetação (NDVI)
          {ndvi.ligado && (ndvi.aviso ? <small className="block">{ndvi.aviso}</small>
            : !ndvi.data ? <small className="block">Buscando a passagem do satélite…</small>
            : <span className="mt-1 block">
              <small className="block">Sentinel-2 de {ndvi.data.split("-").reverse().join("/")} · {Math.round(ndvi.nuvem ?? 0)}% de nuvem</small>
              <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5">{LEGENDA_NDVI.map((l) => <small key={l.nome} className="inline-flex items-center gap-1">
                <span className="inline-block size-2.5 rounded-sm" style={{ background: l.cor }} />{l.nome}</small>)}</span>
            </span>)}
        </label>
        {CAMADAS_OFICIAIS.filter(c => permitidas.oficiais.includes(c.id)).map(c =>
          <label key={c.id} className="block"><input type="checkbox" checked={oficiais.has(c.id)} onChange={() => setOficiais(v => alternar(v, c.id))} /> {c.nome}
            {oficiais.has(c.id) && <small aria-live="polite" className="block">{estado[c.id]?.carregando ? "Carregando…" : estado[c.id]?.aviso || (estado[c.id] ? estado[c.id]?.total === 1 ? "1 feição na área" : estado[c.id]?.total + " feições na área" : "")}</small>}
          </label>)}
        {/* áudio do Carlos (17/11, 22h14): o que o plano não inclui fica à vista, bloqueado, com o caminho para aumentar o plano */}
        {bloqueadas.map(nome => <span key={nome} className="flex items-center gap-1.5 opacity-60" title="Não incluída no seu plano">
          <Lock className="size-3.5 shrink-0" /> {nome}
        </span>)}
      </div>
      {bloqueadas.length > 0 && <p className="mt-2 text-xs opacity-80">
        {bloqueadas.length === 1 ? "1 camada bloqueada" : `${bloqueadas.length} camadas bloqueadas`} no seu plano. <Link href="/planos" className="font-semibold underline">Aumentar o plano</Link>
      </p>}
    </details>
    {gerenteRelevo && [...relevo].map(id => <RelevoNasAreas key={id === "altitude" ? id + (rampa ? ":" + rampa[0][0] : "") : id} mapa={mapa} gerente={gerenteRelevo} id={id} areas={areas} aoErro={aoErro} rampa={id === "altitude" ? rampa : undefined} />)}
  </>;
}
