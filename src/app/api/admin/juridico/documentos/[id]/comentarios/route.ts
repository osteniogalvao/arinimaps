import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { notificar } from "@/lib/notificacoes";
import { lerDocumento, podeAcompanhar } from "@/lib/juridico-editor-servidor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Comentários por cláusula: POST { bloco_id?, texto, parent_id?, avisar?: userId[] }; PATCH { id, resolvido }. */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]/comentarios">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeAcompanhar(a)) return NextResponse.json({ error: "Sem acesso ao Jurídico." }, { status: 403 });
  const d = await lerDocumento(id);
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  const b = await request.json().catch(() => ({}));
  const texto = String(b.texto ?? "").trim().slice(0, 4000);
  if (texto.length < 2) return NextResponse.json({ error: "Escreva o comentário." }, { status: 400 });
  const blocoId = typeof b.bloco_id === "string" && d.blocos.some((x) => x.id === b.bloco_id) ? b.bloco_id : null;
  const parentId = typeof b.parent_id === "string" && UUID.test(b.parent_id) ? b.parent_id : null;
  const admin = supabaseAdmin();
  const { error } = await admin.from("juridico_comentarios").insert({ documento_id: id, bloco_id: blocoId, parent_id: parentId, texto, por: a!.userId });
  if (error) return NextResponse.json({ error: "Não foi possível comentar." }, { status: 500 });
  const avisar = new Set<string>((Array.isArray(b.avisar) ? b.avisar : []).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 10));
  if (parentId) {
    const { data: pai } = await admin.from("juridico_comentarios").select("por").eq("id", parentId).maybeSingle();
    if (pai?.por) avisar.add(pai.por);
  }
  avisar.delete(a!.userId);
  const { data: eu } = await admin.from("profiles").select("nome").eq("user_id", a!.userId).maybeSingle();
  await Promise.all([...avisar].map((u) => notificar(u, "info", `${eu?.nome || "Alguém"} comentou em ${d.codigo}`, texto.slice(0, 180), `/admin/juridico/editor/${id}`)));
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]/comentarios">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeAcompanhar(a)) return NextResponse.json({ error: "Sem acesso ao Jurídico." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  if (typeof b.id !== "string" || !UUID.test(b.id)) return NextResponse.json({ error: "Comentário inválido." }, { status: 400 });
  const resolvido = b.resolvido === true;
  await supabaseAdmin().from("juridico_comentarios").update(resolvido
    ? { resolvido_em: new Date().toISOString(), resolvido_por: a!.userId }
    : { resolvido_em: null, resolvido_por: null }).eq("id", b.id).eq("documento_id", id);
  return NextResponse.json({ ok: true });
}
