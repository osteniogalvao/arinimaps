import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { temSetor, type Ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { atorAtendimento, papelAtendimento, SETORES_ATENDIMENTO } from "@/lib/atendimento";
import { lerEmLotes } from "@/lib/supabase/lotes";
import {
  limparPublicoDisparo, limparPublicoSite, noPublico,
  type PublicoDisparo, type StatusCampanha, type TipoCampanha,
} from "@/lib/atendimento-campanhas";

/**
 * Campanhas do atendimento (0182).
 *   GET  → campanhas
 *   POST { acao: "salvar", id?, nome, tipo, mensagem, publico, agendado_para?, limite_dia? }
 *        { acao: "previa", publico }                → quantos contatos entram (e alguns nomes)
 *        { acao: "agendar", id }                    → congela o público e põe na fila (disparo)
 *        { acao: "ativar" | "pausar" | "retomar" | "cancelar" | "remover" | "duplicar", id }
 * Quem cuida: Diretoria, Marketing e quem faz a triagem do atendimento.
 */
const UUID = /^[0-9a-f-]{36}$/i;
const falta0182 = (m?: string) => !!m && /atendimento_campanha|42P01|does not exist/.test(m);
const erro = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const CAMPOS = "id, nome, tipo, mensagem, publico, status, agendado_para, limite_dia, total, enviados, falhas, ultimo_envio_em, criado_por, created_at";

async function podeCuidar(a: Ator & {recepcaoVeAtribuidas?:boolean}) {
  if (a.somenteLeitura) return false;
  if (temSetor(a, "diretoria", "marketing")) return true;
  const papel=await papelAtendimento(a);
  return papel==="administrador" || (papel==="recepcao" && a.recepcaoVeAtribuidas===true);
}

type Contato = { telefone: string; nome: string | null; setor: string | null; perfil_tipo: string | null; etiquetas: string[] | null; ultima_entrada_em: string | null; status: string; etapa?:string|null; origem?:string|null };

async function publicoDe(p: PublicoDisparo) {
  const { data, error } = await lerEmLotes<Contato>((de, ate) => supabaseAdmin().from("atendimento_publico_comercial")
    .select("telefone, nome, setor, perfil_tipo, etiquetas, ultima_entrada_em, status, etapa, origem, fila_caixa_id")
    .not("ultima_entrada_em", "is", null).order("telefone").range(de, ate) as never, { maximo: 20_000 });
  if (error) throw new Error(error.message);
  const agora = Date.now();
  const visiveis = data.filter(c => noPublico(c, p, agora));
  const bloqueados = new Set<string>();
  for (let i = 0; i < visiveis.length; i += 100) {
    const lote = visiveis.slice(i, i + 100).map(c => c.telefone);
    const r = await supabaseAdmin().from("atendimento_bloqueados").select("telefone").in("telefone", lote);
    if (r.error) throw new Error("Falha ao verificar contatos bloqueados.");
    for (const contato of r.data ?? []) bloqueados.add(contato.telefone);
  }
  return visiveis.filter(c => !bloqueados.has(c.telefone));
}

export async function GET() {
  const a = await atorAtendimento();
  if (!a?.ehArini) return erro("Restrito à equipe.", 403);
  const { data, error } = await supabaseAdmin().from("atendimento_campanhas").select(CAMPOS).order("created_at", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: falta0182(error.message) ? "Falta rodar a migration 0182 (Campanhas)." : "Falha ao carregar as campanhas.", campanhas: [] }, { status: falta0182(error.message) ? 200 : 500 });
  return NextResponse.json({ campanhas: data ?? [], pode: await podeCuidar(a) });
}

export async function POST(request: Request) {
  const a = await atorAtendimento();
  if (!a?.ehArini) return erro("Restrito à equipe.", 403);
  if (!(await podeCuidar(a))) return erro("Campanhas ficam com a Diretoria, o Marketing e a recepção do atendimento.", 403);
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const db = supabaseAdmin();
  const id = typeof b.id === "string" && UUID.test(b.id) ? b.id : null;

  if (b.acao === "previa") {
    try {
      const lista = await publicoDe(limparPublicoDisparo(b.publico, SETORES_ATENDIMENTO));
      return NextResponse.json({ total: lista.length, exemplos: lista.slice(0, 8).map((c) => c.nome || "+" + c.telefone) });
    } catch (e) {
      return erro(falta0182(e instanceof Error ? e.message : "") ? "Falta rodar a migration 0182." : "Falha ao calcular o público.", 500);
    }
  }

  const atual = id ? (await db.from("atendimento_campanhas").select(CAMPOS).eq("id", id).maybeSingle()).data as
    { id: string; tipo: TipoCampanha; status: StatusCampanha; publico: unknown; nome: string; mensagem: string; limite_dia: number } | null : null;
  if (id && !atual) return erro("Campanha não encontrada.", 404);
  const mudar = async (status: StatusCampanha, extra: Record<string, unknown> = {}) => {
    const { error } = await db.from("atendimento_campanhas").update({ status, updated_at: new Date().toISOString(), ...extra }).eq("id", id!);
    if (error) return erro("Falha ao salvar.", 500);
    await logAudit({ acao: "campanha_" + status, entidade: "atendimento_campanhas", entidade_id: id, user_id: a.userId });
    return NextResponse.json({ ok: true });
  };

  switch (b.acao) {
    case "salvar": {
      if (atual && !["rascunho", "pausada", "agendada", "ativa"].includes(atual.status)) return erro("Esta campanha já terminou: duplique para fazer outra.");
      const tipo: TipoCampanha = (atual?.tipo ?? (b.tipo === "site" ? "site" : "disparo"));
      const nome = String(b.nome ?? "").trim().slice(0, 80);
      const mensagem = String(b.mensagem ?? "").trim().slice(0, 1000);
      if (nome.length < 2) return erro("Dê um nome à campanha.");
      if (mensagem.length < 2) return erro("Escreva a mensagem.");
      const publico = tipo === "site" ? limparPublicoSite(b.publico) : limparPublicoDisparo(b.publico, SETORES_ATENDIMENTO);
      const quando = typeof b.agendado_para === "string" && b.agendado_para ? new Date(b.agendado_para) : null;
      if (quando && Number.isNaN(quando.getTime())) return erro("Data de envio inválida.");
      const linha: Record<string, unknown> = {
        nome, mensagem, publico, agendado_para: quando?.toISOString() ?? null,
        limite_dia: Math.min(500, Math.max(1, Math.round(Number(b.limite_dia) || 150))), updated_at: new Date().toISOString(),
      };
      // agendada: o público já foi congelado; mudar o filtro não muda quem recebe
      if (atual && atual.status !== "rascunho" && tipo === "disparo") delete linha.publico;
      const r = atual
        ? await db.from("atendimento_campanhas").update(linha).eq("id", atual.id).select("id").single()
        : await db.from("atendimento_campanhas").insert({ ...linha, tipo, criado_por: a.userId }).select("id").single();
      if (r.error) return erro(falta0182(r.error.message) ? "Falta rodar a migration 0182 (Campanhas)." : "Falha ao salvar.", 500);
      await logAudit({ acao: atual ? "campanha_editada" : "campanha_criada", entidade: "atendimento_campanhas", entidade_id: r.data.id, user_id: a.userId });
      return NextResponse.json({ ok: true, id: r.data.id });
    }
    case "agendar": {
      if (!atual || atual.tipo !== "disparo") return erro("Campanha inválida.");
      if (atual.status !== "rascunho") return erro("Esta campanha já foi agendada.");
      let lista: Contato[];
      try { lista = await publicoDe(limparPublicoDisparo(atual.publico, SETORES_ATENDIMENTO)); } catch { return erro("Falha ao calcular o público.", 500); }
      if (!lista.length) return erro("Nenhum contato entra nesse público. Ajuste os filtros.");
      for (let i = 0; i < lista.length; i += 500) {
        const { error } = await db.from("atendimento_campanha_alvos").upsert(
          lista.slice(i, i + 500).map((c) => ({ campanha_id: atual.id, telefone: c.telefone, nome: c.nome })),
          { onConflict: "campanha_id,telefone", ignoreDuplicates: true });
        if (error) return erro("Falha ao montar a lista de envio.", 500);
      }
      return mudar("agendada", { total: lista.length });
    }
    case "ativar":
      if (!atual || atual.tipo !== "site") return erro("Só campanha do site fica no ar.");
      return mudar("ativa");
    case "pausar":
      if (!atual || !["agendada", "enviando", "ativa"].includes(atual.status)) return erro("Não dá para pausar agora.");
      return mudar("pausada");
    case "retomar":
      if (!atual || atual.status !== "pausada") return erro("A campanha não está pausada.");
      return mudar(atual.tipo === "site" ? "ativa" : "agendada");
    case "cancelar":
      if (!atual || ["concluida", "cancelada"].includes(atual.status)) return erro("A campanha já terminou.");
      return mudar("cancelada");
    case "remover": {
      if (!atual) return erro("Campanha inválida.");
      if (["agendada", "enviando", "ativa"].includes(atual.status)) return erro("Pause ou cancele antes de remover.");
      const { error } = await db.from("atendimento_campanhas").delete().eq("id", atual.id);
      if (error) return erro("Falha ao remover.", 500);
      await logAudit({ acao: "campanha_removida", entidade: "atendimento_campanhas", entidade_id: atual.id, user_id: a.userId });
      return NextResponse.json({ ok: true });
    }
    case "duplicar": {
      if (!atual) return erro("Campanha inválida.");
      const r = await db.from("atendimento_campanhas").insert({
        nome: (atual.nome + " (cópia)").slice(0, 80), tipo: atual.tipo, mensagem: atual.mensagem, publico: atual.publico,
        limite_dia: atual.limite_dia, criado_por: a.userId,
      }).select("id").single();
      if (r.error) return erro("Falha ao duplicar.", 500);
      return NextResponse.json({ ok: true, id: r.data.id });
    }
    default:
      return erro("Ação inválida.");
  }
}
