import type { ResultadoDxf } from "./dxf";

/**
 * Planta levada ao ponto marcado no mapa (áudio do Carlos, 30/11/2026: "como
 * o geo não está encontrando, eu navego no mapa, vou onde fica aquela
 * cartografia e marco o ponto; quando publico, ela vai direto naquele ponto").
 *
 * Desenho que já cai no lugar (o ponto marcado fica dentro dele, com 1 km de
 * folga) não é mexido: a georreferência do CAD é mais precisa que um clique.
 * Fora disso, a planta inteira (linhas, textos e retângulo) é deslocada para
 * o centro dela cair no ponto. O ajuste fino continua em "Calibrar sobre o
 * satélite". O deslocamento volta em graus para ficar no diagnóstico da
 * camada: a releitura dos números do DXF aplica o mesmo.
 */

const KM_LAT = 110.54;
const arred = (n: number) => Math.round(n * 1e6) / 1e6;

export function pontoValido(lng: number, lat: number) {
  return Number.isFinite(lng) && Number.isFinite(lat) && lng > -75 && lng < -33 && lat > -34 && lat < 6;
}

/** distância em km entre o centro da planta e o ponto, antes de mover */
function km(a: [number, number], b: [number, number]) {
  const kmLng = 111.32 * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.round(Math.hypot((b[0] - a[0]) * kmLng, (b[1] - a[1]) * KM_LAT) * 10) / 10;
}

export function deslocarPlanta(r: ResultadoDxf, [dx, dy]: [number, number]) {
  if (!dx && !dy) return;
  const mover = (c: [number, number]): [number, number] => [arred(c[0] + dx), arred(c[1] + dy)];
  for (const f of r.geojson.features) {
    const g = f.geometry;
    if (g?.type === "MultiLineString") g.coordinates = g.coordinates.map((l) => l.map((c) => mover(c as [number, number])));
    else if (g?.type === "LineString") g.coordinates = g.coordinates.map((c) => mover(c as [number, number]));
  }
  for (const t of r.textos) t.c = mover(t.c);
  for (const b of r.blocos ?? []) b.linhas = b.linhas.map((l) => l.map(mover));
  r.bbox = [arred(r.bbox[0] + dx), arred(r.bbox[1] + dy), arred(r.bbox[2] + dx), arred(r.bbox[3] + dy)];
  r.centro = mover(r.centro);
}

export function ancorarPlanta(r: ResultadoDxf, ponto: [number, number]) {
  const [x0, y0, x1, y1] = r.bbox;
  const folgaLat = 1 / KM_LAT, folgaLng = 1 / (111.32 * Math.cos((ponto[1] * Math.PI) / 180));
  const distanciaKm = km(r.centro, ponto);
  const dentro = ponto[0] >= x0 - folgaLng && ponto[0] <= x1 + folgaLng && ponto[1] >= y0 - folgaLat && ponto[1] <= y1 + folgaLat;
  if (dentro) return { movida: false, distanciaKm, deslocamento: [0, 0] as [number, number] };
  const deslocamento: [number, number] = [ponto[0] - r.centro[0], ponto[1] - r.centro[1]];
  deslocarPlanta(r, deslocamento);
  return { movida: true, distanciaKm, deslocamento };
}
