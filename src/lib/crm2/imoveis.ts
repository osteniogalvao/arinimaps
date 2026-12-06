import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { etapaDoImovel, type EtapaImovel } from "./tipos";

/**
 * Imóveis do Arini Brasil no formato que as telas do CRM antigo esperam
 * (codigo, tipo, categoria, cidade/bairro, valor, status, entrada…).
 * Mesma tabela `properties` da versão 1: o que se faz numa versão aparece
 * na outra.
 */
export type ImovelV2 = {
  id: string;
  codigo: string;
  titulo: string;
  descricao: string;
  tipo: "urbano" | "rural";
  /** tipo no vocabulário antigo (casa, apartamento, fazenda…) */
  tipoNegocios: string;
  categoria: string;
  status: string;
  marketing_status: string | null;
  etapa: EtapaImovel;
  valor: number | null;
  area: number | null;
  cidade: string | null;
  uf: string | null;
  bairro: string | null;
  endereco: string | null;
  quartos: number | null;
  suites: number | null;
  banheiros: number | null;
  vagas: number | null;
  area_construida: number | null;
  exclusividade: boolean;
  captador_user_id: string | null;
  created_by: string | null;
  proprietario: string | null;
  proprietario_telefone: string | null;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  sold_at: string | null;
  capa: string | null;
  caracteristicas: Record<string, unknown>;
  motivo_correcao: string | null;
  municipality_id: string | null;
};

export const urlMidia = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/${path}`;

export const CAMPOS_IMOVEL = `id, codigo, titulo, descricao, tipo, status, marketing_status, valor, area_declarada, caracteristicas, exclusividade,
  captador_user_id, created_by, owner_id, municipality_id, modalidade, created_at, updated_at, published_at, sold_at, motivo_correcao,
  municipality:municipalities!properties_municipality_id_fkey(nome, uf),
  owner:owners(id, profile:profiles(nome, telefone)),
  partner:partners(id, razao_social, profile:profiles(nome, telefone))`;

type Bruto = Record<string, unknown> & {
  municipality?: { nome: string; uf: string } | null;
  owner?: { id: string; profile: { nome: string | null; telefone: string | null } | null } | null;
  partner?: { id: string; razao_social: string | null; profile: { nome: string | null; telefone: string | null } | null } | null;
};

const n = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function paraImovelV2(p: Bruto, capa: string | null = null): ImovelV2 {
  const c = (p.caracteristicas ?? {}) as Record<string, unknown>;
  const tipo = p.tipo === "rural" ? "rural" : "urbano";
  const endereco = s(c.endereco) ?? s(c.endereco_informado);
  return {
    id: String(p.id), codigo: String(p.codigo), titulo: String(p.titulo ?? ""), descricao: String(p.descricao ?? ""),
    tipo, tipoNegocios: s(c.tipo_no_negocios) ?? s(c.subtipo) ?? tipo,
    categoria: s(c.categoria_negocios) ?? (p.modalidade === "leilao" ? "leilao" : tipo === "rural" ? "rural" : "venda"),
    status: String(p.status), marketing_status: (p.marketing_status as string | null) ?? null,
    etapa: etapaDoImovel(String(p.status), p.marketing_status as string | null),
    valor: n(p.valor), area: n(p.area_declarada),
    cidade: p.municipality?.nome ?? s(c.cidade), uf: p.municipality?.uf ?? s(c.uf), bairro: s(c.bairro),
    endereco,
    quartos: n(c.quartos), suites: n(c.suites), banheiros: n(c.banheiros), vagas: n(c.vagas), area_construida: n(c.area_construida),
    exclusividade: !!p.exclusividade,
    captador_user_id: (p.captador_user_id as string | null) ?? null, created_by: (p.created_by as string | null) ?? null,
    proprietario: p.owner?.profile?.nome ?? s(c.proprietario_nome) ?? p.partner?.razao_social ?? p.partner?.profile?.nome ?? null,
    proprietario_telefone: p.owner?.profile?.telefone ?? s(c.proprietario_telefone) ?? p.partner?.profile?.telefone ?? null,
    owner_id: (p.owner_id as string | null) ?? null,
    created_at: String(p.created_at), updated_at: String(p.updated_at ?? p.created_at),
    published_at: (p.published_at as string | null) ?? null, sold_at: (p.sold_at as string | null) ?? null,
    capa, caracteristicas: c, motivo_correcao: (p.motivo_correcao as string | null) ?? null,
    municipality_id: (p.municipality_id as string | null) ?? null,
  };
}

/** Capas (primeira foto) de uma lista de imóveis. */
export async function capasDe(ids: string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  if (!ids.length) return mapa;
  const { data } = await supabaseAdmin().from("property_media").select("property_id, storage_path, capa, ordem")
    .in("property_id", ids.slice(0, 500)).eq("tipo", "foto").order("capa", { ascending: false }).order("ordem");
  for (const m of data ?? []) if (!mapa.has(m.property_id)) mapa.set(m.property_id, urlMidia(m.storage_path));
  return mapa;
}

/** Lista de imóveis (sem os de demonstração). `status` filtra pelos status do Arini Brasil. */
export async function listarImoveis(f: { status?: string[]; q?: string; tipo?: string; limite?: number; captador?: string; comCapa?: boolean } = {}): Promise<ImovelV2[]> {
  const termo = (f.q ?? "").slice(0, 100).replace(/[^\p{L}\p{M}\p{N}\s-]/gu, " ").trim();
  const campos = termo ? CAMPOS_IMOVEL + ",cidade_buscada:municipalities!properties_municipality_id_fkey()" : CAMPOS_IMOVEL;
  let q = supabaseAdmin().from("properties").select(campos).eq("demonstracao", false).order("created_at", { ascending: false });
  if (f.status?.length) q = q.in("status", f.status);
  if (f.tipo === "urbano" || f.tipo === "rural") q = q.eq("tipo", f.tipo);
  if (f.captador) q = q.or(`captador_user_id.eq.${f.captador},created_by.eq.${f.captador}`);
  if (termo) {
    const like = `%${termo}%`;
    const camposTexto = ["codigo", "titulo", "caracteristicas->>bairro", "caracteristicas->>cidade", "caracteristicas->>endereco", "caracteristicas->>endereco_informado"];
    q = q.ilike("cidade_buscada.nome", like)
      .or([...camposTexto.map((campo) => `${campo}.ilike.${like}`), "cidade_buscada.not.is.null"].join(","));
  }
  const { data, error } = await q.limit(f.limite ?? 300);
  if (error) throw new Error("Não foi possível ler os imóveis: " + error.message);
  const brutos = (data ?? []) as unknown as Bruto[];
  const capas = f.comCapa ? await capasDe(brutos.map((p) => String(p.id))) : new Map<string, string>();
  return brutos.map((p) => paraImovelV2(p, capas.get(String(p.id)) ?? null));
}

export async function lerImovel(id: string): Promise<ImovelV2 | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await supabaseAdmin().from("properties").select(CAMPOS_IMOVEL).eq("id", id).maybeSingle();
  if (!data) return null;
  const capas = await capasDe([id]);
  return paraImovelV2(data as unknown as Bruto, capas.get(id) ?? null);
}

/** Nomes da equipe (user_id → nome). */
export async function nomesEquipe(): Promise<Map<string, string>> {
  const { data } = await supabaseAdmin().from("profiles").select("user_id, nome").in("role", ["admin_central", "analista_arini"]);
  return new Map((data ?? []).map((p) => [p.user_id as string, (p.nome as string) ?? "—"]));
}
