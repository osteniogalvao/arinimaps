import { NextResponse } from "next/server";
import { booleanPointInPolygon } from "@turf/turf";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { ator, temSetor, type Ator } from "@/lib/authz";
import { conferirOrigem, respostaOrigemNegada } from "@/lib/seguranca/origem";

/**
 * Imóvel urbano marcado como PONTO vira o lote inteiro (áudio do Carlos,
 * 28/11/2026 09h17: "em vez de ficar um quadrado em destaque, fica um ponto").
 * O cadastro novo já troca o ponto pelo lote (#115); os anúncios salvos antes
 * disso (ex.: AIB-000161/162/167, Residencial Cidade Nova) continuavam ponto.
 *
 *   GET            → lote sob o ponto e o número que o título cita
 *   GET ?quadra=&numero= → lotes com essa quadra e número perto do ponto
 *   POST { lote_id } → a divisa passa a ser a do lote (versão nova da divisa)
 *
 * O ponto nem sempre foi marcado no lote certo (AIB-000162 diz "LOTE 18" e o
 * ponto cai no lote 08): por isso a equipe confere e escolhe, nada é trocado sozinho.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RAIO_GRAUS = 0.015; // ~1,5 km: o lote escolhido tem de ficar perto do ponto

type LoteResumo = { id: string; quadra: string | null; numero: string | null; area_m2: number; anuncio: string | null; distancia_m?: number };
type LoteFeature = { geometry?: GeoJSON.Polygon | GeoJSON.MultiPolygon; properties?: Record<string, unknown> };

const pode = (a: Ator) => a.role === "admin_central" || temSetor(a, "operacoes", "cartografia");

async function contexto(id: string) {
  if (!UUID.test(id)) return { erro: NextResponse.json({ error: "Imóvel inválido." }, { status: 400 }) };
  const a = await ator();
  if (!a) return { erro: NextResponse.json({ error: "Sessão expirada." }, { status: 401 }) };
  if (a.somenteLeitura || !pode(a)) return { erro: NextResponse.json({ error: "Só a diretoria, Operações ou Cartografia trocam a divisa." }, { status: 403 }) };
  const admin = supabaseAdmin();
  const [{ data: im }, { data: geo }] = await Promise.all([
    admin.from("properties").select("id, codigo, titulo, tipo, municipality_id, lote_id").eq("id", id).maybeSingle(),
    admin.rpc("fn_property_admin_geometry", { p_property_id: id }),
  ]);
  if (!im) return { erro: NextResponse.json({ error: "Imóvel não encontrado." }, { status: 404 }) };
  if (im.tipo !== "urbano") return { erro: NextResponse.json({ error: "Só imóvel urbano usa lote da planta." }, { status: 400 }) };
  const g = geo as GeoJSON.Geometry | null;
  if (!g || g.type !== "Point") return { erro: NextResponse.json({ error: "A divisa deste imóvel já não é um ponto." }, { status: 409 }) };
  return { a, admin, im, ponto: g.coordinates as [number, number] };
}

function resumo(f: LoteFeature | null, ponto?: [number, number]): LoteResumo | null {
  const p = f?.properties;
  if (!p?.id) return null;
  const r: LoteResumo = {
    id: String(p.id), quadra: (p.quadra as string | null) ?? null, numero: (p.numero as string | null) ?? null,
    area_m2: Number(p.area_m2), anuncio: (p.anuncio as string | null) ?? null,
  };
  if (ponto && Number.isFinite(Number(p.lng))) {
    const dx = (Number(p.lng) - ponto[0]) * 111_320 * Math.cos((ponto[1] * Math.PI) / 180);
    const dy = (Number(p.lat) - ponto[1]) * 110_540;
    r.distancia_m = Math.round(Math.hypot(dx, dy));
  }
  return r;
}

async function lote(admin: ReturnType<typeof supabaseAdmin>, id: string) {
  const { data } = await admin.rpc("fn_lote", { p_id: id });
  return data as LoteFeature | null;
}

/** "LOTE 4", "LT 18", "lote nº 09" no título → "4", "18", "9". */
function numeroNoTitulo(titulo: string) {
  const m = /\b(?:lote|lt)\.?\s*(?:n[º°o.]?\s*)?(\d{1,4})\b/i.exec(titulo);
  return m ? String(Number(m[1])) : null;
}

const variantes = (v: string) => {
  const s = v.trim();
  const n = /^\d+$/.test(s) ? String(Number(s)) : null;
  return [...new Set([s, s.toUpperCase(), ...(n ? [n, n.padStart(2, "0"), n.padStart(3, "0")] : [])])];
};

export async function GET(request: Request, ctx: RouteContext<"/api/admin/imoveis/[id]/lote">) {
  const { id } = await ctx.params;
  const c = await contexto(id);
  if ("erro" in c) return c.erro;
  const { admin, im, ponto } = c;
  const q = new URL(request.url).searchParams;
  const quadra = (q.get("quadra") ?? "").trim().slice(0, 20), numero = (q.get("numero") ?? "").trim().slice(0, 20);

  if (quadra || numero) {
    if (!numero) return NextResponse.json({ error: "Informe o número do lote." }, { status: 400 });
    let busca = admin.from("urban_lots").select("id").in("numero", variantes(numero)).limit(40);
    if (quadra) busca = busca.in("quadra", variantes(quadra));
    if (im.municipality_id) busca = busca.eq("municipality_id", im.municipality_id);
    const { data, error } = await busca;
    if (error) return NextResponse.json({ error: "Não foi possível buscar os lotes." }, { status: 500 });
    const achados = (await Promise.all((data ?? []).map((l) => lote(admin, String(l.id)))))
      .map((f) => resumo(f, ponto))
      .filter((l): l is LoteResumo => !!l && (l.distancia_m ?? Infinity) <= RAIO_GRAUS * 111_000)
      .sort((x, y) => (x.distancia_m ?? 0) - (y.distancia_m ?? 0))
      .slice(0, 10);
    return NextResponse.json({ lotes: achados });
  }

  const d = 0.00002;
  const { data } = await admin.rpc("fn_lotes_bbox", { p_x0: ponto[0] - d, p_y0: ponto[1] - d, p_x1: ponto[0] + d, p_y1: ponto[1] + d, p_limite: 50 });
  const sob = ((data as { features?: GeoJSON.Feature<GeoJSON.Polygon, { id: string; area_m2: number }>[] } | null)?.features ?? [])
    .filter((f) => f.geometry?.type === "Polygon" && booleanPointInPolygon(ponto, f.geometry))
    .sort((x, y) => Number(x.properties.area_m2) - Number(y.properties.area_m2))[0];
  const sobPonto = sob ? resumo(await lote(admin, sob.properties.id), ponto) : null;
  return NextResponse.json({ sob_ponto: sobPonto, numero_no_titulo: numeroNoTitulo(im.titulo ?? "") });
}

export async function POST(request: Request, ctx: RouteContext<"/api/admin/imoveis/[id]/lote">) {
  const origem = conferirOrigem(request);
  if (!origem.ok) return respostaOrigemNegada(origem.motivo);
  const { id } = await ctx.params;
  const c = await contexto(id);
  if ("erro" in c) return c.erro;
  const { a, admin, im, ponto } = c;
  const body = (await request.json().catch(() => null)) as { lote_id?: unknown } | null;
  const loteId = String(body?.lote_id ?? "");
  if (!UUID.test(loteId)) return NextResponse.json({ error: "Escolha o lote." }, { status: 400 });
  const f = await lote(admin, loteId);
  const l = resumo(f, ponto);
  if (!f?.geometry || !l) return NextResponse.json({ error: "Este lote não existe mais na planta." }, { status: 404 });
  if ((l.distancia_m ?? Infinity) > RAIO_GRAUS * 111_000) return NextResponse.json({ error: "O lote fica longe do ponto marcado no anúncio." }, { status: 400 });
  if (l.anuncio && l.anuncio !== im.codigo) return NextResponse.json({ error: `Este lote já é do anúncio ${l.anuncio}.` }, { status: 409 });
  const { data: outro } = await admin.from("properties").select("codigo").eq("lote_id", loteId).neq("id", id)
    .not("status", "in", "(vendido,historico,reprovado)").limit(1);
  if (outro?.length) return NextResponse.json({ error: `Este lote já é do anúncio ${outro[0].codigo}.` }, { status: 409 });

  const { error: geoErro } = await admin.rpc("fn_upsert_geometry", {
    p_property_id: id, p_geojson: f.geometry, p_fonte: "lote", p_origem: "fonte_oficial",
    p_motivo: `Ponto trocado pelo lote ${l.numero ?? "?"} da quadra ${l.quadra ?? "?"}`, p_user_id: a.userId,
  });
  if (geoErro) return NextResponse.json({ error: `A divisa não foi salva: ${geoErro.message}` }, { status: 500 });
  const props = f.properties ?? {};
  await admin.from("properties").update({
    lote_id: loteId, lote_municipality_id: (props.municipality_id as string | null) ?? null,
    lote_quadra: l.quadra, lote_numero: l.numero, lote_area_m2: l.area_m2,
  }).eq("id", id);
  await logAudit({
    user_id: a.userId, acao: "imovel_ponto_vira_lote", entidade: "properties", entidade_id: id,
    dados_antes: { ponto }, dados_depois: { lote_id: loteId, quadra: l.quadra, numero: l.numero, area_m2: l.area_m2 },
  });
  return NextResponse.json({ ok: true, lote: l });
}
