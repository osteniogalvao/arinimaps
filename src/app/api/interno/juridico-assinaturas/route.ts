import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notificar } from "@/lib/notificacoes";
import { enviarLinkAssinatura } from "@/lib/juridico-editor-servidor";

export const maxDuration = 120;

/**
 * Rotina do worker (a cada ~10 min): lembra quem ainda não assinou (a cada 2
 * dias, no máximo 3 lembretes, das 8h às 20h de Brasília) e avisa quem enviou
 * quando o prazo de um envio termina.
 */
export async function POST(req: Request) {
  const a = Buffer.from(req.headers.get("x-saude-token") ?? ""), b = Buffer.from(process.env.SAUDE_TOKEN ?? "");
  if (!b.length || a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "Acesso negado." }, { status: 401 });
  const admin = supabaseAdmin();
  const hora = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }));
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const { data: abertas, error } = await admin.from("juridico_assinaturas").select("id, titulo, mensagem, prazo, criado_por, prazo_avisado").eq("status", "aberta").limit(200);
  if (error) return NextResponse.json({ lembretes: 0, aviso: error.code === "42P01" ? "sem migration 0189" : "erro" });
  let lembretes = 0, prazos = 0;
  const doisDias = Date.now() - 2 * 86_400_000;
  for (const env of abertas ?? []) {
    if (env.prazo && env.prazo < hoje) {
      if (!env.prazo_avisado) {
        await notificar(env.criado_por, "atencao", "Prazo de assinatura terminou", env.titulo, "/admin/juridico/assinaturas", `juridico_prazo:${env.id}`);
        await admin.from("juridico_assinaturas").update({ prazo_avisado: true }).eq("id", env.id);
        prazos++;
      }
      continue;
    }
    if (hora < 8 || hora >= 20) continue;
    const { data: sigs } = await admin.from("juridico_signatarios").select("id, nome, email, telefone, token, enviado_em, ultimo_lembrete, lembretes")
      .eq("assinatura_id", env.id).in("status", ["pendente", "visualizou"]).lt("lembretes", 3);
    for (const s of sigs ?? []) {
      const base = s.ultimo_lembrete ?? s.enviado_em;
      if (!base || new Date(base).getTime() > doisDias) continue;
      const canais = await enviarLinkAssinatura(s, env.titulo, env.mensagem, true);
      await admin.from("juridico_signatarios").update({ lembretes: s.lembretes + 1, ultimo_lembrete: new Date().toISOString() }).eq("id", s.id);
      if (canais.length) lembretes++;
    }
  }
  return NextResponse.json({ lembretes, prazos });
}
