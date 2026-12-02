import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { ACEITA, conferirArquivo } from "@/lib/seguranca/arquivos";

/**
 * Lista de documentos por contrato (Setor 02 §17): incluir item, marcar
 * entregue (com data, quem marcou e arquivo), desmarcar e retirar item.
 * POST multipart: { nome } cria item; { item, arquivo } anexa e marca entregue.
 */
async function podeMexer() {
  const a = await ator();
  return temSetor(a, "juridico", "diretoria") ? a! : null;
}

export async function POST(request: Request, ctx: RouteContext<"/api/admin/juridico/contratos/[id]/documentos">) {
  const { id } = await ctx.params;
  const a = await podeMexer();
  if (!a) return NextResponse.json({ error: "Só o Jurídico mexe na lista de documentos." }, { status: 403 });
  const admin = supabaseAdmin();
  const tipo = request.headers.get("content-type") ?? "";
  if (tipo.includes("multipart/form-data")) {
    const form = await request.formData();
    const item = String(form.get("item") ?? "");
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File)) return NextResponse.json({ error: "Envie o arquivo." }, { status: 400 });
    const { data: doc } = await admin.from("contratos_documentos").select("id, nome").eq("id", item).eq("contrato_id", id).maybeSingle();
    if (!doc) return NextResponse.json({ error: "Item não encontrado." }, { status: 404 });
    const conf = await conferirArquivo(arquivo, ACEITA.documento, 25 * 1024 * 1024);
    if (!conf.ok) return NextResponse.json({ error: conf.erro }, { status: 400 });
    const path = `juridico/contratos/${id}/${crypto.randomUUID()}.${conf.arquivo.ext}`;
    const up = await admin.storage.from("docs").upload(path, conf.arquivo.bytes, { contentType: conf.arquivo.contentType });
    if (up.error) return NextResponse.json({ error: up.error.message }, { status: 500 });
    await admin.from("contratos_documentos").update({
      arquivo_path: path, arquivo_nome: arquivo.name.slice(0, 200), entregue: true, entregue_em: new Date().toISOString(), entregue_por: a.userId,
    }).eq("id", doc.id);
    await admin.from("contratos_historico").insert({ contrato_id: id, tipo: "documento", para: "entregue", motivo: doc.nome, por: a.userId });
    await logAudit({ user_id: a.userId, acao: "contrato_documento_anexado", entidade: "contratos_documentos", entidade_id: doc.id, dados_depois: { nome: arquivo.name } });
    return NextResponse.json({ ok: true });
  }
  const b = await request.json().catch(() => ({}));
  const nome = String(b.nome ?? "").trim().slice(0, 120);
  if (nome.length < 2) return NextResponse.json({ error: "Dê um nome ao documento." }, { status: 400 });
  const { count } = await admin.from("contratos_documentos").select("id", { count: "exact", head: true }).eq("contrato_id", id);
  const { error } = await admin.from("contratos_documentos").insert({ contrato_id: id, nome, ordem: (count ?? 0) + 1 });
  if (error) return NextResponse.json({ error: "Não foi possível incluir." }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/juridico/contratos/[id]/documentos">) {
  const { id } = await ctx.params;
  const a = await podeMexer();
  if (!a) return NextResponse.json({ error: "Só o Jurídico marca documentos." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const { data: doc } = await admin.from("contratos_documentos").select("id, nome, entregue").eq("id", String(b.item ?? "")).eq("contrato_id", id).maybeSingle();
  if (!doc) return NextResponse.json({ error: "Item não encontrado." }, { status: 404 });
  const entregue = b.entregue === true;
  await admin.from("contratos_documentos").update(entregue
    ? { entregue: true, entregue_em: new Date().toISOString(), entregue_por: a.userId }
    : { entregue: false, entregue_em: null, entregue_por: null }).eq("id", doc.id);
  if (entregue !== doc.entregue)
    await admin.from("contratos_historico").insert({ contrato_id: id, tipo: "documento", para: entregue ? "entregue" : "pendente", motivo: doc.nome, por: a.userId });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/admin/juridico/contratos/[id]/documentos">) {
  const { id } = await ctx.params;
  const a = await podeMexer();
  if (!a) return NextResponse.json({ error: "Só o Jurídico retira itens." }, { status: 403 });
  const item = new URL(request.url).searchParams.get("item") ?? "";
  const admin = supabaseAdmin();
  const { data: doc } = await admin.from("contratos_documentos").select("id, nome").eq("id", item).eq("contrato_id", id).maybeSingle();
  if (!doc) return NextResponse.json({ error: "Item não encontrado." }, { status: 404 });
  await admin.from("contratos_documentos").delete().eq("id", doc.id);
  await admin.from("contratos_historico").insert({ contrato_id: id, tipo: "documento", para: "retirado", motivo: doc.nome, por: a.userId });
  return NextResponse.json({ ok: true });
}
