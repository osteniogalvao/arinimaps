import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { notificar } from "@/lib/notificacoes";
import {
  COM_ITBI, ETAPA_IDS, ETAPA_LABEL, ETAPAS_COM_TRAVA, ETAPAS_SO_JURIDICO, ITBI_LABEL, ordemEtapa, statusDaEtapa,
  type CategoriaId, type EtapaId, type ItbiId,
} from "@/lib/juridico-setor";

const ITBIS = Object.keys(ITBI_LABEL);
const SITUACOES = ["arini_redige", "advogados", "conferencia"];

/**
 * Contrato do Jurídico (Setor 02 §7 e §17): mover entre etapas com trava de
 * checklist e motivo ao voltar, ITBI, situação do contrato, advogados das
 * partes, aviso de vencimento e renovação da exclusividade. Tudo vai para
 * o histórico (quem, de onde para onde, quando e por quê).
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/juridico/contratos/[id]">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!temSetor(a, "juridico", "diretoria", "comercial", "operacoes")) return NextResponse.json({ error: "Restrito à equipe." }, { status: 403 });
  const juridico = temSetor(a, "juridico", "diretoria");
  const b = await request.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const { data: c } = await admin.from("contratos_gerais").select("*").eq("id", id).maybeSingle();
  if (!c) return NextResponse.json({ error: "Contrato não encontrado." }, { status: 404 });
  const motivo = typeof b.motivo === "string" ? b.motivo.trim().slice(0, 1000) : "";
  const agora = new Date().toISOString();
  const hist: Record<string, unknown>[] = [];
  const muda: Record<string, unknown> = {};

  if (b.etapa !== undefined) {
    const para = String(b.etapa) as EtapaId;
    if (!ETAPA_IDS.includes(para)) return NextResponse.json({ error: "Etapa inválida." }, { status: 400 });
    if (para !== c.etapa) {
      if (!juridico && (para !== "entrada" || c.etapa !== "entrada"))
        return NextResponse.json({ error: "Só o Jurídico move o contrato entre as etapas. Você pode enviá-lo para a Entrada." }, { status: 403 });
      if (ETAPAS_SO_JURIDICO.includes(para) && !juridico)
        return NextResponse.json({ error: "Só o Jurídico move para Aprovado ou Ativo." }, { status: 403 });
      const volta = ordemEtapa(para) < ordemEtapa(c.etapa) && para !== "encerrado";
      if ((volta || para === "pendencias") && motivo.length < 5)
        return NextResponse.json({ error: volta ? "Para voltar de etapa, explique o motivo." : "Diga o que falta (motivo da pendência)." }, { status: 400 });
      if (ETAPAS_COM_TRAVA.includes(para)) {
        const { data: docs } = await admin.from("contratos_documentos").select("nome, entregue").eq("contrato_id", id);
        const faltam = (docs ?? []).filter((d) => !d.entregue).map((d) => d.nome);
        if (faltam.length)
          return NextResponse.json({ error: `Não dá para mover para ${ETAPA_LABEL[para]}: faltam ${faltam.length} documento(s): ${faltam.slice(0, 5).join(", ")}${faltam.length > 5 ? "…" : ""}.` }, { status: 409 });
      }
      muda.etapa = para; muda.etapa_em = agora; muda.status = statusDaEtapa(para);
      if (para === "ativo" && !c.assinado_em) muda.assinado_em = agora.slice(0, 10);
      hist.push({ tipo: "etapa", de: c.etapa, para, motivo: motivo || null });
    }
  }

  if (b.itbi_status !== undefined) {
    if (!juridico) return NextResponse.json({ error: "Só o Jurídico altera o ITBI." }, { status: 403 });
    if (!COM_ITBI.includes(c.tipo as CategoriaId)) return NextResponse.json({ error: "ITBI só em contratos de venda e permuta." }, { status: 400 });
    const s = b.itbi_status === null ? null : String(b.itbi_status);
    if (s !== null && !ITBIS.includes(s)) return NextResponse.json({ error: "Situação do ITBI inválida." }, { status: 400 });
    if (s !== c.itbi_status) {
      muda.itbi_status = s;
      hist.push({ tipo: "itbi", de: c.itbi_status, para: s, motivo: s ? ITBI_LABEL[s as ItbiId] : null });
    }
  }

  if (b.situacao !== undefined) {
    if (!juridico) return NextResponse.json({ error: "Só o Jurídico indica a situação do contrato." }, { status: 403 });
    if (b.situacao !== null && !SITUACOES.includes(String(b.situacao))) return NextResponse.json({ error: "Situação inválida." }, { status: 400 });
    muda.situacao = b.situacao;
  }
  if (b.advogados !== undefined) {
    if (!juridico) return NextResponse.json({ error: "Só o Jurídico registra os advogados." }, { status: 403 });
    muda.advogados = String(b.advogados ?? "").trim().slice(0, 1000) || null;
  }
  if (b.aviso_dias !== undefined) {
    if (!juridico) return NextResponse.json({ error: "Só o Jurídico ajusta o aviso." }, { status: 403 });
    const n = b.aviso_dias === null || b.aviso_dias === "" ? null : Math.round(Number(b.aviso_dias));
    if (n !== null && !(n >= 1 && n <= 365)) return NextResponse.json({ error: "Aviso entre 1 e 365 dias." }, { status: 400 });
    muda.aviso_dias = n;
  }
  if (b.renovar_ate !== undefined) {
    if (!juridico) return NextResponse.json({ error: "Só o Jurídico renova o termo." }, { status: 403 });
    const d = String(b.renovar_ate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return NextResponse.json({ error: "Informe a nova data de vencimento." }, { status: 400 });
    muda.validade = d;
    hist.push({ tipo: "renovacao", de: c.validade, para: d, motivo: motivo || null });
  }
  if (b.responsavel !== undefined) {
    if (!juridico) return NextResponse.json({ error: "Só o Jurídico define o responsável." }, { status: 403 });
    muda.responsavel = b.responsavel || null;
  }

  if (!Object.keys(muda).length) return NextResponse.json({ ok: true });
  const { error } = await admin.from("contratos_gerais").update(muda).eq("id", id);
  if (error) return NextResponse.json({ error: "Não foi possível salvar. A migration 0188 já foi rodada?" }, { status: 400 });
  if (hist.length) await admin.from("contratos_historico").insert(hist.map((h) => ({ ...h, contrato_id: id, por: a!.userId })));
  await logAudit({ user_id: a!.userId, acao: "contrato_juridico_alterado", entidade: "contratos_gerais", entidade_id: id, dados_antes: c, dados_depois: muda });

  // avisa quem acompanha (responsável e quem cadastrou) a cada mudança de etapa
  if (muda.etapa) {
    const para = muda.etapa as EtapaId;
    const avisar = new Set([c.responsavel, c.criado_por].filter((u): u is string => !!u && u !== a!.userId));
    for (const u of avisar) await notificar(u, para === "pendencias" ? "atencao" : "info", `Contrato ${c.codigo}: ${ETAPA_LABEL[para]}`, motivo || null, `/admin/juridico/contratos/${id}`);
    // ao ficar Ativo, avisa Financeiro e Diretoria (Setor 02 §7)
    if (para === "ativo") {
      const { data: equipe } = await admin.from("profiles").select("user_id, role, setores").in("role", ["admin_central", "analista_arini"]).eq("ativo", true);
      for (const p of equipe ?? []) {
        if (p.user_id === a!.userId || avisar.has(p.user_id)) continue;
        if (p.role === "admin_central" || (p.setores ?? []).includes("financeiro") || (p.setores ?? []).includes("diretoria"))
          await notificar(p.user_id, "info", `Contrato ${c.codigo} ativo`, c.partes, `/admin/juridico/contratos/${id}`, `contrato_ativo:${id}`);
      }
    }
  }
  return NextResponse.json({ ok: true });
}
