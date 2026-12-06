/**
 * Campanhas do atendimento (0182): tipos e regras sem dependência de servidor,
 * usados pela tela e pela API. Porte das Campanhas do CRM da Arini Negócios.
 */

export type TipoCampanha = "disparo" | "site";
export type StatusCampanha = "rascunho" | "agendada" | "enviando" | "pausada" | "concluida" | "cancelada" | "ativa";

/** Público do disparo: contatos do atendimento que já escreveram para a ARINI. */
export type PublicoDisparo = {
  setores: string[];
  perfis: string[];
  etiquetas: string[];
  sem_etiquetas: string[];
  /** só quem escreveu nos últimos N dias (0 = qualquer época) */
  dias: number;
  somente_abertas?: boolean;
  caixa_id?:string;
  etapas?:string[];
  origens?:string[];
};
/** Campanha "ao vivo" no chat do site. */
export type PublicoSite = { url_contem: string; segundos: number };

export type Campanha = {
  id: string; nome: string; tipo: TipoCampanha; mensagem: string;
  publico: PublicoDisparo | PublicoSite; status: StatusCampanha;
  agendado_para: string | null; limite_dia: number;
  total: number; enviados: number; falhas: number; ultimo_envio_em: string | null;
  criado_por: string | null; created_at: string;
};

export const STATUS_CAMPANHA: Record<StatusCampanha, string> = {
  rascunho: "Rascunho", agendada: "Agendada", enviando: "Enviando", pausada: "Pausada",
  concluida: "Concluída", cancelada: "Cancelada", ativa: "No ar",
};

/** Etiqueta de quem pediu para não receber campanhas ("PARAR CAMPANHAS"). */
export const ETIQUETA_SEM_CAMPANHAS = "sem-campanhas";
/** Resposta do cliente que tira o número das campanhas. */
export const PEDE_PARAR_CAMPANHAS = /^\s*(parar campanhas?|sair da lista|n[aã]o quero (mais )?receber)\s*[.!]?\s*$/i;
/** Rodapé de toda mensagem de disparo, para o cliente saber como sair. */
export const RODAPE_DISPARO = "\n\n_Para não receber mais, responda PARAR CAMPANHAS._";

/** Envio só em horário comercial (Brasília): seg a sex 8h–19h, sáb 8h–12h. */
export function horarioDeDisparo(agora = new Date()) {
  const sp = new Date(agora.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const dia = sp.getDay(), h = sp.getHours();
  if (dia === 0) return false;
  if (dia === 6) return h >= 8 && h < 12;
  return h >= 8 && h < 19;
}

const lista = (v: unknown, max = 20) =>
  Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim().toLowerCase()).filter((x) => /^[\w:.-]{1,40}$/.test(x)))].slice(0, max) : [];

export function limparPublicoDisparo(v: unknown, setoresValidos: readonly string[]): PublicoDisparo {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const dias = Math.round(Number(o.dias) || 0);
  return {
    setores: lista(o.setores).filter((s) => s === "central" || setoresValidos.includes(s)),
    perfis: lista(o.perfis),
    ...(Array.isArray(o.etapas)?{etapas:lista(o.etapas)}:{}), ...(Array.isArray(o.origens)?{origens:lista(o.origens)}:{}),
    ...(typeof o.caixa_id==="string" && /^[a-f0-9-]{36}$/i.test(o.caixa_id)?{caixa_id:o.caixa_id}:{}),
    etiquetas: lista(o.etiquetas),
    sem_etiquetas: lista(o.sem_etiquetas),
    dias: Math.min(3650, Math.max(0, dias)),
    somente_abertas: o.somente_abertas === true,
  };
}

export function limparPublicoSite(v: unknown): PublicoSite {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const url = String(o.url_contem ?? "").trim().slice(0, 120);
  return { url_contem: url.replace(/[^\w/.?=&%-]/g, ""), segundos: Math.min(300, Math.max(0, Math.round(Number(o.segundos) || 15))) };
}

export const PUBLICO_DISPARO_VAZIO: PublicoDisparo = { setores: [], perfis: [], etiquetas: [], sem_etiquetas: [], dias: 180 };
export const PUBLICO_SITE_VAZIO: PublicoSite = { url_contem: "", segundos: 15 };

/** Só número de WhatsApp (sem Instagram, Messenger, Telegram ou chat do site). */
export const ehNumeroWhatsapp = (telefone: string) => /^\d{10,15}$/.test(telefone);

type Contato = { telefone: string; setor: string | null; perfil_tipo: string | null; etiquetas: string[] | null; ultima_entrada_em: string | null; status?: string; fila_caixa_id?:string|null; etapa?: string|null; origem?: string|null };

/** O contato entra no público do disparo? (a mesma regra na prévia e ao agendar) */
export function noPublico(c: Contato, p: PublicoDisparo, agora = Date.now(), bloqueados?: ReadonlySet<string>) {
  if (!ehNumeroWhatsapp(c.telefone) || !c.ultima_entrada_em) return false;
  if (bloqueados?.has(c.telefone)) return false;
  if (p.somente_abertas && c.status !== "aberta" && c.status !== "pendente") return false;
  const et = c.etiquetas ?? [];
  if (et.includes(ETIQUETA_SEM_CAMPANHAS)) return false;
  if (p.dias > 0 && agora - new Date(c.ultima_entrada_em).getTime() > p.dias * 86_400_000) return false;
  if (p.caixa_id && p.caixa_id!==c.fila_caixa_id) return false;
  if (p.etapas?.length && !p.etapas.includes(c.etapa ?? "")) return false;
  if (p.origens?.length && !p.origens.includes(c.origem ?? "")) return false;
  if (p.setores.length && !p.setores.includes(c.setor ?? "central")) return false;
  if (p.perfis.length && !p.perfis.includes(c.perfil_tipo ?? "")) return false;
  if (p.etiquetas.length && !p.etiquetas.some((e) => et.includes(e))) return false;
  if (p.sem_etiquetas.some((e) => et.includes(e))) return false;
  return true;
}

/** "{nome}" na mensagem vira o primeiro nome do contato (ou some). */
export function personalizar(mensagem: string, nome: string | null) {
  const primeiro = (nome ?? "").trim().split(/\s+/)[0] ?? "";
  return mensagem.replace(/\{nome\}/gi, primeiro).replace(/[ \t]+([,.!?])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
}
