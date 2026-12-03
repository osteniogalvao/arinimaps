import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { enviarLinkAssinatura, podeRedigir } from "@/lib/juridico-editor-servidor";

/**
 * Acompanhamento de um envio para assinatura.
 * PATCH { acao: "reenviar", signatario } manda o link de novo (WhatsApp/e-mail);
 * PATCH { acao: "cancelar", motivo } invalida os links e devolve o documento para Aprovado.
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/juridico/assinaturas/[id]">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico e a Diretoria mexem nas assinaturas." }, { status: 403 });
  const admin = supabaseAdmin();
  const { data: env } = await admin.from("juridico_assinaturas").select("id, titulo, status, mensagem, documento_id, contrato_id").eq("id", id).maybeSingle();
  if (!env) return NextResponse.json({ error: "Envio não encontrado." }, { status: 404 });
  if (env.status !== "aberta") return NextResponse.json({ error: "Este envio já terminou." }, { status: 409 });
  const b = await request.json().catch(() => ({}));
  if (b.acao === "reenviar") {
    const { data: s } = await admin.from("juridico_signatarios").select("id, nome, email, telefone, token, status")
      .eq("id", String(b.signatario ?? "")).eq("assinatura_id", id).maybeSingle();
    if (!s) return NextResponse.json({ error: "Signatário não encontrado." }, { status: 404 });
    if (s.status === "assinou" || s.status === "recusou") return NextResponse.json({ error: "Esta pessoa já respondeu." }, { status: 409 });
    const canais = await enviarLinkAssinatura(s, env.titulo, env.mensagem, true);
    if (!canais.length) return NextResponse.json({ error: "Não deu para enviar: cadastre WhatsApp ou e-mail, ou copie o link e mande você mesmo." }, { status: 400 });
    await admin.from("juridico_signatarios").update({ lembretes: 1 }).eq("id", s.id).eq("lembretes", 0);
    return NextResponse.json({ ok: true, canais });
  }
  if (b.acao === "cancelar") {
    const motivo = String(b.motivo ?? "").trim().slice(0, 500);
    if (motivo.length < 3) return NextResponse.json({ error: "Diga o motivo do cancelamento." }, { status: 400 });
    const agora = new Date().toISOString();
    await admin.from("juridico_assinaturas").update({ status: "cancelada", cancelada_em: agora, cancelada_por: a!.userId }).eq("id", id).eq("status", "aberta");
    if (env.documento_id) await admin.from("juridico_documentos").update({ status: "aprovado", congelado_em: null }).eq("id", env.documento_id);
    if (env.contrato_id) await admin.from("contratos_historico").insert({ contrato_id: env.contrato_id, tipo: "nota", para: "Assinatura cancelada", motivo, por: a!.userId });
    await logAudit({ user_id: a!.userId, acao: "juridico_assinatura_cancelada", entidade: "juridico_assinaturas", entidade_id: id, dados_depois: { motivo } });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
}
