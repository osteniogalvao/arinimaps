import { daCarteira, soCaptacoesProprias } from "@/lib/crm2/acesso-captacao";
import { ator, temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { registrarOrigemDado } from "@/lib/imovel/eventos";
import { caracteristicasDe, ehRural, lerDadosCaptacao } from "@/lib/crm2/imovel-dados";

/**
 * Captação do CRM versão 2 (formulário do CRM da Arini Negócios).
 *  POST  { ...dados, enviar? }            cria o imóvel como cadastro da Central
 *  PATCH { id, acao: "salvar", ...dados } altera os dados
 *  PATCH { id, acao: "enviar" }           rascunho/correção → análise (Aprovações)
 *  PATCH { id, acao: "excluir" }          rascunho/pendente → inativo
 * Antes da aprovação a alteração vale na hora; depois, vira proposta de
 * alteração para Operações decidir (o mesmo fluxo da versão 1).
 */
const erro = (msg: string, status = 400) => Response.json({ error: msg }, { status });
const EM_ANALISE = ["rascunho", "pendente", "em_analise", "correcao"];

async function equipe() {
  const a = await ator();
  if (!a?.ehArini) return { a: null, e: erro("Restrito à equipe.", a ? 403 : 401) };
  if (a.somenteLeitura) return { a: null, e: erro("Acesso de leitura: peça a um operador.", 403) };
  if (!temSetor(a, "captacao", "operacoes", "comercial", "administrativo")) return { a: null, e: erro("A captação é do setor de Operações (ou Comercial).", 403) };
  return { a, e: null };
}

async function gravarPonto(id: string, lat: number | null, lng: number | null, userId: string) {
  if (lat === null || lng === null) return;
  const admin = supabaseAdmin();
  await admin.rpc("fn_upsert_geometry", {
    p_property_id: id, p_geojson: { type: "Point", coordinates: [lng, lat] }, p_fonte: "ponto",
    p_origem: "geometria_usuario", p_motivo: "Ponto informado na captação (CRM versão 2)", p_user_id: userId,
  });
}

export async function POST(req: Request) {
  const { a, e } = await equipe();
  if (!a) return e;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return erro("Dados inválidos.");
  const d = lerDadosCaptacao(b);
  if (!d.valor) return erro("Informe o valor do imóvel.");
  const admin = supabaseAdmin();
  const rural = ehRural(d.tipo_negocios);
  const { data: novo, error } = await admin.from("properties").insert({
    tipo: rural ? "rural" : "urbano",
    responsavel_central: true,
    created_by: a.userId,
    captador_user_id: a.userId,
    placa_status: d.captacao?.placa ? "colocada" : "nao_colocada",
    titulo: d.titulo || `${d.tipo_negocios.charAt(0).toUpperCase()}${d.tipo_negocios.slice(1)}${d.bairro ? " · " + d.bairro : ""}`,
    descricao: d.descricao,
    valor: d.valor,
    area_declarada: d.area_total,
    caracteristicas: caracteristicasDe(d),
    modalidade: "venda",
    municipality_id: d.municipality_id,
    status: "rascunho",
  }).select("id, codigo").single();
  if (error || !novo) return erro("Não foi possível salvar o imóvel: " + (error?.message ?? "erro"), 500);
  await gravarPonto(novo.id, d.lat, d.lng, a.userId);
  if (!d.municipality_id && d.lat !== null) await admin.rpc("fn_set_property_municipality", { p_property_id: novo.id });
  if (b.enviar === true) await admin.from("properties").update({ status: "pendente" }).eq("id", novo.id);
  await Promise.all([
    registrarOrigemDado({ propertyId: novo.id, campo: "cadastro", origem: "matriz", userId: a.userId, detalhe: "Captação lançada no CRM versão 2. Confira a divisa e os documentos antes de publicar." }),
    logAudit({ user_id: a.userId, acao: "crm2_captacao_criada", entidade: "properties", entidade_id: novo.id, property_id: novo.id, dados_depois: { codigo: novo.codigo } }),
  ]);
  return Response.json({ ok: true, id: novo.id, codigo: novo.codigo });
}

export async function PATCH(req: Request) {
  const { a, e } = await equipe();
  if (!a) return e;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b.id !== "string" || !/^[0-9a-f-]{36}$/i.test(b.id)) return erro("Imóvel inválido.");
  const admin = supabaseAdmin();
  const { data: atual } = await admin.from("properties")
    .select("id, codigo, status, titulo, descricao, valor, area_declarada, caracteristicas, municipality_id, captador_user_id, created_by").eq("id", b.id).maybeSingle();
  if (!atual || (soCaptacoesProprias(a.setores) && !daCarteira(a.userId, atual))) return erro("Imóvel não encontrado.", 404);

  if (b.acao === "enviar") {
    const para = atual.status === "rascunho" ? "pendente" : atual.status === "correcao" ? "em_analise" : null;
    if (!para) return erro("Este imóvel já está em análise ou aprovado.");
    const { error } = await admin.from("properties").update({ status: para }).eq("id", atual.id);
    if (error) return erro("Não foi possível enviar: " + error.message, 500);
    await logAudit({ user_id: a.userId, acao: "crm2_enviado_aprovacao", entidade: "properties", entidade_id: atual.id, property_id: atual.id, dados_antes: { status: atual.status }, dados_depois: { status: para } });
    return Response.json({ ok: true, status: para });
  }

  if (b.acao === "excluir") {
    if (!["rascunho", "pendente", "em_analise", "correcao", "reprovado"].includes(String(atual.status))) return erro("Imóvel aprovado não é excluído: suspenda ou marque como vendido.");
    const { error } = await admin.from("properties").update({ status: "inativo" }).eq("id", atual.id);
    if (error) return erro("Não foi possível excluir: " + error.message, 500);
    await logAudit({ user_id: a.userId, acao: "crm2_imovel_excluido", entidade: "properties", entidade_id: atual.id, property_id: atual.id, dados_antes: { status: atual.status } });
    return Response.json({ ok: true });
  }

  if (b.acao !== "salvar") return erro("Ação desconhecida.");
  const d = lerDadosCaptacao(b);
  if (!d.valor) return erro("Informe o valor do imóvel.");
  const carac = caracteristicasDe(d, (atual.caracteristicas ?? {}) as Record<string, unknown>);
  const mud: Record<string, unknown> = {
    titulo: d.titulo || atual.titulo, descricao: d.descricao, valor: d.valor, area_declarada: d.area_total, caracteristicas: carac,
  };
  if (d.municipality_id) mud.municipality_id = d.municipality_id;

  if (EM_ANALISE.includes(String(atual.status))) {
    const { error } = await admin.from("properties").update(mud).eq("id", atual.id);
    if (error) return erro("Não foi possível salvar: " + error.message, 500);
    await gravarPonto(atual.id, d.lat, d.lng, a.userId);
    await logAudit({ user_id: a.userId, acao: "crm2_imovel_editado", entidade: "properties", entidade_id: atual.id, property_id: atual.id, dados_depois: mud });
    return Response.json({ ok: true, aplicado: true });
  }

  // já aprovado: proposta de alteração (Operações aprova na ficha do imóvel)
  const { data: revs } = await admin.from("property_revisions").select("versao, status").eq("property_id", atual.id).order("versao", { ascending: false }).limit(5);
  if ((revs ?? []).some((r) => r.status === "pendente")) return erro("Já existe uma alteração esperando a decisão de Operações neste imóvel.", 409);
  const dados: Record<string, unknown> = {};
  for (const k of ["titulo", "descricao", "valor", "area_declarada"] as const) {
    const antes = atual[k] == null ? null : k === "valor" || k === "area_declarada" ? Number(atual[k]) : atual[k];
    if (JSON.stringify(mud[k] ?? null) !== JSON.stringify(antes)) dados[k] = mud[k];
  }
  // cômodos, endereço e dados da captação são da equipe: valem na hora (com auditoria);
  // título, descrição, valor e área passam pela decisão de Operações, como na versão 1
  if (JSON.stringify(carac) !== JSON.stringify(atual.caracteristicas ?? {})) {
    await admin.from("properties").update({ caracteristicas: carac }).eq("id", atual.id);
    await logAudit({ user_id: a.userId, acao: "crm2_imovel_caracteristicas", entidade: "properties", entidade_id: atual.id, property_id: atual.id, dados_antes: atual.caracteristicas, dados_depois: carac });
  }
  if (!Object.keys(dados).length) return Response.json({ ok: true, aplicado: true });
  const { data: rev, error } = await admin.from("property_revisions").insert({
    property_id: atual.id, versao: ((revs ?? [])[0]?.versao ?? 0) + 1, dados,
    dados_anteriores: { titulo: atual.titulo, descricao: atual.descricao, valor: atual.valor, area_declarada: atual.area_declarada },
    created_by: a.userId,
  }).select("id").single();
  if (error || !rev) return erro("Não foi possível registrar a alteração: " + (error?.message ?? ""), 500);
  await admin.from("tasks").insert({
    origem: "automatica", regra: "revisao_imovel", chave_evento: `revisao_imovel:${rev.id}`,
    titulo: `Alteração no imóvel ${atual.codigo} (CRM versão 2)`.slice(0, 200),
    descricao: `Alterados: ${Object.keys(dados).join(", ")}. Aprove ou rejeite na ficha do imóvel.`,
    setor: "operacoes", criado_por: a.userId, prioridade: "normal", property_id: atual.id,
  });
  return Response.json({ ok: true, aplicado: false, mensagem: "O imóvel já foi aprovado: a alteração foi para Operações aprovar." });
}
