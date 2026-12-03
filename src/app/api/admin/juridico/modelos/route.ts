import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { CATEGORIA_IDS, type CategoriaId } from "@/lib/juridico-setor";
import { blocosValidos, novoId } from "@/lib/juridico-editor";
import { lerDocumento, podeRedigir } from "@/lib/juridico-editor-servidor";

/**
 * Modelos de documento editáveis pela equipe (sem ajuda técnica).
 * POST { nome, tipo?, descricao?, documento_id? } cria (vazio ou a partir de um documento);
 * PATCH { id, nome?, tipo?, descricao?, blocos?, ativo? }; DELETE ?id= desativa.
 */
const tipoOk = (t: unknown) => (typeof t === "string" && CATEGORIA_IDS.includes(t as CategoriaId) ? t : null);

export async function POST(request: Request) {
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico e a Diretoria cuidam dos modelos." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const nome = String(b.nome ?? "").trim().slice(0, 160);
  if (nome.length < 3) return NextResponse.json({ error: "Dê um nome ao modelo." }, { status: 400 });
  let blocos = [{ id: novoId(), titulo: "", texto: "" }];
  if (typeof b.documento_id === "string") {
    const d = await lerDocumento(b.documento_id);
    if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
    blocos = d.blocos;
  }
  const { data, error } = await supabaseAdmin().from("juridico_modelos").insert({
    nome, tipo: tipoOk(b.tipo), descricao: String(b.descricao ?? "").trim().slice(0, 500) || null, blocos, criado_por: a!.userId, atualizado_por: a!.userId,
  }).select("id").single();
  if (error) return NextResponse.json({ error: "Não foi possível criar o modelo." }, { status: 500 });
  await logAudit({ user_id: a!.userId, acao: "juridico_modelo_criado", entidade: "juridico_modelos", entidade_id: data.id, dados_depois: { nome } });
  return NextResponse.json({ ok: true, id: data.id });
}

export async function PATCH(request: Request) {
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico e a Diretoria cuidam dos modelos." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const mudar: Record<string, unknown> = { atualizado_por: a!.userId, updated_at: new Date().toISOString() };
  if (b.nome !== undefined) { const n = String(b.nome).trim(); if (n.length < 3) return NextResponse.json({ error: "Nome curto demais." }, { status: 400 }); mudar.nome = n.slice(0, 160); }
  if (b.tipo !== undefined) mudar.tipo = tipoOk(b.tipo);
  if (b.descricao !== undefined) mudar.descricao = String(b.descricao ?? "").trim().slice(0, 500) || null;
  if (b.ativo !== undefined) mudar.ativo = b.ativo === true;
  if (b.blocos !== undefined) { const bl = blocosValidos(b.blocos); if (!bl) return NextResponse.json({ error: "Conteúdo inválido." }, { status: 400 }); mudar.blocos = bl; }
  const { error } = await supabaseAdmin().from("juridico_modelos").update(mudar).eq("id", String(b.id ?? ""));
  if (error) return NextResponse.json({ error: "Não foi possível salvar." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  await supabaseAdmin().from("juridico_modelos").update({ ativo: false, atualizado_por: a!.userId }).eq("id", id);
  return NextResponse.json({ ok: true });
}
