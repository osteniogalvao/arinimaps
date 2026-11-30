import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { consultarCar } from "@/lib/geo/car";
import { formatArea } from "@/lib/format";
import type { AlvoConsulta } from "./exclusivo";

export type AreaDoLink = { titulo: string; area: string; municipio: string | null; geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon; car?: string };

/**
 * A área de um link exclusivo de consulta (áudio do Carlos, 29/11/2026): CAR,
 * lote da planta ou área desenhada por quem gerou o link. Lida com a chave do
 * servidor: quem abre o link não tem conta, e o link já foi conferido.
 */
export async function areaDoLink(alvo: AlvoConsulta, criadoPor: string): Promise<AreaDoLink | null> {
  const poligono = (g: unknown): g is GeoJSON.Polygon | GeoJSON.MultiPolygon =>
    !!g && typeof g === "object" && ["Polygon", "MultiPolygon"].includes((g as { type?: string }).type ?? "");
  if (alvo.tipo === "car") {
    const { data } = await consultarCar(alvo.chave);
    const car = data as { geometry?: unknown; properties?: { area_ha?: number | null; municipio?: string | null } } | null;
    if (!poligono(car?.geometry)) return null;
    const ha = car.properties?.area_ha;
    return { titulo: "Área rural do CAR", area: ha ? formatArea(Number(ha) * 10_000, "rural") : "—",
      municipio: car.properties?.municipio ?? null, geometry: car.geometry, car: alvo.chave };
  }
  const admin = supabaseAdmin();
  if (alvo.tipo === "lote") {
    const { data } = await admin.rpc("fn_lote", { p_id: alvo.chave });
    const lote = data as { geometry?: unknown; properties?: { area_m2?: number; numero?: string | null; quadra?: string | null; municipio?: string | null; uf?: string | null } } | null;
    if (!poligono(lote?.geometry)) return null;
    const p = lote.properties ?? {};
    const nome = [p.quadra ? `Quadra ${p.quadra}` : null, p.numero ? `Lote ${p.numero}` : null].filter(Boolean).join(" · ");
    return { titulo: nome || "Lote urbano", area: formatArea(Number(p.area_m2) || null, "urbano"),
      municipio: p.municipio ? `${p.municipio}${p.uf ? "/" + p.uf : ""}` : null, geometry: lote.geometry };
  }
  const { data } = await admin.rpc("fn_ler_area_propria", { p_chave: "geo:" + alvo.chave, p_user: criadoPor });
  const area = data as { geometry?: unknown; area_ha?: number; municipio?: string | null } | null;
  if (!poligono(area?.geometry)) return null;
  const ha = Number(area.area_ha) || 0;
  return { titulo: "Área selecionada no mapa", area: formatArea(ha * 10_000, ha >= 1 ? "rural" : "urbano"),
    municipio: area.municipio ?? null, geometry: area.geometry };
}
