import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { limiteLeituraMapa } from "@/lib/geo/limiteMemoria";
import { ehUuid } from "@/lib/solicitacoes-planos-servidor";
import { alvoDaConsulta, conferirPasse, cookiePasse } from "@/lib/links/exclusivo";
import { camadasDoLink } from "@/lib/links/camadasDoLink";

/**
 * APP, reserva legal, área consolidada e os outros temas do CAR para o Tour 3D
 * do link exclusivo (áudio do Carlos, 04/12/2026). Mesma trava da página do
 * tour: só o aparelho com o passe do link, e só os temas do plano de quem o gerou.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/links-exclusivos/[token]/ambiente">) {
  const bloqueio = await limiteLeituraMapa(request, "geo");
  if (bloqueio) return bloqueio;
  const { token } = await ctx.params;
  if (!ehUuid(token)) return Response.json({ error: "Link inválido." }, { status: 404 });
  const admin = supabaseAdmin();
  const { data: l } = await admin.from("links_exclusivos").select("codigo, criado_por, revogado_em").eq("token", token).maybeSingle();
  const alvo = alvoDaConsulta(l?.codigo as string | undefined);
  if (!l || alvo?.tipo !== "car") return Response.json({ error: "Este link não é de uma área do CAR." }, { status: 404 });
  const passe = conferirPasse(l.codigo as string, (await cookies()).get(cookiePasse(l.codigo as string))?.value);
  if (passe !== token || l.revogado_em) return Response.json({ error: "Este link já foi aberto em outro aparelho ou venceu." }, { status: 403 });
  const camadas = await camadasDoLink(l.criado_por as string);
  if (!camadas) return Response.json({ error: "Camadas ambientais indisponíveis para este link." }, { status: 403 });
  const temas = new Set<string>(camadas.ambiente);
  const { data, error } = await admin.rpc("fn_ambiente_por_car", { p_cod: alvo.chave.toUpperCase() });
  if (error) return Response.json({ error: "A base ambiental está indisponível. Tente novamente." }, { status: 503 });
  const todas = ((data as GeoJSON.FeatureCollection | null)?.features ?? []) as GeoJSON.Feature[];
  if (!todas.length) return Response.json({ error: "Perímetro não encontrado no cadastro rural." }, { status: 404 });
  const features = todas.filter((f) => temas.has(f.properties?.tema));
  return Response.json({ type: "FeatureCollection", features, base_municipio: null, ocultos_pelo_plano: 0 },
    { headers: { "Cache-Control": "private, no-store" } });
}
