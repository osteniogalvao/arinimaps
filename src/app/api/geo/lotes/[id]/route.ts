import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { limiteLeituraMapa } from "@/lib/geo/limiteMemoria";
import { acessoAtual } from "@/lib/planos-servidor";
import { temDadosTerceiros } from "@/lib/dados-terceiros";

/** Um lote urbano com divisa, área, perímetro e as medidas dos lados. */
export async function GET(request: Request, ctx: RouteContext<"/api/geo/lotes/[id]">) {
  const bloqueio = await limiteLeituraMapa(request, "geo");
  if (bloqueio) return bloqueio;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Lote inválido." }, { status: 400 });
  const { data, error } = await supabaseAdmin().rpc("fn_lote", { p_id: id });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) {
    return NextResponse.json(
      { error: "Lote não encontrado. A planta pode ter sido atualizada — clique de novo no lote no mapa." },
      { status: 404 }
    );
  }
  // 18/11/2026: lote sem anúncio é de terceiro. Sem `dados_terceiros`, o mapa
  // recebe só o que precisa para oferecer "é meu, anunciar" ou levar ao anúncio.
  const lote = data as { geometry: unknown; properties?: { id: string; municipio: string | null; anuncio: string | null;
    area_m2?: number; numero?: string | null; quadra?: string | null; municipality_id?: string | null } };
  const { userId, acesso } = await acessoAtual();
  if (!lote.properties?.anuncio && !temDadosTerceiros(acesso)) {
    // 01/12/2026 (vídeo do Carlos, 16h26): quem está cadastrando o próprio
    // imóvel no painel precisa da divisa do lote que clicou. Sem isso o
    // "Selecionar no mapa" e o "Marcar ponto" não marcavam nada. Vai só a
    // divisa (já visível no mapa) e a identificação do lote, para quem está logado.
    if (userId && new URL(request.url).searchParams.get("para") === "anunciar") {
      const p = lote.properties;
      return NextResponse.json({
        type: "Feature", geometry: lote.geometry,
        properties: { id: p?.id ?? id, area_m2: p?.area_m2 ?? null, numero: p?.numero ?? null, quadra: p?.quadra ?? null,
          municipio: p?.municipio ?? null, municipality_id: p?.municipality_id ?? null, anuncio: null },
      }, { headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({
      type: "Feature", geometry: null,
      properties: { id: lote.properties?.id ?? id, municipio: lote.properties?.municipio ?? null, anuncio: null, bloqueado: true },
    }, { headers: { "Cache-Control": "private, no-store" } });
  }
  return NextResponse.json(data);
}
