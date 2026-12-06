export const PASSOS_ATENDIMENTO = [
  { id: "conta", titulo: "Conta e apresentação", href: "/admin/atendimento/perfil#operacao" },
  { id: "agentes", titulo: "Equipe de atendimento", href: "/admin/atendimento/configurar#equipe" },
  { id: "canal", titulo: "Recebimento por um canal", href: "/admin/atendimento/canais" },
  { id: "horario", titulo: "Horário de atendimento", href: "/admin/atendimento/configurar#expediente" },
  { id: "respostas", titulo: "Respostas rápidas", href: "/admin/atendimento/configurar#respostas" },
  { id: "etiquetas", titulo: "Etiquetas", href: "/admin/atendimento/configurar#etiquetas" },
] as const;

export type PassoAtendimento = typeof PASSOS_ATENDIMENTO[number]["id"];
export const passoValido = (valor: unknown): valor is PassoAtendimento =>
  PASSOS_ATENDIMENTO.some(p => p.id === valor);

export function preferenciasValidas(b: Record<string, unknown>) {
  if (b.acao === "avisos" && (b.som === null || typeof b.som === "boolean") && typeof b.desktop === "boolean") {
    return { som_alerta: b.som, desktop_alerta: b.desktop };
  }
  return null;
}

export function textoConvitePesquisa(bruto: string | null | undefined, endereco: URL) {
  return (bruto?.trim() || "Como você avalia nosso atendimento? Dê uma nota de 1 a 5.") + "\n" + endereco.toString();
}
