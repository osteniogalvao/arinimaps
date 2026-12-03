import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { ator, temSetor } from "@/lib/authz";
import { conferirOrigem, respostaOrigemNegada } from "@/lib/seguranca/origem";
import { registrarOrigemDado } from "@/lib/imovel/eventos";

/**
 * Trocar a divisa (ou a localização) de um imóvel em QUALQUER fase, inclusive
 * publicado (áudio do Carlos, 03/12/2026 08h12: "quando publica continua não
 * demarcando o perímetro todo, fica o ponto; e depois de publicado não consigo
 * editar a localização").
 *
 *   POST { geometry, fonte: "desenho"|"ponto"|"car"|"lote"|"kml"|"kmz", car_codigo?, lote_id?, motivo? }
 *
 * Diretoria, Operações e Cartografia. A troca vira uma versão nova da divisa
 * (o histórico guarda a anterior) e vale na hora no mapa público.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FONTES = ["desenho", "ponto", "car", "lote", "kml", "kmz"] as const;
const TIPOS = ["Point", "Polygon", "MultiPolygon"];

export async function POST(request: Request, ctx: RouteContext<"/api/admin/imoveis/[id]/divisa">) {
  const origem = conferirOrigem(request);
  if (!origem.ok) return respostaOrigemNegada(origem.motivo);
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Imóvel inválido." }, { status: 400 });
  const a = await ator();
  if (!a) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });
  if (a.somenteLeitura || !(a.role === "admin_central" || temSetor(a, "diretoria", "operacoes", "cartografia"))) {
    return NextResponse.json({ error: "Só a Diretoria, Operações ou Cartografia trocam a divisa." }, { status: 403 });
  }

  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const g = b?.geometry as GeoJSON.Geometry | undefined;
  const fonte = String(b?.fonte ?? "") as (typeof FONTES)[number];
  if (!g || !TIPOS.includes(g.type) || !FONTES.includes(fonte)) return NextResponse.json({ error: "Desenhe a divisa ou marque o ponto." }, { status: 400 });
  if (JSON.stringify(g).length > 2_000_000) return NextResponse.json({ error: "Divisa grande demais." }, { status: 413 });
  const motivo = typeof b?.motivo === "string" && b.motivo.trim() ? b.motivo.trim().slice(0, 300) : null;

  const admin = supabaseAdmin();
  const [{ data: im }, { data: antes }] = await Promise.all([
    admin.from("properties").select("id, codigo, tipo, status, lote_id, car_codigo").eq("id", id).maybeSingle(),
    admin.from("property_geometries").select("fonte, area_m2").eq("property_id", id).maybeSingle(),
  ]);
  if (!im) return NextResponse.json({ error: "Imóvel não encontrado." }, { status: 404 });
  if (["vendido", "historico"].includes(String(im.status))) return NextResponse.json({ error: "Imóvel vendido: a divisa fica como estava." }, { status: 400 });

  const loteId = fonte === "lote" && typeof b?.lote_id === "string" && UUID.test(b.lote_id) ? b.lote_id : null;
  const carCodigo = fonte === "car" && typeof b?.car_codigo === "string" ? b.car_codigo.trim().slice(0, 80) : null;
  if (loteId) {
    const { data: outro } = await admin.from("properties").select("codigo").eq("lote_id", loteId).neq("id", id)
      .not("status", "in", "(vendido,historico,reprovado,inativo)").limit(1);
    if (outro?.length) return NextResponse.json({ error: `Este lote já é do anúncio ${outro[0].codigo}.` }, { status: 409 });
  }

  const oficial = fonte === "car" || fonte === "lote";
  const { data: medida, error } = await admin.rpc("fn_upsert_geometry", {
    p_property_id: id, p_geojson: g, p_fonte: fonte, p_origem: oficial ? "fonte_oficial" : "matriz",
    p_motivo: motivo ?? `Divisa trocada pela equipe (${fonte})`, p_user_id: a.userId,
  });
  if (error) return NextResponse.json({ error: `A divisa não foi salva: ${error.message}` }, { status: 400 });

  // CAR/lote escolhidos ficam ligados ao anúncio; trocar por desenho solta o lote antigo
  const mud: Record<string, unknown> = {};
  if (carCodigo) mud.car_codigo = carCodigo;
  if (loteId) {
    const { data: f } = await admin.rpc("fn_lote", { p_id: loteId });
    const p = ((f as { properties?: Record<string, unknown> } | null)?.properties ?? {});
    Object.assign(mud, {
      lote_id: loteId, lote_municipality_id: (p.municipality_id as string | null) ?? null,
      lote_quadra: (p.quadra as string | null) ?? null, lote_numero: (p.numero as string | null) ?? null,
      lote_area_m2: p.area_m2 == null ? null : Number(p.area_m2),
    });
  } else if (im.lote_id && fonte !== "lote") {
    mud.lote_id = null;
  }
  if (Object.keys(mud).length) await admin.from("properties").update(mud).eq("id", id);
  if (g.type === "Point") await admin.rpc("fn_set_property_municipality", { p_property_id: id }).then(() => undefined, () => undefined);

  await Promise.all([
    registrarOrigemDado({
      propertyId: id, campo: "geometria", userId: a.userId, origem: oficial ? "fonte_oficial" : "matriz",
      detalhe: fonte === "car" ? `Divisa trocada pela do CAR ${carCodigo ?? ""}`.trim()
        : fonte === "lote" ? "Divisa trocada pela do lote da planta" : `Divisa trocada pela equipe (${fonte})`,
    }),
    logAudit({
      user_id: a.userId, acao: "imovel_divisa_trocada", entidade: "properties", entidade_id: id, property_id: id,
      dados_antes: { fonte: antes?.fonte ?? null, area_m2: antes?.area_m2 ?? null, status: im.status },
      dados_depois: { fonte, tipo: g.type, motivo, ...mud },
    }),
  ]);
  const m = (Array.isArray(medida) ? medida[0] : medida) as { area_m2?: number } | null;
  return NextResponse.json({ ok: true, area_m2: m?.area_m2 ?? null });
}
