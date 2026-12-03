import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { ator, temSetor } from "@/lib/authz";
import { conferirOrigem, respostaOrigemNegada } from "@/lib/seguranca/origem";
import { registrarEventoImovel } from "@/lib/imovel/eventos";
import { CAMPOS_REVISAO, CAMPOS_REVISAO_CARACTERISTICAS, validarDadosRevisao } from "@/lib/imovel/revisao";

/**
 * Diretoria edita o anúncio direto, em qualquer fase, inclusive publicado
 * (áudio do Carlos, 03/12/2026 08h12: "a diretoria tinha que ter acesso e
 * conseguir editar"). Os outros setores continuam pelo fluxo de alteração
 * (proposta → Operações aprova). Vale na hora e fica na auditoria com o antes
 * e o depois.
 *
 *   POST { titulo?, descricao?, valor?, area_declarada?, condicoes_venda?, aceita_permuta?, aceita_financiamento?, tour_virtual_url? }
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, ctx: RouteContext<"/api/admin/imoveis/[id]/editar">) {
  const origem = conferirOrigem(request);
  if (!origem.ok) return respostaOrigemNegada(origem.motivo);
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Imóvel inválido." }, { status: 400 });
  const a = await ator();
  if (!a) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });
  if (a.somenteLeitura || !(a.role === "admin_central" || temSetor(a, "diretoria"))) {
    return NextResponse.json({ error: "Só a Diretoria edita o anúncio direto. Os outros setores enviam a alteração para Operações." }, { status: 403 });
  }
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  const v = validarDadosRevisao(b);
  if (!v.ok) return NextResponse.json({ error: v.erro }, { status: 400 });

  const admin = supabaseAdmin();
  const { data: p } = await admin.from("properties")
    .select("id, codigo, status, titulo, descricao, valor, area_declarada, condicoes_venda, aceita_permuta, aceita_financiamento, caracteristicas")
    .eq("id", id).maybeSingle();
  if (!p) return NextResponse.json({ error: "Imóvel não encontrado." }, { status: 404 });

  const mud: Record<string, unknown> = {};
  const antes: Record<string, unknown> = {};
  const atual = p as unknown as Record<string, unknown>;
  for (const c of CAMPOS_REVISAO) {
    if (!(c in v.dados)) continue;
    const novo = (v.dados as Record<string, unknown>)[c] ?? null;
    const velho = atual[c] == null ? null : c === "valor" || c === "area_declarada" ? Number(atual[c]) : atual[c];
    if (JSON.stringify(novo) !== JSON.stringify(velho)) { mud[c] = novo; antes[c] = velho; }
  }
  const carac = { ...((p.caracteristicas ?? {}) as Record<string, unknown>) };
  let mudouCarac = false;
  for (const c of CAMPOS_REVISAO_CARACTERISTICAS) {
    if (!(c in v.dados)) continue;
    const novo = (v.dados as Record<string, unknown>)[c] ?? null;
    if (JSON.stringify(novo) !== JSON.stringify(carac[c] ?? null)) { antes[c] = carac[c] ?? null; carac[c] = novo; mudouCarac = true; }
  }
  if (mudouCarac) mud.caracteristicas = carac;
  if (!Object.keys(mud).length) return NextResponse.json({ ok: true, alterados: [] });

  const { error } = await admin.from("properties").update(mud).eq("id", id);
  if (error) return NextResponse.json({ error: `Não foi possível salvar: ${error.message}` }, { status: 500 });
  const alterados = Object.keys(antes);
  await logAudit({
    user_id: a.userId, acao: "imovel_editado_diretoria", entidade: "properties", entidade_id: id, property_id: id,
    dados_antes: { status: p.status, ...antes }, dados_depois: Object.fromEntries(alterados.map((c) => [c, c in mud ? mud[c] : carac[c]])),
  });
  void registrarEventoImovel({ propertyId: id, tipo: "revisao", userId: a.userId, partnerId: null, request, detalhe: { acao: "editado_diretoria", campos: alterados } });
  return NextResponse.json({ ok: true, alterados });
}
