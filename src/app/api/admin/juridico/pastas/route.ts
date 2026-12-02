import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";

/**
 * Árvore de pastas do Jurídico (Setor 02 §4): criar, renomear, mudar cor,
 * mover (arrastar e soltar), apagar para a lixeira e restaurar.
 */
async function juridico() {
  const a = await ator();
  return temSetor(a, "juridico", "diretoria") ? a! : null;
}
const CORES = ["verde", "ouro", "azul", "vermelho", "cinza"];

/** Pasta e todas as subpastas (para lixeira e para impedir mover para dentro de si). */
async function descendentes(id: string): Promise<string[]> {
  const { data } = await supabaseAdmin().from("juridico_pastas").select("id, parent_id");
  const filhos = new Map<string, string[]>();
  for (const p of data ?? []) if (p.parent_id) filhos.set(p.parent_id, [...(filhos.get(p.parent_id) ?? []), p.id]);
  const out: string[] = []; const fila = [id];
  while (fila.length) { const x = fila.pop()!; out.push(x); fila.push(...(filhos.get(x) ?? [])); }
  return out;
}

export async function POST(request: Request) {
  const a = await juridico();
  if (!a) return NextResponse.json({ error: "Só o Jurídico organiza as pastas." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const nome = String(b.nome ?? "").trim().slice(0, 80);
  if (!nome) return NextResponse.json({ error: "Dê um nome à pasta." }, { status: 400 });
  const { data, error } = await supabaseAdmin().from("juridico_pastas")
    .insert({ nome, parent_id: b.parent_id || null, criado_por: a.userId }).select("id").single();
  if (error) return NextResponse.json({ error: "Não foi possível criar. A migration 0188 já foi rodada?" }, { status: 400 });
  return NextResponse.json({ ok: true, id: data.id });
}

export async function PATCH(request: Request) {
  const a = await juridico();
  if (!a) return NextResponse.json({ error: "Só o Jurídico organiza as pastas." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const id = String(b.id ?? "");
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("juridico_pastas").select("*").eq("id", id).maybeSingle();
  if (!p) return NextResponse.json({ error: "Pasta não encontrada." }, { status: 404 });
  if (b.restaurar === true) {
    const ids = await descendentes(id);
    await admin.from("juridico_pastas").update({ apagado_em: null }).in("id", ids);
    return NextResponse.json({ ok: true });
  }
  const muda: Record<string, unknown> = {};
  if (typeof b.nome === "string" && b.nome.trim()) muda.nome = b.nome.trim().slice(0, 80);
  if (b.cor !== undefined) muda.cor = CORES.includes(String(b.cor)) ? b.cor : null;
  if (b.parent_id !== undefined) {
    const destino = b.parent_id || null;
    if (destino && (await descendentes(id)).includes(destino)) return NextResponse.json({ error: "Não dá para mover a pasta para dentro dela mesma." }, { status: 400 });
    muda.parent_id = destino;
  }
  if (b.duplicar === true) {
    const { error } = await admin.from("juridico_pastas").insert({ nome: `${p.nome} (cópia)`, parent_id: p.parent_id, cor: p.cor, criado_por: a.userId });
    return error ? NextResponse.json({ error: "Não foi possível duplicar." }, { status: 400 }) : NextResponse.json({ ok: true });
  }
  if (!Object.keys(muda).length) return NextResponse.json({ ok: true });
  await admin.from("juridico_pastas").update(muda).eq("id", id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const a = await juridico();
  if (!a) return NextResponse.json({ error: "Só o Jurídico organiza as pastas." }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const ids = await descendentes(id);
  const admin = supabaseAdmin();
  await admin.from("juridico_pastas").update({ apagado_em: new Date().toISOString() }).in("id", ids).is("apagado_em", null);
  await logAudit({ user_id: a.userId, acao: "juridico_pasta_lixeira", entidade: "juridico_pastas", entidade_id: id });
  return NextResponse.json({ ok: true });
}
