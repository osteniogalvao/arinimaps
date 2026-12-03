/**
 * Os dois painéis da Central (pedido do Stenio, 27/11/2026): ao entrar, quem
 * é da equipe escolhe entre
 *
 *  - "CRM Arini Brasil": só o CRM, com o menu no jeito do CRM da Arini
 *    Negócios (lista curta e plana, na mesma ordem: Dashboard, Captação,
 *    Marketing, Imóveis, Proprietários…), filtrado pelos setores da pessoa;
 *  - "Atendimento": só o atendimento (caixa de entrada, chat, contatos,
 *    campanhas…), com o menu lateral do atendimento antigo (01/12/2026);
 *  - "Sistema completo": o resto da Central, sem as telas do CRM.
 *
 * A escolha fica num cookie e só muda o MENU. A trava de acesso continua em
 * cada página (exigirSetor), então o menu nunca libera o que o setor não pode.
 * Sem dependência de servidor: usado pela casca (cliente) e pelas páginas.
 */

import type { SetorId } from "./setores";

export type Painel = "crm" | "atendimento" | "sistema";
export const COOKIE_PAINEL = "arini_painel";
export const painelValido = (v: unknown): Painel | null => (v === "crm" || v === "atendimento" || v === "sistema" ? v : null);

/** Início de cada painel. */
export const INICIO_PAINEL: Record<Painel, string> = { crm: "/admin/painel-crm", atendimento: "/admin/atendimento", sistema: "/admin" };

/**
 * Painel do Atendimento (pedido do Stenio, 01/12/2026, igual à Arini
 * Negócios: um CRM completo e uma área só de atendimento): estas telas abrem
 * com o menu lateral do atendimento no lugar do menu da Central.
 */
export function ehTelaAtendimento(caminho: string): boolean {
  return caminho === "/admin/atendimento" || caminho.startsWith("/admin/atendimento/") || caminho === "/admin/comercial/whatsapp/conexao";
}

/**
 * Item do menu do CRM. `setores` vazio = toda a equipe. A Diretoria vê tudo
 * (setoresDe devolve todos os setores para ela). `grupo` é o bloco do menu.
 */
export type GrupoCrm = "topo" | "dia" | "comercial" | "imoveis" | "juridico" | "financeiro" | "gestao";
export type ItemCrm = { href: string; rotulo: string; setores: SetorId[]; grupo: GrupoCrm };

/**
 * Menu do CRM igual ao do CRM da Arini Negócios (pedido do Stenio, 02/12/2026:
 * "reorganize o menu, todas as páginas do CRM, algo ainda mais parecido e
 * organizado como o Arini Negócios"). Lista única e plana, na MESMA ORDEM do
 * antigo (src/lib/permissions.ts do repositório arini, SECTOR_NAV), sem blocos.
 * As telas que o antigo não tinha no menu viraram ABAS dentro da tela-mãe
 * (como Comissões, Despesas e Caixa eram partes do Financ. Empresa no antigo).
 */
export const GRUPOS_CRM: { id: GrupoCrm; titulo: string | null }[] = [{ id: "topo", titulo: null }];

const T = "topo" as const;
export const MENU_CRM: ItemCrm[] = [
  { href: "/admin/painel-crm", rotulo: "Dashboard", setores: [], grupo: T },
  { href: "/admin/imoveis", rotulo: "Captação", setores: ["operacoes"], grupo: T },
  { href: "/admin/marketing/fluxo", rotulo: "Marketing", setores: ["marketing", "operacoes", "diretoria"], grupo: T },
  { href: "/admin/consulta-imoveis", rotulo: "Imóveis", setores: ["comercial", "operacoes", "marketing"], grupo: T },
  { href: "/admin/proprietarios", rotulo: "Proprietários", setores: ["operacoes", "comercial", "juridico"], grupo: T },
  { href: "/admin/corretores", rotulo: "Corretores", setores: ["comercial", "diretoria"], grupo: T },
  { href: "/admin/clientes", rotulo: "Clientes", setores: ["comercial"], grupo: T },
  { href: "/admin/aprovacoes", rotulo: "Aprovações", setores: ["diretoria"], grupo: T },
  { href: "/admin/juridico", rotulo: "Jurídico", setores: ["juridico"], grupo: T },
  { href: "/admin/leads", rotulo: "Leads", setores: ["comercial"], grupo: T },
  { href: "/admin/agenda-setores", rotulo: "Agenda", setores: [], grupo: T },
  { href: "/admin/financeiro/imovel", rotulo: "Financ. Imóvel", setores: ["financeiro"], grupo: T },
  { href: "/admin/financeiro", rotulo: "Financ. Empresa", setores: ["financeiro"], grupo: T },
  { href: "/admin/comissoes", rotulo: "Comissões", setores: ["financeiro"], grupo: T },
  { href: "/admin/financeiro/alugueis", rotulo: "Aluguéis", setores: ["financeiro", "diretoria"], grupo: T },
  { href: "/admin/relatorios", rotulo: "Relatórios", setores: ["diretoria"], grupo: T },
  { href: "/admin/chat", rotulo: "Chat", setores: [], grupo: T },
  { href: "/admin/ponto", rotulo: "Ponto", setores: [], grupo: T },
  { href: "/admin/movimentacoes", rotulo: "Movimentações", setores: ["diretoria"], grupo: T },
  { href: "/admin/notificacoes", rotulo: "Notificações", setores: [], grupo: T },
  { href: "/admin/usuarios", rotulo: "Usuários", setores: ["diretoria"], grupo: T },
  { href: "/admin/auditoria", rotulo: "Auditoria", setores: ["seguranca", "diretoria"], grupo: T },
];

/**
 * Abas de cada tela do menu: as telas novas (que o antigo não tinha) moram
 * dentro da tela-mãe. A primeira aba é a própria tela do menu.
 */
export type Aba = { href: string; rotulo: string; setores: SetorId[] };
export const ABAS_CRM: Record<string, Aba[]> = {
  "/admin/imoveis": [
    { href: "/admin/imoveis", rotulo: "Captação", setores: ["operacoes"] },
    { href: "/admin/crm-antigo", rotulo: "Do CRM antigo", setores: ["operacoes", "comercial"] },
  ],
  "/admin/marketing/fluxo": [
    { href: "/admin/marketing/fluxo", rotulo: "Imóveis para divulgar", setores: ["marketing", "operacoes", "diretoria"] },
    { href: "/admin/marketing/tags", rotulo: "Integrações", setores: ["marketing", "marketing_trafego"] },
  ],
  "/admin/clientes": [
    { href: "/admin/clientes", rotulo: "Clientes", setores: ["comercial"] },
    { href: "/admin/registros/parceiros", rotulo: "Parceiros", setores: ["comercial", "diretoria"] },
    { href: "/admin/registros/documentos-clientes", rotulo: "Documentos", setores: ["comercial", "juridico", "diretoria"] },
  ],
  // Setor 02 Jurídico (documentos do Carlos, 02/12/2026): Painel, Entrada / A conferir,
  // Contratos (quadro e lista por categoria), Documentos (pastas), Prazos e LGPD
  "/admin/juridico": [
    { href: "/admin/juridico", rotulo: "Painel", setores: ["juridico"] },
    { href: "/admin/juridico/entrada", rotulo: "A conferir", setores: ["juridico", "diretoria"] },
    { href: "/admin/juridico/contratos", rotulo: "Contratos", setores: ["juridico", "comercial", "operacoes", "diretoria"] },
    { href: "/admin/juridico/editor", rotulo: "Editor de documentos", setores: ["juridico", "comercial", "operacoes", "diretoria"] },
    { href: "/admin/juridico/assinaturas", rotulo: "Assinaturas", setores: ["juridico", "comercial", "diretoria"] },
    { href: "/admin/juridico/pastas", rotulo: "Documentos (pastas)", setores: ["juridico", "diretoria"] },
    { href: "/admin/juridico/modelos", rotulo: "Modelos e cláusulas", setores: ["juridico", "diretoria"] },
    { href: "/admin/juridico/prazos", rotulo: "Prazos e vencimentos", setores: ["juridico", "diretoria"] },
    { href: "/admin/juridico/lgpd", rotulo: "LGPD", setores: ["juridico"] },
    { href: "/admin/registros/contratos", rotulo: "Cadastrar contrato", setores: ["juridico", "comercial", "operacoes", "diretoria"] },
  ],
  "/admin/leads": [
    { href: "/admin/leads", rotulo: "Leads", setores: ["comercial"] },
    { href: "/admin/funil", rotulo: "Funil", setores: ["comercial"] },
    { href: "/admin/cadastros-parados", rotulo: "Cadastros parados", setores: ["comercial", "financeiro"] },
  ],
  "/admin/agenda-setores": [
    { href: "/admin/agenda-setores", rotulo: "Agenda", setores: [] },
    { href: "/admin/agenda", rotulo: "Visitas e retornos", setores: ["comercial"] },
    { href: "/admin/tarefas", rotulo: "Tarefas", setores: [] },
    { href: "/admin/crm", rotulo: "Funis dos setores", setores: [] },
  ],
  "/admin/financeiro": [
    { href: "/admin/financeiro", rotulo: "Visão geral", setores: ["financeiro"] },
    { href: "/admin/registros/despesas", rotulo: "Despesas", setores: ["financeiro", "diretoria"] },
    { href: "/admin/financeiro/caixa", rotulo: "Caixa", setores: ["financeiro", "diretoria"] },
    { href: "/admin/financeiro/resultado", rotulo: "Resultado", setores: ["financeiro", "diretoria"] },
  ],
  "/admin/comissoes": [
    { href: "/admin/comissoes", rotulo: "Comissões", setores: ["financeiro"] },
    { href: "/admin/registros/comissoes-avulsas", rotulo: "Avulsas", setores: ["financeiro", "diretoria"] },
  ],
};

/**
 * Tela do menu (mãe) de uma aba, para acender o item certo no menu e mostrar as abas.
 * Vence o endereço mais específico: "/admin/financeiro/imovel" é o Financ. Imóvel
 * (item do menu), não uma aba do Financ. Empresa ("/admin/financeiro").
 */
export function maeDaAba(caminho: string): string | null {
  const casa = (h: string) => caminho === h || caminho.startsWith(h + "/");
  let melhor: { mae: string | null; tam: number } = { mae: null, tam: 0 };
  for (const [mae, abas] of Object.entries(ABAS_CRM))
    for (const a of abas) if (casa(a.href) && a.href.length > melhor.tam) melhor = { mae, tam: a.href.length };
  for (const i of MENU_CRM) if (casa(i.href) && i.href.length > melhor.tam) melhor = { mae: ABAS_CRM[i.href] ? i.href : null, tam: i.href.length };
  return melhor.mae;
}

/** Abas visíveis para quem tem estes setores (Diretoria vê todas). */
export function abasPara(mae: string, setores: SetorId[]): Aba[] {
  return (ABAS_CRM[mae] ?? []).filter((a) => a.setores.length === 0 || a.setores.some((s) => setores.includes(s)));
}

/**
 * Telas que moram no CRM: somem do menu do Sistema completo. Chat da equipe,
 * ponto, notificações, tarefas e os CRMs dos setores são de todos e ficam nos
 * dois painéis.
 */
export const TELAS_CRM = new Set(
  [...MENU_CRM.map((i) => i.href), ...Object.values(ABAS_CRM).flat().map((a) => a.href)]
    .filter((h) => !["/admin/chat", "/admin/ponto", "/admin/notificacoes", "/admin/crm", "/admin/tarefas", "/admin/agenda-setores",
      "/admin/registros/despesas", "/admin/financeiro/caixa", "/admin/financeiro/resultado", "/admin/marketing/tags"].includes(h))
);

/**
 * Áreas inteiras do CRM (pedido do Stenio, 30/11/2026: "tudo o que é de CRM
 * de atendimento deve sair do sistema geral"): o Atendimento e todas as suas
 * telas (Contatos, Macros, Agentes IA, Central de Ajuda, Relatórios e
 * Configurações, inclusive o "Menu do WhatsApp e recepção").
 */
const AREAS_CRM = ["/admin/atendimento"];

/** A tela é do CRM? Vale para o item do menu e para a página aberta. */
export function ehTelaCrm(href: string): boolean {
  return TELAS_CRM.has(href) || AREAS_CRM.some((a) => href === a || href.startsWith(a + "/"));
}

/** Menu do CRM de quem tem estes setores. */
export function menuCrm(setores: SetorId[]): ItemCrm[] {
  return MENU_CRM.filter((i) => i.setores.length === 0 || i.setores.some((s) => setores.includes(s)));
}

/**
 * Colaborador (quem não é da Diretoria) não vê os três painéis: entra direto
 * no painel do setor dele, com um menu só das telas dos setores em que atua
 * (áudio do Carlos, 02/12/2026 11h27: "o colaborador tem que ter a visão
 * somente do CRM de utilização dele, a aba dele").
 */
export const ehColaborador = (setores: SetorId[]) => !setores.includes("diretoria");
export const inicioColaborador = (setores: SetorId[]) => (setores.length ? `/admin/setor/${setores[0]}` : "/admin/tarefas");
