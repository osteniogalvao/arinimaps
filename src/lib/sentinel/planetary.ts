import "server-only";

/**
 * Sentinel-2 L2A pelo Microsoft Planetary Computer (03/12/2026, áudio do
 * Carlos: "o NDVI não está funcionando").
 *
 * É a segunda porta da cena do dia e do NDVI, usada enquanto a conta da Arini
 * no Copernicus Data Space (COPERNICUS_CLIENT_ID/SECRET) não estiver no
 * servidor. As mesmas cenas Sentinel-2 L2A, sem conta e sem chave:
 *   · tiles: mosaico do dia (mosaic/register + mosaic/{id}/tiles), em cor
 *     real (asset "visual") ou NDVI pintado com as mesmas faixas do Copernicus;
 *   · estatística: item/statistics com o histograma nas faixas do NDVI.
 * Nuvem e sombra saem pela classificação da própria cena (SCL 3, 8, 9 e 10),
 * igual ao caminho do Copernicus.
 *
 * Licença: dados Copernicus Sentinel, livres inclusive para uso comercial,
 * com atribuição. Planetary Computer: uso aberto, com limite de pedidos
 * (sem cota mensal). Docs: planetarycomputer.microsoft.com/docs/reference/data
 */

import type { Bbox4, EstatisticaNdvi, TipoImagem } from "./copernicus";

const PC = "https://planetarycomputer.microsoft.com/api";
const UA = "AriniImoveisBrasil/1.0";
const COLECAO = "sentinel-2-l2a";

/** NDVI com nuvem/sombra valendo -2 (fica fora das faixas e vira cinza). */
const EXPR_NDVI = "where((SCL==3)|(SCL==8)|(SCL==9)|(SCL==10),-2,(B08-B04)/(B08+B04))";

/** Faixas: as mesmas de FAIXAS_NDVI em copernicus.ts (água, solo, baixa, moderada, densa). */
const LIMITES = [-1.5, 0, 0.2, 0.4, 0.6, 1.01];
const CORES = ["#3B6E8F", "#B5835A", "#E2C65B", "#8BC34A", "#1E7A3A"];
const rgb = (c: string, a: number) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(a);
const COLORMAP = JSON.stringify([
  [[-3, -1.5], [153, 153, 153, 64]],
  ...CORES.map((c, i) => [[LIMITES[i], LIMITES[i + 1]], rgb(c, 255)]),
]);

async function pc(caminho: string, init?: RequestInit) {
  const r = await fetch(`${PC}${caminho}`, {
    ...init,
    headers: { "User-Agent": UA, ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    signal: AbortSignal.timeout(45_000),
  });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    throw new Error(`Planetary Computer respondeu ${r.status}${t ? `: ${t.slice(0, 160)}` : ""}`);
  }
  return r;
}

// mosaico de um dia: registrado uma vez e guardado (o id não muda para a mesma busca)
const mosaicos = new Map<string, Promise<string>>();

function mosaicoDoDia(data: string): Promise<string> {
  let p = mosaicos.get(data);
  if (!p) {
    p = (async () => {
      const r = await pc("/data/v1/mosaic/register", {
        method: "POST",
        body: JSON.stringify({
          collections: [COLECAO],
          "filter-lang": "cql2-json",
          filter: { op: "and", args: [
            { op: "=", args: [{ property: "collection" }, COLECAO] },
            { op: "anyinteracts", args: [{ property: "datetime" }, { interval: [`${data}T00:00:00Z`, `${data}T23:59:59Z`] }] },
          ] },
          sortby: [{ field: "eo:cloud_cover", direction: "asc" }],
        }),
      });
      const j = await r.json() as { id?: string; searchid?: string };
      const id = j.id ?? j.searchid;
      if (!id) throw new Error("Planetary Computer não devolveu o mosaico do dia");
      return id;
    })();
    p.catch(() => mosaicos.delete(data));
    if (mosaicos.size > 300) mosaicos.delete(mosaicos.keys().next().value!);
    mosaicos.set(data, p);
  }
  return p;
}

/** Um tile {z}/{x}/{y} da passagem do dia, em PNG (256 px). */
export async function tilePlanetary(o: { data: string; tipo: TipoImagem; z: number; x: number; y: number }): Promise<Buffer> {
  const id = await mosaicoDoDia(o.data);
  const q = new URLSearchParams({ collection: COLECAO });
  if (o.tipo === "ndvi") {
    q.set("expression", EXPR_NDVI);
    q.set("asset_as_band", "True");
    q.set("colormap", COLORMAP);
  } else {
    q.set("assets", "visual");
    q.set("asset_bidx", "visual|1,2,3");
    q.set("nodata", "0");
  }
  const r = await pc(`/data/v1/mosaic/${id}/tiles/WebMercatorQuad/${o.z}/${o.x}/${o.y}@1x.png?${q}`);
  // 204 = sem passagem naquele tile no dia
  if (r.status === 204) return Buffer.alloc(0);
  return Buffer.from(await r.arrayBuffer());
}

/** A passagem do dia com menos nuvem sobre o envelope. */
async function itemDoDia(bbox: Bbox4, data: string): Promise<string | null> {
  const r = await pc("/stac/v1/search", {
    method: "POST",
    body: JSON.stringify({
      collections: [COLECAO], bbox, datetime: `${data}T00:00:00Z/${data}T23:59:59Z`,
      sortby: [{ field: "eo:cloud_cover", direction: "asc" }], limit: 5,
    }),
  });
  const j = await r.json() as { features?: { id: string }[] };
  return j.features?.[0]?.id ?? null;
}

/** NDVI de uma área numa passagem: média e % em cada faixa, sem nuvem e sombra. */
export async function ndviPlanetary(bbox: Bbox4, data: string): Promise<EstatisticaNdvi> {
  const item = await itemDoDia(bbox, data);
  if (!item) throw new Error("sem passagem do Sentinel-2 sobre a área nesse dia");
  const q = new URLSearchParams({
    collection: COLECAO, item, expression: EXPR_NDVI, asset_as_band: "True",
    histogram_bins: [-3, ...LIMITES].join(","), max_size: "1024",
  });
  const [x0, y0, x1, y1] = bbox;
  const r = await pc(`/data/v1/item/statistics?${q}`, {
    method: "POST",
    body: JSON.stringify({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] } }),
  });
  const j = await r.json() as { properties?: { statistics?: Record<string, { count: number; sum: number; histogram: [number[], number[]] }> } };
  const s = Object.values(j.properties?.statistics ?? {})[0];
  if (!s?.count) throw new Error("passagem sem pixel na área");
  const contagens = s.histogram[0];
  const nuvem = contagens[0] ?? 0;
  const faixas = contagens.slice(1);
  const validos = faixas.reduce((a, b) => a + b, 0);
  if (!validos) throw new Error("área toda coberta por nuvem nessa passagem");
  // tira os pixels de nuvem (valor -2) da média
  const media = (s.sum + 2 * nuvem) / validos;
  return {
    data, media: Math.round(media * 100) / 100, pixels: validos,
    nuvemPct: Math.round((1000 * nuvem) / Math.max(1, nuvem + validos)) / 10,
    faixas: ["água ou sem vegetação", "solo exposto", "vegetação baixa", "vegetação moderada", "vegetação densa"]
      .map((nome, i) => ({ nome, pct: Math.round((100 * (faixas[i] ?? 0)) / validos) })),
  };
}
