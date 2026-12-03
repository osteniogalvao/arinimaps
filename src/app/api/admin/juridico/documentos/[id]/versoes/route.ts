import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { CONGELADOS, lerDocumento, podeRedigir, travadoPorOutro } from "@/lib/juridico-editor-servidor";

/**
 * Versões do documento. POST { nota } guarda a versão atual;
 * POST { restaurar: numero } volta o texto para aquela versão (a atual vira versão antes).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]/versoes">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico guarda versões." }, { status: 403 });
  const d = await lerDocumento(id);
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  const b = await request.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const { data: ult } = await admin.from("juridico_documento_versoes").select("numero").eq("documento_id", id).order("numero", { ascending: false }).limit(1).maybeSingle();
  let numero = (ult?.numero ?? 0) + 1;

  if (b.restaurar !== undefined) {
    if (CONGELADOS.includes(d.status)) return NextResponse.json({ error: "Documento enviado para assinatura não muda mais." }, { status: 409 });
    if (travadoPorOutro(d, a!.userId)) return NextResponse.json({ error: "Outra pessoa está editando agora." }, { status: 409 });
    const { data: v } = await admin.from("juridico_documento_versoes").select("numero, blocos, campos").eq("documento_id", id).eq("numero", Number(b.restaurar)).maybeSingle();
    if (!v) return NextResponse.json({ error: "Versão não encontrada." }, { status: 404 });
    await admin.from("juridico_documento_versoes").insert({ documento_id: id, numero: numero++, blocos: d.blocos, campos: d.campos, nota: `Antes de voltar para a versão ${v.numero}`, por: a!.userId });
    await admin.from("juridico_documentos").update({ blocos: v.blocos, campos: v.campos, atualizado_por: a!.userId }).eq("id", id);
    await admin.from("juridico_documento_versoes").insert({ documento_id: id, numero, blocos: v.blocos, campos: v.campos, nota: `Voltou para a versão ${v.numero}`, por: a!.userId });
    return NextResponse.json({ ok: true });
  }
  const nota = String(b.nota ?? "").trim().slice(0, 300) || null;
  const { error } = await admin.from("juridico_documento_versoes").insert({ documento_id: id, numero, blocos: d.blocos, campos: d.campos, nota, por: a!.userId });
  if (error) return NextResponse.json({ error: "Não foi possível guardar a versão." }, { status: 500 });
  return NextResponse.json({ ok: true, numero });
}
