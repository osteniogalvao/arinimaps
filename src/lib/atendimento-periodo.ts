/**
 * Período dos relatórios do atendimento, como no atendimento da Arini
 * Negócios: hoje, últimos 7/30/90 dias ou personalizado (de/até, em dias do
 * horário de Brasília).
 */
export const PERIODOS_RELATORIO = [
  { id: "hoje", rotulo: "Hoje" }, { id: "7", rotulo: "Últimos 7 dias" },
  { id: "30", rotulo: "Últimos 30 dias" }, { id: "90", rotulo: "Últimos 90 dias" },
] as const;

const DIA = /^\d{4}-\d{2}-\d{2}$/;
/** meia-noite de um dia em Brasília (UTC-3, sem horário de verão desde 2019) */
const meiaNoite = (dia: string) => new Date(`${dia}T00:00:00-03:00`);
const hojeBrasilia = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export function periodoRelatorio(q: Record<string, string | string[] | undefined>) {
  const de = typeof q.de === "string" && DIA.test(q.de) ? q.de : "";
  const ate = typeof q.ate === "string" && DIA.test(q.ate) ? q.ate : "";
  if (de) {
    const fim = ate && ate >= de ? ate : hojeBrasilia();
    const limite = new Date(meiaNoite(fim).getTime() + 86_400_000);
    // no máximo um ano, para a consulta não pesar
    const inicio = new Date(Math.max(meiaNoite(de).getTime(), limite.getTime() - 366 * 86_400_000));
    return { id: "personalizado", desde: inicio.toISOString(), ate: limite.toISOString(), de, fim,
      rotulo: `${de.split("-").reverse().join("/")} a ${fim.split("-").reverse().join("/")}`, busca: { de, ate: fim } as Record<string, string> };
  }
  const id = typeof q.dias === "string" && PERIODOS_RELATORIO.some((p) => p.id === q.dias) ? q.dias : "30";
  const desde = id === "hoje" ? meiaNoite(hojeBrasilia()) : new Date(Date.now() - Number(id) * 86_400_000);
  return { id, desde: desde.toISOString(), ate: null as string | null, de: "", fim: "",
    rotulo: PERIODOS_RELATORIO.find((p) => p.id === id)!.rotulo, busca: { dias: id } as Record<string, string> };
}
