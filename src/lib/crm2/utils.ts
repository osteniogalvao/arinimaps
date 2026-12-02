/**
 * Utilidades do CRM versão 2 (cópia do lib/utils.ts da Arini Negócios).
 * `cn` sem tailwind-merge: junta as classes; a última de cada grupo vence
 * pela ordem do CSS, o que basta para as telas copiadas.
 */
export function cn(...partes: (string | false | null | undefined | 0)[]) {
  return partes.filter(Boolean).join(" ");
}

const FUSO = "America/Sao_Paulo";

export function formatCurrencyBRL(value: number | string | null | undefined) {
  if (value == null || value === "") return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Number(value));
}

export function formatCurrencyBRL2(value: number | string | null | undefined) {
  if (value == null || value === "") return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value));
}

const paraData = (d: string | Date) => (d instanceof Date ? d : new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T12:00:00-03:00` : d));

export function formatDateBR(d: string | Date | null | undefined) {
  if (!d) return "—";
  return paraData(d).toLocaleDateString("pt-BR", { timeZone: FUSO });
}

export function formatDateTimeBR(d: string | Date | null | undefined) {
  if (!d) return "—";
  return paraData(d).toLocaleString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function errMessage(e: unknown): string {
  if (e == null) return "Erro desconhecido.";
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  if (typeof e === "object") {
    const o = e as Record<string, unknown>;
    const parts = [o.message, o.details, o.hint].filter((p): p is string => typeof p === "string" && p.length > 0);
    if (parts.length) return parts.join(" — ");
  }
  return String(e);
}

/** Início do mês corrente no relógio de São Paulo. */
export function inicioDoMesBR(): Date {
  const agora = new Date();
  const [a, m] = agora.toLocaleDateString("en-CA", { timeZone: FUSO }).split("-");
  return new Date(`${a}-${m}-01T00:00:00-03:00`);
}

export function hojeBR(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: FUSO });
}

export function unidadeArea(tipo: string): "ha" | "m²" {
  return tipo === "rural" ? "ha" : "m²";
}

export function formatArea(valor: number | null | undefined, tipo: string) {
  if (valor == null) return null;
  return `${Number(valor).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ${unidadeArea(tipo)}`;
}
