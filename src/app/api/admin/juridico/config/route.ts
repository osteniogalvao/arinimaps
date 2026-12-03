import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { CATEGORIA_IDS, type CategoriaId } from "@/lib/juridico-setor";

/** Configurações do Jurídico feitas pela própria equipe: antecedência do aviso e listas de documentos por tipo. */
export async function PATCH(request: Request) {
  const a = await ator();
  if (!temSetor(a, "juridico", "diretoria")) return NextResponse.json({ error: "Só o Jurídico ajusta." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const admin = supabaseAdmin();
  if (b.aviso_dias !== undefined) {
    const n = Math.round(Number(b.aviso_dias));
    if (!(n >= 1 && n <= 365)) return NextResponse.json({ error: "Antecedência entre 1 e 365 dias." }, { status: 400 });
    await admin.from("settings").upsert({ chave: "juridico_aviso_exclusividade_dias", valor: n, updated_at: new Date().toISOString() });
  }
  if (b.tipo !== undefined) {
    if (!CATEGORIA_IDS.includes(b.tipo as CategoriaId)) return NextResponse.json({ error: "Tipo inválido." }, { status: 400 });
    const itens = (Array.isArray(b.itens) ? b.itens : []).map((x: unknown) => String(x).trim().slice(0, 120)).filter(Boolean).slice(0, 40);
    const { error } = await admin.from("juridico_checklist_modelos").upsert({ tipo: b.tipo, itens, updated_at: new Date().toISOString(), updated_by: a!.userId });
    if (error) return NextResponse.json({ error: "Não foi possível salvar. A migration 0188 já foi rodada?" }, { status: 400 });
  }
  await logAudit({ user_id: a!.userId, acao: "juridico_configuracao", entidade: "settings", dados_depois: b });
  return NextResponse.json({ ok: true });
}
