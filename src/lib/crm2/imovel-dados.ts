import { TIPOS_RURAIS } from "./tipos";

/**
 * Campos do formulário de captação do CRM antigo → colunas do Arini Brasil.
 * O que não tem coluna própria aqui (tipo no vocabulário antigo, categoria,
 * endereço, cômodos, proprietário informado, informações da captação) vai em
 * `caracteristicas`, onde a ficha e o anúncio já leem quartos, suítes etc.
 * Sem dependência de servidor (usado também no formulário).
 */
export type DadosCaptacao = {
  tipo_negocios: string; categoria: string; titulo: string; descricao: string;
  valor: number | null; area_total: number | null; area_construida: number | null;
  dormitorios: number | null; suites: number | null; banheiros: number | null; vagas: number | null; ano_construcao: number | null;
  endereco: string; cep: string; bairro: string; municipality_id: string | null; maps_url: string;
  lat: number | null; lng: number | null;
  proprietario_nome: string; proprietario_telefone: string;
  captacao?: { equipamentos: string[]; materiais: string[]; placa: boolean; link_midias: string; relatorio: string };
};

const t = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const nPos = (v: unknown) => { const x = typeof v === "number" ? v : Number(String(v ?? "").replace(",", ".")); return Number.isFinite(x) && x > 0 ? x : null; };
const nInt = (v: unknown) => { const x = Number(v); return v !== "" && v != null && Number.isInteger(x) && x >= 0 && x < 1000 ? x : null; };
const coord = (v: unknown, lim: number) => { const x = Number(v); return v !== "" && v != null && Number.isFinite(x) && Math.abs(x) <= lim ? x : null; };

export function lerDadosCaptacao(b: Record<string, unknown>): DadosCaptacao {
  const cap = (b.captacao ?? null) as Record<string, unknown> | null;
  const lat = coord(b.lat, 90), lng = coord(b.lng, 180);
  return {
    tipo_negocios: t(b.tipo_negocios, 30) || "casa", categoria: t(b.categoria, 30) || "venda",
    titulo: t(b.titulo, 120), descricao: t(b.descricao, 8000),
    valor: nPos(b.valor), area_total: nPos(b.area_total), area_construida: nPos(b.area_construida),
    dormitorios: nInt(b.dormitorios), suites: nInt(b.suites), banheiros: nInt(b.banheiros), vagas: nInt(b.vagas), ano_construcao: nInt(Number(b.ano_construcao) - 1000) !== null ? Number(b.ano_construcao) : null,
    endereco: t(b.endereco), cep: t(b.cep, 12), bairro: t(b.bairro, 120),
    municipality_id: typeof b.municipality_id === "string" && /^[0-9a-f-]{36}$/i.test(b.municipality_id) ? b.municipality_id : null,
    maps_url: /^https:\/\/\S{4,500}$/.test(t(b.maps_url, 500)) ? t(b.maps_url, 500) : "",
    lat: lat !== null && lng !== null ? lat : null, lng: lat !== null && lng !== null ? lng : null,
    proprietario_nome: t(b.proprietario_nome, 120), proprietario_telefone: t(b.proprietario_telefone, 30),
    captacao: cap ? {
      equipamentos: Array.isArray(cap.equipamentos) ? cap.equipamentos.map((x) => t(x, 20)).filter(Boolean).slice(0, 6) : [],
      materiais: Array.isArray(cap.materiais) ? cap.materiais.map((x) => t(x, 20)).filter(Boolean).slice(0, 6) : [],
      placa: cap.placa === true, link_midias: /^https:\/\/\S{4,500}$/.test(t(cap.link_midias, 500)) ? t(cap.link_midias, 500) : "",
      relatorio: t(cap.relatorio, 4000),
    } : undefined,
  };
}

export const ehRural = (tipoNegocios: string) => TIPOS_RURAIS.includes(tipoNegocios);

/** Monta `caracteristicas` preservando o que já existia (fotos de origem, tour, solo…). */
export function caracteristicasDe(d: DadosCaptacao, atuais: Record<string, unknown> = {}) {
  const c: Record<string, unknown> = { ...atuais, tipo_no_negocios: d.tipo_negocios, categoria_negocios: d.categoria, unidade_area: ehRural(d.tipo_negocios) ? "ha" : "m2" };
  const pares: [string, unknown][] = [
    ["quartos", d.dormitorios], ["suites", d.suites], ["banheiros", d.banheiros], ["vagas", d.vagas],
    ["area_construida", d.area_construida], ["ano_construcao", d.ano_construcao],
    ["endereco", d.endereco || null], ["cep", d.cep || null], ["bairro", d.bairro || null], ["maps_url", d.maps_url || null],
    ["proprietario_nome", d.proprietario_nome || null], ["proprietario_telefone", d.proprietario_telefone || null],
  ];
  for (const [k, v] of pares) { if (v === null || v === undefined) delete c[k]; else c[k] = v; }
  if (d.endereco || d.bairro) c.endereco_informado = [d.endereco, d.bairro].filter(Boolean).join(" · ");
  if (d.captacao) c.captacao_info = d.captacao;
  return c;
}
