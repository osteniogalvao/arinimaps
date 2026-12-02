import type { SetorId } from "@/lib/setores";

/**
 * Menu do CRM versão 2: o menu lateral do CRM da Arini Negócios (lista única,
 * na mesma ordem do antigo, em lib/permissions.ts de lá: SECTOR_NAV da
 * Diretoria). Cada item exige os mesmos setores do Arini Brasil que a tela
 * equivalente da versão 1. `setores` vazio = toda a equipe; a Diretoria vê
 * tudo. A trava de verdade é em cada página (exigirCrm2).
 */
export type ItemCrm2 = { href: string; label: string; setores: SetorId[] };

export const MENU_CRM2: ItemCrm2[] = [
  { href: "/crm2", label: "Dashboard", setores: [] },
  { href: "/crm2/captacao", label: "Captação", setores: ["operacoes"] },
  { href: "/crm2/marketing", label: "Marketing", setores: ["marketing", "operacoes"] },
  { href: "/crm2/administrativo", label: "Imóveis", setores: ["operacoes"] },
  { href: "/crm2/consulta-imoveis", label: "Consulta de imóveis", setores: ["comercial", "marketing", "operacoes", "juridico", "financeiro"] },
  { href: "/crm2/proprietarios", label: "Proprietários", setores: ["operacoes", "comercial", "juridico"] },
  { href: "/crm2/corretores", label: "Corretores", setores: ["comercial"] },
  { href: "/crm2/clientes", label: "Clientes", setores: ["comercial", "juridico"] },
  { href: "/crm2/aprovacoes", label: "Aprovações", setores: ["diretoria", "operacoes"] },
  { href: "/crm2/juridico", label: "Jurídico", setores: ["juridico", "operacoes"] },
  { href: "/crm2/leads", label: "Leads", setores: ["comercial"] },
  { href: "/crm2/agenda", label: "Agenda", setores: [] },
  { href: "/crm2/financeiro-imovel", label: "Financ. Imóvel", setores: ["financeiro"] },
  { href: "/crm2/financeiro-empresarial", label: "Financ. Empresa", setores: ["financeiro"] },
  { href: "/crm2/comissoes", label: "Comissões", setores: ["financeiro"] },
  { href: "/crm2/alugueis", label: "Aluguéis", setores: ["financeiro", "juridico"] },
  { href: "/crm2/relatorios", label: "Relatórios", setores: ["diretoria"] },
  { href: "/crm2/chat", label: "Chat", setores: [] },
  { href: "/crm2/ponto", label: "Ponto", setores: [] },
  { href: "/crm2/movimentacoes", label: "Movimentações", setores: ["diretoria"] },
  { href: "/crm2/notificacoes", label: "Notificações", setores: [] },
  { href: "/crm2/integracoes", label: "Integrações", setores: ["marketing", "marketing_trafego"] },
  { href: "/crm2/usuarios", label: "Usuários", setores: ["diretoria"] },
  { href: "/crm2/auditoria", label: "Auditoria", setores: ["seguranca", "diretoria"] },
];

export function menuCrm2(setores: SetorId[]): ItemCrm2[] {
  return MENU_CRM2.filter((i) => i.setores.length === 0 || i.setores.some((s) => setores.includes(s)));
}

/** Setores exigidos por uma tela do CRM 2 (pelo início do caminho). */
export function setoresDaTela(href: string): SetorId[] {
  const item = [...MENU_CRM2].sort((a, b) => b.href.length - a.href.length).find((i) => i.href !== "/crm2" && (href === i.href || href.startsWith(i.href + "/")));
  return item?.setores ?? [];
}
