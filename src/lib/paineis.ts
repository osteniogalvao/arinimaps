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
 * Blocos do menu do CRM, na ordem de uso: o que se usa a toda hora primeiro,
 * as áreas de trabalho no meio e a gestão e as configurações no fim. O Chat e
 * a Caixa de entrada ficam no painel do Atendimento.
 */
export const GRUPOS_CRM: { id: GrupoCrm; titulo: string | null }[] = [
  { id: "topo", titulo: null },
  { id: "dia", titulo: "Meu dia" },
  { id: "comercial", titulo: "Comercial" },
  { id: "imoveis", titulo: "Imóveis e marketing" },
  { id: "juridico", titulo: "Jurídico" },
  { id: "financeiro", titulo: "Financeiro" },
  { id: "gestao", titulo: "Gestão e configurações" },
];

/**
 * Menu do CRM, com as telas equivalentes às do CRM da Arini Negócios e os
 * mesmos setores que cada página exige.
 */
export const MENU_CRM: ItemCrm[] = [
  // o Chat e a Caixa de entrada moram no painel do Atendimento (01/12/2026)
  { href: "/admin/painel-crm", rotulo: "Dashboard", setores: [], grupo: "topo" },
  { href: "/admin/notificacoes", rotulo: "Notificações", setores: [], grupo: "topo" },
  // meu dia
  { href: "/admin/tarefas", rotulo: "Tarefas", setores: [], grupo: "dia" },
  // auditoria 01/12/2026: no antigo a Agenda era de todos os setores
  { href: "/admin/agenda-setores", rotulo: "Agenda", setores: [], grupo: "dia" },
  // áudio do Carlos, 01/12/2026: cada setor com o seu CRM, delegar e receber automático
  { href: "/admin/crm", rotulo: "CRMs dos setores", setores: [], grupo: "dia" },
  { href: "/admin/ponto", rotulo: "Bater ponto", setores: [], grupo: "dia" },
  // comercial
  { href: "/admin/leads", rotulo: "Leads", setores: ["comercial"], grupo: "comercial" },
  { href: "/admin/funil", rotulo: "Funil de leads", setores: ["comercial"], grupo: "comercial" },
  // áudio do Carlos, 02/12/2026: quem começou no site e parou no meio
  { href: "/admin/cadastros-parados", rotulo: "Cadastros parados", setores: ["comercial", "financeiro"], grupo: "comercial" },
  { href: "/admin/agenda", rotulo: "Agenda comercial", setores: ["comercial"], grupo: "comercial" },
  { href: "/admin/clientes", rotulo: "Clientes", setores: ["comercial"], grupo: "comercial" },
  { href: "/admin/corretores", rotulo: "Corretores", setores: ["comercial", "diretoria"], grupo: "comercial" },
  // auditoria 01/12/2026 (migration 0184): cadastros do antigo que faltavam
  { href: "/admin/registros/parceiros", rotulo: "Parceiros", setores: ["comercial", "diretoria"], grupo: "comercial" },
  { href: "/admin/registros/documentos-clientes", rotulo: "Docs. de clientes", setores: ["comercial", "juridico", "diretoria"], grupo: "comercial" },
  // imóveis e marketing
  { href: "/admin/imoveis", rotulo: "Captação", setores: ["operacoes"], grupo: "imoveis" },
  { href: "/admin/consulta-imoveis", rotulo: "Imóveis", setores: ["comercial", "operacoes", "marketing"], grupo: "imoveis" },
  { href: "/admin/proprietarios", rotulo: "Proprietários", setores: ["operacoes", "comercial", "juridico"], grupo: "imoveis" },
  { href: "/admin/marketing/fluxo", rotulo: "Marketing", setores: ["marketing", "operacoes", "diretoria"], grupo: "imoveis" },
  // auditoria 01/12/2026: "Integrações" do Marketing no antigo (aqui, Tags e pixels)
  { href: "/admin/marketing/tags", rotulo: "Integrações", setores: ["marketing", "marketing_trafego"], grupo: "imoveis" },
  // jurídico
  { href: "/admin/juridico", rotulo: "Jurídico", setores: ["juridico"], grupo: "juridico" },
  { href: "/admin/registros/contratos", rotulo: "Contratos", setores: ["juridico", "comercial", "operacoes", "diretoria"], grupo: "juridico" },
  { href: "/admin/aprovacoes", rotulo: "Aprovações", setores: ["diretoria"], grupo: "juridico" },
  // financeiro
  { href: "/admin/financeiro/imovel", rotulo: "Financ. Imóvel", setores: ["financeiro"], grupo: "financeiro" },
  { href: "/admin/financeiro", rotulo: "Financ. Empresa", setores: ["financeiro"], grupo: "financeiro" },
  // auditoria 01/12/2026: despesas, caixa e resultado eram do Financ. Empresa do antigo
  { href: "/admin/registros/despesas", rotulo: "Despesas", setores: ["financeiro", "diretoria"], grupo: "financeiro" },
  { href: "/admin/financeiro/caixa", rotulo: "Caixa", setores: ["financeiro", "diretoria"], grupo: "financeiro" },
  { href: "/admin/financeiro/resultado", rotulo: "Resultado", setores: ["financeiro", "diretoria"], grupo: "financeiro" },
  { href: "/admin/comissoes", rotulo: "Comissões", setores: ["financeiro"], grupo: "financeiro" },
  { href: "/admin/registros/comissoes-avulsas", rotulo: "Comissões avulsas", setores: ["financeiro", "diretoria"], grupo: "financeiro" },
  { href: "/admin/financeiro/alugueis", rotulo: "Aluguéis", setores: ["financeiro", "diretoria"], grupo: "financeiro" },
  // gestão e configurações (por último)
  { href: "/admin/relatorios", rotulo: "Relatórios", setores: ["diretoria"], grupo: "gestao" },
  { href: "/admin/movimentacoes", rotulo: "Movimentações", setores: ["diretoria"], grupo: "gestao" },
  { href: "/admin/usuarios", rotulo: "Usuários", setores: ["diretoria"], grupo: "gestao" },
  { href: "/admin/auditoria", rotulo: "Auditoria", setores: ["seguranca", "diretoria"], grupo: "gestao" },
  { href: "/admin/crm-antigo", rotulo: "CRM antigo", setores: ["operacoes", "comercial"], grupo: "gestao" },
];

/**
 * Telas que moram no CRM: somem do menu do Sistema completo. Chat da equipe,
 * ponto, notificações, tarefas e os CRMs dos setores são de todos e ficam nos
 * dois painéis.
 */
export const TELAS_CRM = new Set(
  MENU_CRM.map((i) => i.href).filter((h) => !["/admin/chat", "/admin/ponto", "/admin/notificacoes", "/admin/crm", "/admin/tarefas", "/admin/agenda-setores",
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
