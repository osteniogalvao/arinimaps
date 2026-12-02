import "server-only";
import { timingSafeEqual } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { registrarOrigemDado } from "@/lib/imovel/eventos";
import { logAudit } from "@/lib/audit";

/**
 * Integração com o CRM da Arini Negócios Imobiliários (repo osteniogalvao/arini),
 * mão dupla, decidida pelo Stenio em 01/12/2026.
 *
 * Cada imóvel tem um "dono": o sistema onde foi lançado. Os dados vão do dono
 * para o outro; quem sincroniza é o agendador do Negócios (a cada 5 min), que
 * lê GET /api/integracao/negocios/imoveis e envia os seus por POST na mesma rota.
 *
 * Aqui, um imóvel que veio do Negócios é marcado só em `caracteristicas`
 * (sem migration): origem = "arini_negocios", origem_codigo = código no CRM de
 * lá e origem_fotos = endereços das fotos já copiadas. Ele entra para análise
 * da Matriz como cadastro da Central, igual a um imóvel lançado pela equipe.
 * Depois de aprovado, nada de lá muda o anúncio sozinho (Stenio, 02/12/2026):
 * dados viram proposta de alteração e status/fotos viram tarefa de Operações.
 */
export const ORIGEM_NEGOCIOS = "arini_negocios";

export function integracaoAutorizada(request: Request) {
  const segredo = Buffer.from(process.env.INTEGRACAO_NEGOCIOS_TOKEN ?? "");
  const recebido = Buffer.from(request.headers.get("x-integracao-token") ?? "");
  return segredo.length >= 24 && segredo.length === recebido.length && timingSafeEqual(segredo, recebido);
}

// ---------------------------------------------------------------- recebimento

/** Imóvel como sai do CRM da Arini Negócios (tabela `properties` de lá). */
export type ImovelNegocios = {
  codigo: string;
  titulo: string | null;
  descricao: string | null;
  tipo: string;
  categoria: string | null;
  status: string;
  valor: number | null;
  area_total: number | null;
  area_construida: number | null;
  dormitorios: number | null;
  suites: number | null;
  banheiros: number | null;
  vagas: number | null;
  endereco: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  lat: number | null;
  lng: number | null;
  fotos: string[];
};

/** No Negócios estes tipos têm área em hectares; aqui são "rural". */
const RURAIS = new Set(["rural", "terreno", "fazenda", "sitio", "chacara", "rancho"]);
/** Status do Negócios em que o imóvel está pronto para vender e pode ser criado aqui. */
const CRIA_EM = new Set(["publicado", "reservado"]);
const MAX_FOTOS = 15;

const txt = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const inteiro = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1000 ? v : null);
const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function lerImovelNegocios(v: unknown): ImovelNegocios | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const codigo = txt(o.codigo, 40);
  const tipo = txt(o.tipo, 30);
  const status = txt(o.status, 40);
  if (!codigo || !tipo || !status) return null;
  const lat = typeof o.lat === "number" && Math.abs(o.lat) <= 90 ? o.lat : null;
  const lng = typeof o.lng === "number" && Math.abs(o.lng) <= 180 ? o.lng : null;
  return {
    codigo, tipo, status,
    titulo: txt(o.titulo, 120), descricao: txt(o.descricao, 8000), categoria: txt(o.categoria, 30),
    valor: num(o.valor), area_total: num(o.area_total), area_construida: num(o.area_construida),
    dormitorios: inteiro(o.dormitorios), suites: inteiro(o.suites), banheiros: inteiro(o.banheiros), vagas: inteiro(o.vagas),
    endereco: txt(o.endereco, 300), bairro: txt(o.bairro, 120), cidade: txt(o.cidade, 120), uf: txt(o.uf, 2)?.toUpperCase() ?? null,
    lat: lat !== null && lng !== null ? lat : null, lng: lat !== null && lng !== null ? lng : null,
    fotos: Array.isArray(o.fotos) ? o.fotos.filter((f): f is string => typeof f === "string" && fotoPermitida(f)).slice(0, MAX_FOTOS) : [],
  };
}

/** Só baixa foto de onde o Negócios guarda as suas (Supabase e R2), nunca de endereço qualquer. */
function fotoPermitida(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const extras = (process.env.INTEGRACAO_NEGOCIOS_FOTOS_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
    const h = u.hostname.toLowerCase();
    return h.endsWith(".supabase.co") || h.endsWith(".r2.dev") || extras.includes(h);
  } catch {
    return false;
  }
}

function caracteristicasDe(i: ImovelNegocios, rural: boolean, atuais: Record<string, unknown> = {}) {
  const c: Record<string, unknown> = { ...atuais, unidade_area: rural ? "ha" : "m2", origem: ORIGEM_NEGOCIOS, origem_codigo: i.codigo };
  for (const [chave, valor] of [["quartos", i.dormitorios], ["suites", i.suites], ["banheiros", i.banheiros], ["vagas", i.vagas]] as const) {
    if (valor !== null) c[chave] = valor; else delete c[chave];
  }
  const endereco = [i.endereco, i.bairro].filter(Boolean).join(" · ");
  if (endereco) c.endereco_informado = endereco; else delete c.endereco_informado;
  if (i.area_construida) c.area_construida = i.area_construida; else delete c.area_construida;
  c.tipo_no_negocios = i.tipo;
  return c;
}

/** Transição de status que o Negócios pede, respeitando a máquina de estados daqui (fn_property_transition). */
function proximoStatus(atual: string, noNegocios: string): string | null {
  const vendido = noNegocios === "vendido" || noNegocios === "locado";
  if (vendido) return ["publicado", "em_negociacao"].includes(atual) ? "vendido" : null;
  if (noNegocios === "reservado") return atual === "publicado" ? "em_negociacao" : null;
  if (noNegocios === "publicado") return atual === "em_negociacao" ? "publicado" : null;
  if (noNegocios === "inativo") {
    if (["publicado", "em_negociacao"].includes(atual)) return "suspenso";
    if (["rascunho", "pendente", "em_analise", "correcao", "aprovado", "reprovado"].includes(atual)) return "inativo";
  }
  return null;
}

let autorCache: string | null = null;
/** Autor interno do cadastro (a regra 0076 exige admin_central ou analista_arini). */
async function autorDaIntegracao(): Promise<string | null> {
  if (autorCache) return autorCache;
  const admin = supabaseAdmin();
  const fixo = process.env.INTEGRACAO_NEGOCIOS_USUARIO_ID;
  const q = admin.from("profiles").select("user_id").in("role", ["admin_central", "analista_arini"]);
  const { data } = fixo ? await q.eq("user_id", fixo).maybeSingle() : await q.eq("role", "admin_central").order("created_at").limit(1).maybeSingle();
  autorCache = (data?.user_id as string | undefined) ?? null;
  return autorCache;
}

async function municipioDe(i: ImovelNegocios): Promise<string | null> {
  if (!i.cidade) return null;
  const admin = supabaseAdmin();
  let q = admin.from("municipalities").select("id, nome, uf").ilike("nome", i.cidade.replace(/[%_]/g, ""));
  if (i.uf) q = q.eq("uf", i.uf);
  const { data } = await q.limit(5);
  const achado = (data ?? []).find((m) => sem(String(m.nome)) === sem(i.cidade!));
  return (achado?.id as string | undefined) ?? null;
}

/** Copia as fotos para o bucket público `media` (o Arini Brasil serve tudo de lá). */
async function copiarFotos(propertyId: string, fotos: string[], orcamento: { restante: number }) {
  const admin = supabaseAdmin();
  const salvas: string[] = [];
  let ordem = 0;
  let completo = true;
  for (const url of fotos) {
    if (orcamento.restante <= 0) { completo = false; break; }
    orcamento.restante--;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "error" });
      const tipo = (r.headers.get("content-type") ?? "").split(";")[0].trim();
      if (!r.ok || !["image/jpeg", "image/png", "image/webp"].includes(tipo)) continue;
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length < 500 || bytes.length > 20 * 1024 * 1024) continue;
      const ext = tipo === "image/png" ? "png" : tipo === "image/webp" ? "webp" : "jpg";
      const path = `properties/${propertyId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await admin.storage.from("media").upload(path, bytes, { contentType: tipo });
      if (error) continue;
      await admin.from("property_media").insert({ property_id: propertyId, tipo: "foto", storage_path: path, ordem, capa: ordem === 0 });
      salvas.push(url);
      ordem++;
    } catch {
      // foto que não baixa fica de fora; a próxima rodada tenta de novo se a lista mudar
    }
  }
  return { salvas, completo };
}

/**
 * O que gravar em `origem_fotos`. Tentou a lista inteira (o orçamento da
 * rodada não acabou no meio): grava a lista de lá, mesmo que alguma foto não
 * tenha baixado (formato que não aceitamos, arquivo apagado lá). Antes
 * gravava só as salvas, e uma única foto ruim fazia a lista "mudar" toda
 * rodada: apagava e baixava todas de novo a cada 5 minutos, para sempre.
 * Cortado pelo orçamento: grava só as salvas, e a próxima rodada completa.
 */
const fotosRegistradas = (pedidas: string[], r: { salvas: string[]; completo: boolean }) => (r.completo ? pedidas : r.salvas);

async function trocarFotos(propertyId: string, fotos: string[], orcamento: { restante: number }) {
  const admin = supabaseAdmin();
  const { data: antigas } = await admin.from("property_media").select("id, storage_path").eq("property_id", propertyId).eq("tipo", "foto");
  if (fotos.length > orcamento.restante) return null; // sem folga nesta rodada: tenta na próxima, sem apagar nada
  const r = await copiarFotos(propertyId, fotos, orcamento);
  if (fotos.length && !r.salvas.length) return null;
  if (antigas?.length) {
    await admin.from("property_media").delete().in("id", antigas.map((m) => m.id));
    await admin.storage.from("media").remove(antigas.map((m) => m.storage_path as string));
  }
  return fotosRegistradas(fotos, r);
}

export type ResultadoRecebimento = { codigo: string; acao: "criado" | "atualizado" | "para_aprovar" | "sem_mudanca" | "ignorado" | "erro"; codigo_brasil?: string; status?: string; detalhe?: string };

/** Cria ou atualiza aqui o imóvel lançado no CRM da Arini Negócios. */
export async function receberImovel(i: ImovelNegocios, orcamento: { restante: number }): Promise<ResultadoRecebimento> {
  const admin = supabaseAdmin();
  const rural = RURAIS.has(i.tipo);
  const { data: atual, error: erroBusca } = await admin.from("properties")
    .select("id, codigo, status, titulo, descricao, valor, area_declarada, caracteristicas, tipo")
    .eq("caracteristicas->>origem", ORIGEM_NEGOCIOS).eq("caracteristicas->>origem_codigo", i.codigo).maybeSingle();
  if (erroBusca) return { codigo: i.codigo, acao: "erro", detalhe: "busca" };

  if (!atual) {
    if (!CRIA_EM.has(i.status)) return { codigo: i.codigo, acao: "ignorado", detalhe: "ainda não está à venda no Negócios" };
    const autor = await autorDaIntegracao();
    if (!autor) return { codigo: i.codigo, acao: "erro", detalhe: "sem usuário da Central para assinar o cadastro" };
    const municipio = await municipioDe(i);
    const { data: novo, error } = await admin.from("properties").insert({
      tipo: rural ? "rural" : "urbano",
      responsavel_central: true,
      created_by: autor,
      titulo: i.titulo ?? `Imóvel ${i.codigo}`,
      descricao: i.descricao ?? "",
      valor: i.valor,
      area_declarada: i.area_total,
      caracteristicas: caracteristicasDe(i, rural),
      modalidade: "venda",
      municipality_id: municipio,
      status: "pendente",
    }).select("id, codigo").single();
    if (error || !novo) return { codigo: i.codigo, acao: "erro", detalhe: error?.message?.slice(0, 200) ?? "insert" };

    if (i.lat !== null && i.lng !== null) {
      await admin.rpc("fn_upsert_geometry", {
        p_property_id: novo.id, p_geojson: { type: "Point", coordinates: [i.lng, i.lat] }, p_fonte: "ponto",
        p_origem: "geometria_usuario", p_motivo: "Ponto vindo do CRM da Arini Negócios", p_user_id: autor,
      });
      if (!municipio) await admin.rpc("fn_set_property_municipality", { p_property_id: novo.id });
    }
    const copia = await copiarFotos(novo.id, i.fotos, orcamento);
    await admin.from("properties").update({ caracteristicas: { ...caracteristicasDe(i, rural), origem_fotos: fotosRegistradas(i.fotos, copia) } }).eq("id", novo.id);
    await Promise.all([
      registrarOrigemDado({
        propertyId: novo.id, campo: "cadastro", origem: "matriz", userId: autor,
        detalhe: `Veio do CRM da Arini Negócios (código ${i.codigo}). Confira a divisa e os documentos antes de publicar.`,
      }),
      logAudit({ user_id: autor, acao: "integracao_negocios_criou", entidade: "properties", entidade_id: novo.id, property_id: novo.id, dados_depois: { origem_codigo: i.codigo } }),
    ]);
    return { codigo: i.codigo, acao: "criado", codigo_brasil: novo.codigo, status: "pendente" };
  }

  // já existe. Stenio (02/12/2026): nada vindo de um sistema aparece no outro sem
  // aprovação. Enquanto o anúncio está na análise da Matriz (ainda fora do ar),
  // a cópia acompanha o Negócios; depois de aprovado, dados viram uma proposta
  // de alteração (property_revisions, a Matriz decide na ficha) e status/fotos
  // viram tarefa de Operações. Nada muda sozinho no anúncio.
  const carac = (atual.caracteristicas ?? {}) as Record<string, unknown>;
  const mudou: Record<string, unknown> = {};
  if (i.titulo && i.titulo !== atual.titulo) mudou.titulo = i.titulo;
  if ((i.descricao ?? "") !== (atual.descricao ?? "")) mudou.descricao = i.descricao ?? "";
  if (i.valor !== (atual.valor == null ? null : Number(atual.valor))) mudou.valor = i.valor;
  if (i.area_total !== (atual.area_declarada == null ? null : Number(atual.area_declarada))) mudou.area_declarada = i.area_total;
  const fotosAntes = Array.isArray(carac.origem_fotos) ? (carac.origem_fotos as string[]) : [];
  const fotosMudaram = i.fotos.join("|") !== fotosAntes.join("|");
  const status = proximoStatus(String(atual.status), i.status);

  if (EM_ANALISE.has(String(atual.status))) {
    const novaCarac = caracteristicasDe(i, atual.tipo === "rural", carac);
    if (fotosMudaram) {
      const salvas = await trocarFotos(atual.id, i.fotos, orcamento);
      novaCarac.origem_fotos = salvas ?? fotosAntes;
    } else {
      novaCarac.origem_fotos = fotosAntes;
    }
    if (JSON.stringify(novaCarac) !== JSON.stringify(carac)) mudou.caracteristicas = novaCarac;
    if (Object.keys(mudou).length) {
      const { error } = await admin.from("properties").update(mudou).eq("id", atual.id);
      if (error) return { codigo: i.codigo, acao: "erro", codigo_brasil: atual.codigo, detalhe: error.message.slice(0, 200) };
    }
    // retirado lá antes da análise terminar: sai da fila aqui também
    if (status === "inativo") await admin.from("properties").update({ status }).eq("id", atual.id);
    const algo = Object.keys(mudou).length > 0 || status === "inativo";
    return { codigo: i.codigo, acao: algo ? "atualizado" : "sem_mudanca", codigo_brasil: atual.codigo, status: status === "inativo" ? status : String(atual.status) };
  }

  let pedidos = 0;
  if (Object.keys(mudou).length && await proporAlteracao(atual.id, atual.codigo, mudou)) pedidos++;
  if ((status || fotosMudaram) && await abrirTarefa(atual.id, atual.codigo, i.codigo, status, fotosMudaram ? i.fotos.length : null)) pedidos++;
  return { codigo: i.codigo, acao: pedidos ? "para_aprovar" : "sem_mudanca", codigo_brasil: atual.codigo, status: String(atual.status) };
}

/** Status em que o anúncio ainda não foi ao ar: a cópia pode acompanhar o Negócios. */
const EM_ANALISE = new Set(["rascunho", "pendente", "em_analise", "correcao"]);

/** Proposta de alteração para a Matriz decidir (mesmo fluxo do anunciante). */
async function proporAlteracao(propertyId: string, codigo: string, dados: Record<string, unknown>) {
  const admin = supabaseAdmin();
  const { data: revs } = await admin.from("property_revisions").select("versao, status, dados")
    .eq("property_id", propertyId).order("versao", { ascending: false }).limit(20);
  const igual = (d: unknown) => JSON.stringify(d) === JSON.stringify(dados);
  if ((revs ?? []).some((r) => r.status === "pendente")) return false; // uma de cada vez
  if ((revs ?? []).some((r) => (r.status === "rejeitada" || r.status === "aprovada") && igual(r.dados))) return false;
  const { data: atual } = await admin.from("properties").select("titulo, descricao, valor, area_declarada").eq("id", propertyId).single();
  const autor = await autorDaIntegracao();
  const versao = ((revs ?? [])[0]?.versao ?? 0) + 1;
  const { data: rev, error } = await admin.from("property_revisions").insert({
    property_id: propertyId, versao, dados, dados_anteriores: atual ?? {}, created_by: autor,
  }).select("id").single();
  if (error || !rev) return false;
  await admin.from("tasks").insert({
    origem: "automatica", regra: "revisao_imovel", chave_evento: `revisao_imovel:${rev.id}`,
    titulo: `Alteração vinda do CRM da Arini Negócios — ${codigo}`.slice(0, 200),
    descricao: `A Arini Negócios alterou ${Object.keys(dados).join(", ")} deste imóvel. Aprove ou rejeite na ficha do imóvel.`,
    setor: "operacoes", criado_por: autor, prioridade: "normal", property_id: propertyId,
  });
  return true;
}

/** Status e fotos não mudam sozinhos: vira tarefa para Operações conferir e fazer. */
async function abrirTarefa(propertyId: string, codigo: string, origem: string, status: string | null, fotos: number | null) {
  const admin = supabaseAdmin();
  const partes = [
    status ? `marcar como "${status}"` : null,
    fotos !== null ? `trocar as fotos (${fotos} no CRM de lá)` : null,
  ].filter(Boolean);
  const { error } = await admin.from("tasks").insert({
    origem: "automatica", regra: "integracao_negocios", chave_evento: `integracao_negocios:${propertyId}:${status ?? "-"}:${fotos ?? "-"}`,
    titulo: `Arini Negócios pede: ${partes.join(" e ")} — ${codigo}`.slice(0, 200),
    descricao: `No CRM da Arini Negócios (código ${origem}) o imóvel mudou. Confira e, se estiver certo, ${partes.join(" e ")} aqui.`,
    setor: "operacoes", criado_por: await autorDaIntegracao(), prioridade: "normal", property_id: propertyId,
  });
  return !error; // chave repetida = tarefa já aberta antes
}

// ---------------------------------------------------------------- envio

/** Status daqui que o Negócios precisa conhecer (já publicados um dia). */
export const STATUS_ENVIO = ["publicado", "em_negociacao", "vendido", "historico", "suspenso", "inativo"] as const;

type Bruto = {
  id: string; codigo: string; titulo: string; descricao: string; tipo: string; status: string; modalidade: string | null;
  valor: number | null; area_declarada: number | null; caracteristicas: Record<string, unknown> | null;
  published_at: string | null; updated_at: string;
  municipality: { nome: string; uf: string } | null; geo: { area_m2: number | null } | null;
  media: { storage_path: string; capa: boolean; ordem: number; tipo: string }[] | null;
};

const inteiroOuNull = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

/** Situação aqui dos imóveis que vieram do Negócios (consulta leve, para a ficha de lá). */
export async function listarEspelhos() {
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://arinibrasil.com.br").replace(/\/+$/, "");
  const { data, error } = await supabaseAdmin().from("properties").select("codigo, status, caracteristicas->>origem_codigo")
    .eq("caracteristicas->>origem", ORIGEM_NEGOCIOS).limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((p) => ({
    origem_codigo: String((p as { origem_codigo?: string }).origem_codigo ?? ""), codigo: p.codigo as string, status: p.status as string,
    link: `${site}/imovel/${encodeURIComponent(p.codigo as string)}`,
  }));
}

/** Imóveis daqui para o CRM da Arini Negócios, e a situação aqui dos que vieram de lá. */
export async function listarParaNegocios() {
  const admin = supabaseAdmin();
  const [{ data, error }, mapa] = await Promise.all([
    admin.from("properties").select(`
      id, codigo, titulo, descricao, tipo, status, modalidade, valor, area_declarada, caracteristicas, published_at, updated_at,
      municipality:municipalities!properties_municipality_id_fkey(nome, uf),
      geo:property_geometries(area_m2),
      media:property_media(storage_path, capa, ordem, tipo)
    `).in("status", [...STATUS_ENVIO]).eq("demonstracao", false).order("published_at", { ascending: false }).limit(2000),
    admin.rpc("fn_properties_geojson"),
  ]);
  if (error) throw new Error(error.message);
  const pontos = new Map<string, { lat: number; lng: number }>();
  for (const f of ((mapa.data as { features?: { properties: { id: string; lat: number | null; lng: number | null } }[] } | null)?.features ?? [])) {
    if (f.properties.lat != null && f.properties.lng != null) pontos.set(f.properties.id, { lat: f.properties.lat, lng: f.properties.lng });
  }
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://arinibrasil.com.br").replace(/\/+$/, "");
  const midia = (p: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/${p}`;
  const link = (codigo: string) => `${site}/imovel/${encodeURIComponent(codigo)}`;

  const imoveis = [];
  const espelhos = [];
  for (const p of (data ?? []) as unknown as Bruto[]) {
    const c = p.caracteristicas ?? {};
    if (c.origem === ORIGEM_NEGOCIOS) {
      espelhos.push({ origem_codigo: String(c.origem_codigo ?? ""), codigo: p.codigo, status: p.status, link: link(p.codigo) });
      continue;
    }
    // suspenso/inativo que nunca foi ao ar não interessa ao Negócios
    if (!p.published_at && !["publicado", "em_negociacao"].includes(p.status)) continue;
    const fotos = (p.media ?? []).filter((m) => m.tipo === "foto")
      .sort((a, b) => Number(b.capa) - Number(a.capa) || a.ordem - b.ordem).slice(0, 30).map((m) => midia(m.storage_path));
    const areaM2 = p.geo?.area_m2 != null ? Number(p.geo.area_m2) : null;
    const emHa = c.unidade_area === "ha" || p.tipo === "rural";
    const area = areaM2 != null ? (p.tipo === "rural" ? areaM2 / 10_000 : areaM2)
      : p.area_declarada != null ? Number(p.area_declarada) * (p.tipo === "rural" && !emHa ? 1 / 10_000 : 1) : null;
    const ponto = pontos.get(p.id) ?? null;
    imoveis.push({
      codigo: p.codigo, titulo: p.titulo, descricao: p.descricao, tipo: p.tipo,
      subtipo: typeof c.subtipo === "string" ? c.subtipo : null,
      status: p.status, modalidade: p.modalidade, valor: p.valor == null ? null : Number(p.valor),
      area: area == null ? null : Math.round(area * 100) / 100,
      quartos: inteiroOuNull(c.quartos), suites: inteiroOuNull(c.suites), banheiros: inteiroOuNull(c.banheiros), vagas: inteiroOuNull(c.vagas),
      municipio: p.municipality?.nome ?? null, uf: p.municipality?.uf ?? null,
      lat: ponto?.lat ?? null, lng: ponto?.lng ?? null, fotos, link: link(p.codigo),
      publicado_em: p.published_at, atualizado_em: p.updated_at,
    });
  }
  return { imoveis, espelhos };
}
