import { atorAtendimento } from "@/lib/atendimento";
import { preferenciasValidas } from "@/lib/atendimento-preferencias";
import { conferirOrigem } from "@/lib/seguranca/origem";
import { jsonLimitado } from "@/lib/seguranca/json-limitado";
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
  if (!conferirOrigem(request).ok) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  const b = await jsonLimitado(request, 4096);
  if (!b) return NextResponse.json({error:"Informe os campos do perfil."},{status:400});
  if(b.acao==="presenca"){
    const {error}=await supabaseAdmin().from("atendimento_atendentes").upsert({user_id:a.userId,visto_em:new Date().toISOString()},{onConflict:"user_id",defaultToNull:false});
    return NextResponse.json(error?{error:"Falha ao atualizar presença."}:{ok:true},{status:error?503:200});
  }
  if (b.acao === "avisos") {
    const dados = preferenciasValidas(b);
    if (!dados) return NextResponse.json({error:"Preferências inválidas."},{status:400});
    const {error} = await supabaseAdmin().from("atendimento_atendentes").upsert({user_id:a.userId,...dados,updated_at:new Date().toISOString()},{defaultToNull:false});
    return error ? NextResponse.json({error:"Falha ao salvar os avisos."},{status:503}) : NextResponse.json({ok:true});
  }
  const disponibilidade = ["disponivel", "ocupado", "ausente"].includes(String(b.disponibilidade)) ? String(b.disponibilidade) : "disponivel";
  const assinatura = String(b.assinatura ?? "").trim().slice(0, 60) || null;
  const { error } = await supabaseAdmin().from("atendimento_atendentes").upsert({
    user_id: a.userId, disponibilidade, assinatura, assinar: b.assinar === true, updated_at: new Date().toISOString(),
  }, {defaultToNull:false});
  if (error) return NextResponse.json({ error: /atendimento_atendentes|42P01/.test(error.message) ? "Falta rodar a migration 0185." : "Não foi possível salvar." }, { status: 503 });
  return NextResponse.json({ ok: true });
}
