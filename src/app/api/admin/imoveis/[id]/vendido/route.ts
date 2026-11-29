import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { ator, temSetor } from "@/lib/authz";

/**
 * Marcar o imóvel como vendido com o valor REAL da venda (áudio do Carlos, 28/11/2026 22h21):
 * "o valor pedido é um, o valor vendido é outro". O valor fica na tabela de vendas (interna)
 * e alimenta a avaliação da região; o site público continua sem mostrar valor (lib/vendidos).
 * Sem oportunidade aberta, cria uma de venda direta para o registro.
 */
const FINAIS = ["vendido", "historico", "reprovado"];

export async function POST(request: Request, ctx: RouteContext<"/api/admin/imoveis/[id]/vendido">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!a) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });
  if (a.role !== "admin_central" && !temSetor(a, "operacoes", "comercial"))
    return NextResponse.json({ error: "Só a diretoria, Operações ou o Comercial marcam a venda." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { valor?: unknown; data?: unknown; comprador?: unknown; observacao?: unknown } | null;
  const valor = Number(String(body?.valor ?? "").replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(valor) || valor <= 0 || valor > 1e12) return NextResponse.json({ error: "Informe o valor real da venda." }, { status: 400 });
  const data = typeof body?.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.data) ? body.data : null;
  if (data && (data > new Date().toISOString().slice(0, 10) || data < "2000-01-01"))
    return NextResponse.json({ error: "Confira a data da venda." }, { status: 400 });
  const comprador = typeof body?.comprador === "string" ? body.comprador.trim().slice(0, 200) : "";
  const observacao = typeof body?.observacao === "string" ? body.observacao.trim().slice(0, 1000) : "";

  const admin = supabaseAdmin();
  const { data: im } = await admin.from("properties").select("id, codigo, status, valor").eq("id", id).maybeSingle();
  if (!im) return NextResponse.json({ error: "Imóvel não encontrado." }, { status: 404 });
  if (FINAIS.includes(im.status)) return NextResponse.json({ error: "Este imóvel já está fora de venda." }, { status: 409 });
  const { data: jaVendido } = await admin.from("sales").select("id").eq("property_id", id).limit(1);
  if (jaVendido?.length) return NextResponse.json({ error: "Já há venda registrada para este imóvel." }, { status: 409 });

  const { data: abertas } = await admin.from("opportunities").select("id, etapa").eq("property_id", id)
    .not("etapa", "in", "(fechado,perdido)").order("updated_at", { ascending: false }).limit(1);
  let opp = abertas?.[0]?.id as string | undefined;
  if (!opp) {
    const { data: nova, error } = await admin.from("opportunities")
      .insert({ property_id: id, responsavel_tipo: "arini", qualificacao: { origem: "venda_direta", comprador: comprador || null } })
      .select("id").single();
    if (error || !nova) return NextResponse.json({ error: "Não foi possível abrir o registro da venda." }, { status: 500 });
    opp = nova.id as string;
  }
  const participantes = comprador ? { comprador } : {};
  const { data: venda, error } = await admin.rpc("fn_registrar_venda_resumo", {
    p_opportunity_id: opp, p_valor: valor, p_data: data, p_participantes: participantes, p_percentual: null, p_regra: null,
  });
  let saleId = (venda as { sale_id?: string } | null)?.sale_id ?? null;
  let semComissao = false;
  if (error) {
    // Contrato ainda sem a autorização conferida: registra a venda e o valor mesmo assim,
    // sem gerar comissão automática (o financeiro confere à parte).
    if (!/autoriza|captador|contrato/i.test(error.message)) return NextResponse.json({ error: error.message }, { status: 400 });
    const { data: s, error: e2 } = await admin.from("sales")
      .insert({ opportunity_id: opp, property_id: id, valor_final: valor, data_venda: data ?? undefined, participantes })
      .select("id").single();
    if (e2 || !s) return NextResponse.json({ error: "Não foi possível registrar a venda." }, { status: 500 });
    saleId = s.id as string;
    semComissao = true;
    await admin.from("opportunities").update({ etapa: "fechado" }).eq("id", opp);
  }
  // Tira o anúncio do ar em qualquer etapa (aprovado, publicado, em negociação, suspenso...).
  await admin.from("properties").update({ status: "vendido" }).eq("id", id).neq("status", "vendido");
  await admin.from("opportunity_events").insert({
    opportunity_id: opp, tipo: "anotacao", autor: a.userId,
    descricao: `Venda marcada pelo imóvel · R$ ${valor.toLocaleString("pt-BR")}${im.valor ? ` (pedido R$ ${Number(im.valor).toLocaleString("pt-BR")})` : ""}${observacao ? " · " + observacao : ""}${semComissao ? " · sem comissão automática" : ""}`,
  });
  await logAudit({ user_id: a.userId, acao: "venda_registrada", entidade: "sales", entidade_id: saleId ?? undefined, opportunity_id: opp, property_id: id,
    dados_antes: { status: im.status, valor_pedido: im.valor }, dados_depois: { valor, data, comprador: comprador || null, sem_comissao: semComissao } });
  return NextResponse.json({ ok: true, sem_comissao: semComissao });
}
