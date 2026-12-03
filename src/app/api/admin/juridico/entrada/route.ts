import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { notificar } from "@/lib/notificacoes";
import { ENTRADA_LABEL, type EntradaStatus } from "@/lib/juridico-setor";

const STATUS = Object.keys(ENTRADA_LABEL);

/**
 * Fila "Entrada / A conferir" (Setor 02 §6): o Jurídico assume, confere e
 * responde. Pendente pede o que falta e volta para quem enviou; aprovada ou
 * com ressalva também avisa quem enviou.
 * POST cria uma tarefa à mão (qualquer setor envia para o Jurídico).
 */
export async function POST(request: Request) {
  const a = await ator();
  if (!a?.ehArini) return NextResponse.json({ error: "Restrito à equipe." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const titulo = String(b.titulo ?? "").trim().slice(0, 160);
  if (titulo.length < 3) return NextResponse.json({ error: "Diga o que é para conferir." }, { status: 400 });
  const prazo = /^\d{4}-\d{2}-\d{2}$/.test(String(b.prazo ?? "")) ? b.prazo : null;
  const { error } = await supabaseAdmin().from("juridico_entrada").insert({
    origem: "manual", titulo, cliente_nome: String(b.cliente_nome ?? "").trim().slice(0, 120) || null,
    property_id: b.property_id || null, enviado_por: a.userId, prazo, motivo: String(b.observacao ?? "").trim().slice(0, 1000) || null,
  });
  if (error) return NextResponse.json({ error: "Não foi possível enviar. A migration 0188 já foi rodada?" }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: Request) {
  const a = await ator();
  if (!temSetor(a, "juridico", "diretoria")) return NextResponse.json({ error: "Só o Jurídico confere." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const { data: t } = await admin.from("juridico_entrada").select("*").eq("id", String(b.id ?? "")).maybeSingle();
  if (!t) return NextResponse.json({ error: "Tarefa não encontrada." }, { status: 404 });
  const para = String(b.status ?? t.status) as EntradaStatus;
  if (!STATUS.includes(para)) return NextResponse.json({ error: "Status inválido." }, { status: 400 });
  const motivo = String(b.motivo ?? "").trim().slice(0, 1000);
  if ((para === "pendente" || para === "ressalva") && motivo.length < 5)
    return NextResponse.json({ error: para === "pendente" ? "Diga o que falta." : "Explique a ressalva." }, { status: 400 });
  const muda: Record<string, unknown> = { status: para, updated_at: new Date().toISOString() };
  if (motivo) muda.motivo = motivo;
  if (b.responsavel !== undefined) muda.responsavel = b.responsavel || null;
  else if (para === "em_conferencia" && !t.responsavel) muda.responsavel = a!.userId;
  if (b.prazo !== undefined) muda.prazo = /^\d{4}-\d{2}-\d{2}$/.test(String(b.prazo)) ? b.prazo : null;
  const { error } = await admin.from("juridico_entrada").update(muda).eq("id", t.id);
  if (error) return NextResponse.json({ error: "Não foi possível salvar." }, { status: 400 });
  if (para !== t.status) {
    await admin.from("juridico_entrada_historico").insert({ entrada_id: t.id, de: t.status, para, motivo: motivo || null, por: a!.userId });
    if (["pendente", "aprovada", "ressalva"].includes(para) && t.enviado_por && t.enviado_por !== a!.userId)
      await notificar(t.enviado_por, para === "aprovada" ? "info" : "atencao", `Jurídico: ${ENTRADA_LABEL[para]}`,
        `${t.titulo}${motivo ? ` · ${motivo}` : ""}`, "/admin/juridico/entrada");
  }
  await logAudit({ user_id: a!.userId, acao: "juridico_entrada_conferida", entidade: "juridico_entrada", entidade_id: t.id, dados_antes: t, dados_depois: muda });
  return NextResponse.json({ ok: true });
}
