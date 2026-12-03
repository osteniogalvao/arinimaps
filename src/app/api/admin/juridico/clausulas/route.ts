import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { podeRedigir } from "@/lib/juridico-editor-servidor";

/**
 * Biblioteca de cláusulas: POST { titulo, texto, tags? }; PATCH { id, titulo?, texto?, tags?, ativo?, usada? };
 * DELETE ?id= tira da biblioteca. "usada: true" só soma o contador (qualquer um do Jurídico).
 */
const tags = (v: unknown) => (Array.isArray(v) ? v : String(v ?? "").split(","))
  .map((t) => String(t).trim().toLowerCase().slice(0, 30)).filter(Boolean).slice(0, 10);

export async function POST(request: Request) {
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico e a Diretoria cuidam da biblioteca." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const titulo = String(b.titulo ?? "").trim().slice(0, 200), texto = String(b.texto ?? "").trim().slice(0, 20_000);
  if (titulo.length < 2 || texto.length < 5) return NextResponse.json({ error: "Preencha o título e o texto da cláusula." }, { status: 400 });
  const { data, error } = await supabaseAdmin().from("juridico_clausulas").insert({ titulo, texto, tags: tags(b.tags), criado_por: a!.userId }).select("id").single();
  if (error) return NextResponse.json({ error: "Não foi possível salvar." }, { status: 500 });
  return NextResponse.json({ ok: true, id: data.id });
}

export async function PATCH(request: Request) {
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const id = String(b.id ?? "");
  if (b.usada === true) {
    const { data } = await admin.from("juridico_clausulas").select("usos").eq("id", id).maybeSingle();
    if (data) await admin.from("juridico_clausulas").update({ usos: data.usos + 1 }).eq("id", id);
    return NextResponse.json({ ok: true });
  }
  const mudar: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (b.titulo !== undefined) mudar.titulo = String(b.titulo).trim().slice(0, 200);
  if (b.texto !== undefined) mudar.texto = String(b.texto).trim().slice(0, 20_000);
  if (b.tags !== undefined) mudar.tags = tags(b.tags);
  if (b.ativo !== undefined) mudar.ativo = b.ativo === true;
  const { error } = await admin.from("juridico_clausulas").update(mudar).eq("id", id);
  if (error) return NextResponse.json({ error: "Não foi possível salvar." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
  await supabaseAdmin().from("juridico_clausulas").update({ ativo: false }).eq("id", new URL(request.url).searchParams.get("id") ?? "");
  return NextResponse.json({ ok: true });
}
