import { NextResponse } from "next/server";
import { ator } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { limitar, respostaLimite } from "@/lib/seguranca/limite";
import { urlDoSite } from "@/lib/compartilhar";
import { acessoDe } from "@/lib/planos-servidor";
import { podeVerArea } from "@/lib/dados-terceiros";
import { alvoDaConsulta, codigoDaConsulta, linkDeTodasAsAreas } from "@/lib/links/exclusivo";

/**
 * Cria um link exclusivo do Tour 3D de um imóvel anunciado (áudio do Carlos,
 * 18/11/2026). Só com conta: o link registra quem o gerou.
 */
export async function POST(req: Request) {
  const a = await ator();
  if (!a) return NextResponse.json({ error: "Entre na sua conta para gerar o link exclusivo." }, { status: 401 });
  const corpo = await req.json().catch(() => null) as { codigo?: unknown; consulta?: unknown; destinatario?: unknown; destino?: unknown; dias?: unknown } | null;
  const destinatario = typeof corpo?.destinatario === "string" ? corpo.destinatario.trim().slice(0, 80) || null : null;
  const dias = Math.min(30, Math.max(1, Math.round(Number(corpo?.dias) || 7)));
  // áudio do Carlos (29/11/2026, 12h16): nos planos maiores, o tour de qualquer área
  const alvo = alvoDaConsulta(typeof corpo?.consulta === "string" ? "consulta:" + corpo.consulta.trim() : null);
  const codigo = alvo ? codigoDaConsulta(alvo) : typeof corpo?.codigo === "string" ? corpo.codigo.trim().toUpperCase() : "";
  if (!alvo && !/^AIB-\d{6}$/.test(codigo)) return NextResponse.json({ error: "Imóvel inválido." }, { status: 400 });
  const destino = !alvo && corpo?.destino === "ficha" ? "ficha" : "tour";

  const limite = await limitar("links-exclusivos:" + a.userId, 30, 3600);
  if (!limite.permitido) return respostaLimite(limite, "gerar link exclusivo");

  const admin = supabaseAdmin();
  const acesso = await acessoDe(a.userId);
  const todas = linkDeTodasAsAreas(acesso);
  if (alvo) {
    if (!todas) return NextResponse.json({ error: "O link exclusivo de qualquer área faz parte dos planos com o relatório territorial completo." }, { status: 403 });
    // a pessoa só manda o tour de uma área que ela mesma pode ver
    if (alvo.tipo === "area") {
      const { data } = await admin.rpc("fn_ler_area_propria", { p_chave: "geo:" + alvo.chave, p_user: a.userId });
      if (!(data as { geometry?: unknown } | null)?.geometry) return NextResponse.json({ error: "Área não encontrada." }, { status: 404 });
    } else {
      const ver = await podeVerArea(alvo.tipo === "car" ? { car: alvo.chave } : { lote: alvo.chave }, { userId: a.userId, acesso });
      if (!ver.pode) return NextResponse.json({ error: "Esta área não está liberada no seu plano." }, { status: 403 });
    }
  } else {
    const { data: imovel } = await admin.rpc("fn_property_public", { p_codigo: codigo });
    const im = imovel as { status?: string; geometry?: unknown } | null;
    if (!im || !["publicado", "em_negociacao"].includes(im.status ?? "")) {
      return NextResponse.json({ error: "Só imóveis anunciados têm link exclusivo. Para outra área, gere o link pela consulta da área (CAR, lote ou área desenhada)." }, { status: 404 });
    }
    if (destino === "tour" && !im.geometry) {
      return NextResponse.json({ error: "Este imóvel ainda não tem a divisa no mapa, então não tem Tour 3D." }, { status: 409 });
    }
  }
  const expira = new Date(Date.now() + dias * 86_400_000).toISOString();
  const { data, error } = await admin.from("links_exclusivos")
    .insert({ criado_por: a.userId, codigo, destino, destinatario, expira_em: expira })
    .select("token, expira_em").single();
  if (error || !data) {
    console.error("[links-exclusivos] criar:", error?.message);
    return NextResponse.json({ error: "Não foi possível gerar o link agora. Se persistir, a migration 0152 pode não ter sido aplicada." }, { status: 503 });
  }
  return NextResponse.json({ url: `${urlDoSite()}/x/${data.token}`, token: data.token, expira_em: data.expira_em });
}
