import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { atorAtendimento, papelAtendimento, podeTriar } from "@/lib/atendimento";

/**
 * Contatos bloqueados do atendimento (0185), pela tela de Contatos:
 *   POST { acao: "bloquear", telefone, nome?, motivo? } · { acao: "desbloquear", telefone }
 * Só recepção e Diretoria. Mensagem de contato bloqueado não abre conversa.
 */
export async function POST(request: Request) {
  const a = await atorAtendimento();
  if (!a?.ehArini || a.somenteLeitura || !podeTriar(await papelAtendimento(a))) return NextResponse.json({ error: "Só a triagem com edição pode bloquear contatos." }, { status: 403 });
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.acao !== "bloquear" && b.acao !== "desbloquear") return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  const telefone = String(b.telefone ?? "").trim().slice(0, 80);
  if (!telefone) return NextResponse.json({ error: "Informe o contato." }, { status: 400 });
  const admin = supabaseAdmin();
  if((await papelAtendimento(a))==="recepcao" && a.recepcaoVeAtribuidas!==true) {
    const {data}=await admin.from("atendimento_conversas").select("id").eq("telefone",telefone).maybeSingle();
    if(!data || !(await admin.rpc("fn_atendimento_recebe_aviso",{p_pessoa:a.userId,p_conversa:data.id})).data)
      return NextResponse.json({error:"O contato está fora do seu atendimento."},{status:403});
  }
  const r = b.acao === "bloquear"
    ? await admin.from("atendimento_bloqueados").upsert({ telefone, nome: String(b.nome ?? "").trim().slice(0, 120) || null,
      motivo: String(b.motivo ?? "").trim().slice(0, 300) || null, bloqueado_por: a.userId })
    : await admin.from("atendimento_bloqueados").delete().eq("telefone", telefone);
  if (r.error) return NextResponse.json({ error: /atendimento_bloqueados|42P01/.test(r.error.message) ? "Falta rodar a migration 0185." : "Não foi possível salvar." }, { status: 503 });
  await logAudit({ user_id: a.userId, acao: b.acao === "bloquear" ? "atendimento_bloquear" : "atendimento_desbloquear", entidade: "atendimento_bloqueados", entidade_id: telefone });
  return NextResponse.json({ ok: true });
}
