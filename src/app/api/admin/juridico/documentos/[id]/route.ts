import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { STATUS_DOC_LABEL, blocosValidos } from "@/lib/juridico-editor";
import { CONGELADOS, lerDocumento, podeAcompanhar, podeRedigir, travadoPorOutro } from "@/lib/juridico-editor-servidor";

/**
 * Documento do editor. PATCH aceita, em combinação:
 * - { bloquear: true } / { liberar: true }: trava de edição (uma pessoa por vez; renova a cada minuto);
 * - { blocos, campos, titulo }: salvar (só quem está com a trava);
 * - { status }, { com_quem }, { parecer }: andamento (análise de minuta: "com quem está a bola" e rodadas).
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeAcompanhar(a)) return NextResponse.json({ error: "Sem acesso ao Jurídico." }, { status: 403 });
  const d = await lerDocumento(id);
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  const b = await request.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const agora = new Date().toISOString();
  const redige = podeRedigir(a);
  const congelado = CONGELADOS.includes(d.status);
  const mudar: Record<string, unknown> = {};

  if (b.liberar === true) {
    if (d.editando_por === a!.userId) await admin.from("juridico_documentos").update({ editando_por: null, editando_em: null }).eq("id", id);
    return NextResponse.json({ ok: true });
  }

  const salvando = b.blocos !== undefined || b.campos !== undefined || b.titulo !== undefined;
  if (b.bloquear === true || salvando) {
    if (!redige) return NextResponse.json({ error: "Só o Jurídico e a Diretoria editam direto. Use a sugestão." }, { status: 403 });
    if (congelado) return NextResponse.json({ error: "O documento foi enviado para assinatura e não muda mais." }, { status: 409 });
    if (travadoPorOutro(d, a!.userId)) {
      const { data: p } = await admin.from("profiles").select("nome").eq("user_id", d.editando_por!).maybeSingle();
      return NextResponse.json({ error: `${p?.nome || "Outra pessoa"} está editando agora. Você pode comentar e sugerir.`, travado: true }, { status: 409 });
    }
    mudar.editando_por = a!.userId; mudar.editando_em = agora;
  }
  if (b.blocos !== undefined) {
    const blocos = blocosValidos(b.blocos);
    if (!blocos) return NextResponse.json({ error: "Conteúdo inválido." }, { status: 400 });
    mudar.blocos = blocos;
  }
  if (b.campos !== undefined) {
    if (!b.campos || typeof b.campos !== "object" || Array.isArray(b.campos)) return NextResponse.json({ error: "Campos inválidos." }, { status: 400 });
    const campos: Record<string, string> = {};
    for (const [k, v] of Object.entries(b.campos as Record<string, unknown>).slice(0, 100))
      if (/^[A-Za-z0-9_.]{1,60}$/.test(k) && typeof v === "string" && v.trim()) campos[k] = v.trim().slice(0, 2000);
    mudar.campos = campos;
  }
  if (b.titulo !== undefined) {
    const t = String(b.titulo).trim();
    if (t.length < 3) return NextResponse.json({ error: "Dê um título ao documento." }, { status: 400 });
    mudar.titulo = t.slice(0, 200);
  }
  if (b.parecer !== undefined) {
    if (!redige) return NextResponse.json({ error: "Só o Jurídico escreve o parecer." }, { status: 403 });
    mudar.parecer = String(b.parecer ?? "").slice(0, 20_000) || null;
  }
  let notaVersao: string | null = null;
  if (b.com_quem !== undefined) {
    if (!redige) return NextResponse.json({ error: "Só o Jurídico muda o andamento." }, { status: 403 });
    if (!["arini", "outra_parte"].includes(b.com_quem)) return NextResponse.json({ error: "Valor inválido." }, { status: 400 });
    if (b.com_quem !== d.com_quem) {
      mudar.com_quem = b.com_quem;
      if (b.com_quem === "outra_parte") notaVersao = `Rodada ${d.rodada} devolvida à outra parte`;
      else { mudar.rodada = d.rodada + 1; notaVersao = `Rodada ${d.rodada + 1}: resposta da outra parte recebida`; }
    }
  }
  if (b.status !== undefined) {
    if (!redige) return NextResponse.json({ error: "Só o Jurídico muda a situação." }, { status: 403 });
    if (!["rascunho", "em_revisao", "aprovado", "cancelado"].includes(b.status)) return NextResponse.json({ error: "Para enviar para assinatura, use o botão Enviar para assinar." }, { status: 400 });
    if (congelado && b.status !== "cancelado") return NextResponse.json({ error: "Documento já enviado para assinatura." }, { status: 409 });
    if (b.status !== d.status) { mudar.status = b.status; if (b.status === "aprovado") notaVersao = "Aprovado pelo Jurídico"; }
  }
  if (!Object.keys(mudar).length) return NextResponse.json({ ok: true });
  mudar.atualizado_por = a!.userId;
  const { error } = await admin.from("juridico_documentos").update(mudar).eq("id", id);
  if (error) return NextResponse.json({ error: "Não foi possível salvar." }, { status: 500 });
  if (notaVersao) {
    const atual = await lerDocumento(id);
    const { data: ult } = await admin.from("juridico_documento_versoes").select("numero").eq("documento_id", id).order("numero", { ascending: false }).limit(1).maybeSingle();
    await admin.from("juridico_documento_versoes").insert({ documento_id: id, numero: (ult?.numero ?? 0) + 1, blocos: atual!.blocos, campos: atual!.campos, nota: notaVersao, por: a!.userId });
  }
  if (mudar.status) await logAudit({ user_id: a!.userId, acao: "juridico_documento_status", entidade: "juridico_documentos", entidade_id: id, dados_antes: { status: d.status }, dados_depois: { status: mudar.status, rotulo: STATUS_DOC_LABEL[mudar.status as string] } });
  return NextResponse.json({ ok: true, editando_em: mudar.editando_em ?? null });
}

export async function DELETE(_: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico apaga documentos." }, { status: 403 });
  const d = await lerDocumento(id);
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  if (["enviado_assinatura", "assinado"].includes(d.status)) return NextResponse.json({ error: "Documento em assinatura ou assinado não pode ser apagado." }, { status: 409 });
  await supabaseAdmin().from("juridico_documentos").update({ apagado_em: new Date().toISOString(), atualizado_por: a!.userId }).eq("id", id);
  await logAudit({ user_id: a!.userId, acao: "juridico_documento_apagado", entidade: "juridico_documentos", entidade_id: id, dados_antes: { titulo: d.titulo } });
  return NextResponse.json({ ok: true });
}
