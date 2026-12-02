/**
 * Jurídico por setor (documentos do Carlos de 02/12/2026: "Setor 02 Jurídico"
 * e "Anexo Documentos do Jurídico"). Rótulos e regras usados nas telas e nas
 * rotas; o banco é a migration 0188.
 */

export const ETAPAS = [
  { id: "entrada", rotulo: "Entrada", ajuda: "Chegou ao Jurídico" },
  { id: "em_analise", rotulo: "Em análise", ajuda: "Conferência de documentos e cláusulas" },
  { id: "pendencias", rotulo: "Pendências", ajuda: "Falta documento ou ajuste" },
  { id: "aprovado", rotulo: "Aprovado", ajuda: "Conferido e organizado" },
  { id: "enviado_assinatura", rotulo: "Enviado para assinar", ajuda: "Aguardando as partes" },
  { id: "ativo", rotulo: "Ativo", ajuda: "Assinado e em vigor" },
  { id: "encerrado", rotulo: "Encerrado", ajuda: "Venceu, foi cumprido ou cancelado (arquivo morto)" },
] as const;
export type EtapaId = (typeof ETAPAS)[number]["id"];
export const ETAPA_IDS = ETAPAS.map((e) => e.id) as EtapaId[];
export const ETAPA_LABEL = Object.fromEntries(ETAPAS.map((e) => [e.id, e.rotulo])) as Record<EtapaId, string>;
export const ordemEtapa = (e: string) => ETAPA_IDS.indexOf(e as EtapaId);

/** Só o Jurídico (e a Diretoria) move para Aprovado em diante. */
export const ETAPAS_SO_JURIDICO: EtapaId[] = ["aprovado", "enviado_assinatura", "ativo"];
/** Etapas que exigem a lista de documentos completa. */
export const ETAPAS_COM_TRAVA: EtapaId[] = ["aprovado", "ativo"];

/** Situação da assinatura (coluna antiga `status`) que acompanha cada etapa. */
export function statusDaEtapa(e: EtapaId): "rascunho" | "enviado" | "assinado" | "cancelado" {
  if (e === "enviado_assinatura") return "enviado";
  if (e === "ativo") return "assinado";
  if (e === "encerrado") return "cancelado";
  return "rascunho";
}

export const CATEGORIAS = [
  { id: "captacao", rotulo: "Captação" },
  { id: "exclusividade", rotulo: "Termo de exclusividade" },
  { id: "venda", rotulo: "Compra e venda" },
  { id: "permuta", rotulo: "Permuta" },
  { id: "locacao", rotulo: "Locação" },
  { id: "parceria", rotulo: "Parceria" },
  { id: "outro", rotulo: "Outro" },
] as const;
export type CategoriaId = (typeof CATEGORIAS)[number]["id"];
export const CATEGORIA_IDS = CATEGORIAS.map((c) => c.id) as CategoriaId[];
export const CATEGORIA_LABEL = Object.fromEntries(CATEGORIAS.map((c) => [c.id, c.rotulo])) as Record<CategoriaId, string>;

/** ITBI só nos contratos de venda e permuta. */
export const COM_ITBI: CategoriaId[] = ["venda", "permuta"];
export const ITBI = [
  { id: "a_emitir", rotulo: "Guia a emitir" },
  { id: "emitida", rotulo: "Guia emitida" },
  { id: "pago", rotulo: "Pago" },
  { id: "isento", rotulo: "Isento" },
] as const;
export type ItbiId = (typeof ITBI)[number]["id"];
export const ITBI_LABEL = Object.fromEntries(ITBI.map((i) => [i.id, i.rotulo])) as Record<ItbiId, string>;
export const itbiPendente = (s: string | null | undefined) => s === "a_emitir" || s === "emitida";

export const SITUACOES = [
  { id: "arini_redige", rotulo: "As partes não têm contrato: a Arini redige" },
  { id: "advogados", rotulo: "As partes têm advogados: a Arini analisa e desenvolve" },
  { id: "conferencia", rotulo: "Documentos enviados para conferência" },
] as const;

export const ENTRADA_STATUS = [
  { id: "nova", rotulo: "Nova" },
  { id: "em_conferencia", rotulo: "Em conferência" },
  { id: "pendente", rotulo: "Documentos pendentes" },
  { id: "aprovada", rotulo: "Aprovada" },
  { id: "ressalva", rotulo: "Com ressalva" },
] as const;
export type EntradaStatus = (typeof ENTRADA_STATUS)[number]["id"];
export const ENTRADA_LABEL = Object.fromEntries(ENTRADA_STATUS.map((s) => [s.id, s.rotulo])) as Record<EntradaStatus, string>;

export const MODOS = [
  { id: "editavel", rotulo: "Editável", ajuda: "Documento que a Arini produz" },
  { id: "analise", rotulo: "Análise", ajuda: "Minuta de advogado ou banco: o original fica intacto" },
  { id: "leitura", rotulo: "Leitura", ajuda: "Enviado por cliente ou terceiro: só conferência" },
] as const;
export type ModoId = (typeof MODOS)[number]["id"];
export const MODO_LABEL = Object.fromEntries(MODOS.map((m) => [m.id, m.rotulo])) as Record<ModoId, string>;

export const DOC_STATUS = [
  ["rascunho", "Rascunho"], ["em_revisao", "Em revisão"], ["aprovado", "Aprovado"], ["enviado_assinatura", "Enviado para assinar"],
  ["assinado", "Assinado"], ["recebido", "Recebido"], ["conferido", "Conferido"], ["pendente", "Pendente"], ["vencido", "Vencido"],
] as const;
export const DOC_STATUS_LABEL = Object.fromEntries(DOC_STATUS) as Record<string, string>;

/** Antecedência padrão do aviso de vencimento da exclusividade (configurável). */
export const AVISO_PADRAO_DIAS = 60;

/** Dias até a data (negativo = já venceu). */
export function diasAte(data: string | null | undefined, hoje = new Date()): number | null {
  if (!data) return null;
  const alvo = new Date(`${data.slice(0, 10)}T12:00:00-03:00`).getTime();
  const base = new Date(new Date(hoje).toISOString().slice(0, 10) + "T12:00:00-03:00").getTime();
  return Math.round((alvo - base) / 86_400_000);
}

/** Exclusividade perto de vencer (destaque em vermelho no Jurídico). */
export function exclusividadeVencendo(c: { tipo: string; etapa: string; validade: string | null; aviso_dias?: number | null }, avisoPadrao: number) {
  if (c.tipo !== "exclusividade" || c.etapa === "encerrado") return false;
  const d = diasAte(c.validade);
  return d !== null && d <= (c.aviso_dias ?? avisoPadrao);
}
