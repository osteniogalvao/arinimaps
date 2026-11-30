"use client";

import { demDoTile } from "@/lib/map/relevoDem";
import { RAMPA_ALTITUDE } from "@/components/map/camadasRelevo";

/**
 * Faixa de altitude DENTRO da área (áudio do Carlos, 29/11/2026, 12h42: "a
 * gente coloca a altitude e não mostra aquele mapa" no Tour 3D). A rampa do
 * mapa vai de 0 a 2.600 m; numa fazenda que varia 40 m ela pinta tudo de uma
 * cor só, igual ao dourado da divisa. No tour a rampa é esticada entre a
 * menor e a maior altitude da área, e a legenda diz quais são.
 */
const LADO = 256;

function tileDe(lng: number, lat: number, z: number) {
  const n = 2 ** z, rad = (lat * Math.PI) / 180;
  return [((lng + 180) / 360) * n, ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n] as const;
}

function dentro(anel: number[][], x: number, y: number) {
  let d = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i], [xj, yj] = anel[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}

export async function faixaDeAltitude(areas: GeoJSON.Polygon[]): Promise<{ min: number; max: number } | null> {
  const pts = areas.flatMap((a) => a.coordinates[0]);
  if (!pts.length) return null;
  const lngs = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
  const [w, s, e, n] = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
  // o maior zoom em que a área cabe em até 3 x 3 tiles
  let z = 14;
  for (; z > 8; z--) {
    const [x0, y0] = tileDe(w, n, z), [x1, y1] = tileDe(e, s, z);
    if (Math.floor(x1) - Math.floor(x0) < 3 && Math.floor(y1) - Math.floor(y0) < 3) break;
  }
  const [x0, y0] = tileDe(w, n, z), [x1, y1] = tileDe(e, s, z);
  const aneis = areas.map((a) => a.coordinates[0].map(([lng, lat]) => tileDe(lng, lat, z) as unknown as number[]));
  const alturas: number[] = [];
  for (let tx = Math.floor(x0); tx <= Math.floor(x1); tx++) {
    for (let ty = Math.floor(y0); ty <= Math.floor(y1); ty++) {
      const dem = await demDoTile(z, tx, ty);
      if (!dem) continue;
      // um pixel a cada 4: sobra amostra e não trava a tela
      for (let py = 0; py < LADO; py += 4) for (let px = 0; px < LADO; px += 4) {
        const x = tx + px / LADO, y = ty + py / LADO;
        if (aneis.some((anel) => dentro(anel, x, y))) alturas.push(dem[py * LADO + px]);
      }
    }
  }
  if (alturas.length < 4) return null;
  alturas.sort((a, b) => a - b);
  // 2% de cada ponta fora: um pixel ruim do SRTM não achata o resto
  const min = alturas[Math.floor(alturas.length * 0.02)], max = alturas[Math.ceil(alturas.length * 0.98) - 1];
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max: Math.max(max, min + 2) } : null;
}

/** As cores de baixo da rampa do mapa (sem a neve), espalhadas entre min e max. */
export const CORES_LOCAIS = RAMPA_ALTITUDE.slice(0, 8).map(([, cor]) => cor);
export function rampaLocal(min: number, max: number): [number, string][] {
  return CORES_LOCAIS.map((cor, i) => [min + ((max - min) * i) / (CORES_LOCAIS.length - 1), cor]);
}
