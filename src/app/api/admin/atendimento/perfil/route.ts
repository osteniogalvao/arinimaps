import { atorAtendimento } from "@/lib/atendimento";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Meu perfil no atendimento (0185), como no atendimento da Arini Negócios:
 *   POST { disponibilidade: "disponivel" | "ocupado" | "ausente", assinatura?, assinar? }
 * Com "assinar" ligado, a resposta sai como "*Assinatura:* texto" (sem assinatura, usa o primeiro nome).
 */
export async function POST(request: Request) {
  const a = await atorAtendimento();
  if (!a?.ehArini || a.somenteLeitura) return NextResponse.json({ error: "Restrito à equipe com edição." }, { status: 403 });
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const disponibilidade = ["disponivel", "ocupado", "ausente"].includes(String(b.disponibilidade)) ? String(b.disponibilidade) : "disponivel";
  const assinatura = String(b.assinatura ?? "").trim().slice(0, 60) || null;
  const { error } = await supabaseAdmin().from("atendimento_atendentes").upsert({
    user_id: a.userId, disponibilidade, assinatura, assinar: b.assinar === true, updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: /atendimento_atendentes|42P01/.test(error.message) ? "Falta rodar a migration 0185." : "Não foi possível salvar." }, { status: 503 });
  return NextResponse.json({ ok: true });
}
