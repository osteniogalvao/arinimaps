import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lerConfiguracoes } from "@/lib/settings";
import { ipDoPedido, limitar, respostaLimite } from "@/lib/seguranca/limite";

/**
 * Campanha "ao vivo" do chat do site (0182): a mensagem que a equipe quer
 * mostrar a quem está numa página. GET ?url=/caminho → { campanha } ou nada.
 * A mais recente que casa com o endereço vence. Só com o chat do site ligado.
 */
export async function GET(request: Request) {
  const limite = await limitar("chat-site:campanha:" + ipDoPedido(request), 60, 60);
  if (!limite.permitido) return respostaLimite(limite, "campanhas do chat");
  const cfg = await lerConfiguracoes();
  if (cfg.atendimento_chat_site !== true) return NextResponse.json({ campanha: null });
  const url = (new URL(request.url).searchParams.get("url") ?? "/").slice(0, 300).toLowerCase();
  const { data } = await supabaseAdmin().from("atendimento_campanhas")
    .select("id, mensagem, publico").eq("tipo", "site").eq("status", "ativa").order("created_at", { ascending: false }).limit(20);
  const c = (data ?? []).find((x) => {
    const trecho = String((x.publico as { url_contem?: string } | null)?.url_contem ?? "").toLowerCase();
    return !trecho || url.includes(trecho);
  });
  const segundos = Number((c?.publico as { segundos?: number } | null)?.segundos ?? 15);
  return NextResponse.json(
    { campanha: c ? { id: c.id, mensagem: c.mensagem, segundos: Math.min(300, Math.max(0, segundos)) } : null },
    { headers: { "Cache-Control": "public, max-age=60" } },
  );
}
