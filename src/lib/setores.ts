/**
 * Setores da Matriz (Central Arini).
 *
 * Um setor novo = uma entrada aqui. O menu lateral, o painel da Matriz, a
 * atribuição de equipe e a trava de acesso saem deste registro, então nome,
 * telas e permissão nunca ficam fora de sincronia.
 *
 * Regra de acesso: a diretoria (`admin_central`) entra em tudo; os demais
 * membros da equipe entram só nos setores listados em `profiles.setores`.
 * A trava é no servidor (exigirSetor / temSetor) — esconder o item do menu é
 * só conveniência, não segurança.
 */
export type SetorId =
  | "diretoria" | "operacoes" | "comercial" | "financeiro" | "juridico"
  | "marketing" | "marketing_trafego" | "cartografia" | "suporte" | "seguranca"
  | "captacao" | "administrativo" | "recepcao" | "locacao";

export type ItemMenu = { href: string; rotulo: string; icone: string };

export type Setor = {
  id: SetorId;
  nome: string;
  descricao: string;
  icone: string;
  /** página inicial do setor */
  href: string;
  itens: ItemMenu[];
  /**
   * Telas do dia a dia do setor: aparecem primeiro, nesta ordem, na lista do
   * setor no menu lateral (como no CRM da Arini Negócios Imobiliários, onde
   * cada setor é uma lista simples de telas). Áudios do Carlos de 24 e
   * 25/11/2026.
   */
  principais: string[];
};

export const SETORES: Setor[] = [
  {
    id: "operacoes", nome: "Operações", icone: "▦", href: "/admin/operacoes",
    principais: ["/admin/operacoes", "/admin/imoveis", "/admin/proprietarios", "/admin/cadastros"],
    descricao: "Análise de anúncios, conferência de documentos e aprovação de cadastros.",
    itens: [
      { href: "/admin/captacao", rotulo: "Captação", icone: "◫" },
      { href: "/admin/imoveis/disponibilidade", rotulo: "Disponibilidade dos imóveis", icone: "◫" },
      { href: "/admin/aprovacoes/imoveis", rotulo: "Aprovações de imóveis", icone: "◫" },
      { href: "/admin/juridico/imoveis", rotulo: "Pareceres por imóvel", icone: "◫" },
      { href: "/admin/crm-antigo", rotulo: "Cadastros importados", icone: "◫" },
      { href: "/admin/operacoes", rotulo: "Indicadores", icone: "◫" },
      { href: "/admin/imoveis", rotulo: "Imóveis", icone: "▦" },
      { href: "/admin/proprietarios", rotulo: "Proprietários", icone: "☺" },
      { href: "/admin/cadastros", rotulo: "Cadastros", icone: "✓" },
    ],
  },
  {
    id: "comercial", nome: "Comercial", icone: "⇉", href: "/admin/comercial",
    principais: ["/admin/funil", "/admin/leads", "/admin/cadastros-parados", "/admin/consulta-imoveis", "/admin/agenda", "/admin/clientes"],
    descricao: "Leads, funil de negociação, visitas, propostas e parceiros.",
    itens: [
      { href: "/admin/leads/quadro", rotulo: "Quadro de leads", icone: "◫" },
      { href: "/admin/consulta-imoveis/catalogo", rotulo: "Consulta do catálogo", icone: "◫" },
      { href: "/admin/crm-antigo", rotulo: "Cadastros importados", icone: "◫" },
      { href: "/admin/comercial", rotulo: "Indicadores", icone: "◫" },
      { href: "/admin/funil", rotulo: "Funil comercial", icone: "⇉" },
      { href: "/admin/empreendimentos", rotulo: "Espelho de vendas", icone: "▦" },
      { href: "/admin/leads", rotulo: "Leads", icone: "◎" },
      { href: "/admin/cadastros-parados", rotulo: "Cadastros parados", icone: "◌" },
      { href: "/admin/consulta-imoveis", rotulo: "Consulta de imóveis", icone: "⌕" },
      { href: "/admin/agenda", rotulo: "Agenda comercial", icone: "◷" },
      { href: "/admin/clientes", rotulo: "Carteira de clientes", icone: "☺" },
      { href: "/admin/corretores", rotulo: "Corretores e metas", icone: "◎" },
      { href: "/admin/rodizio", rotulo: "Rodízio de leads", icone: "⟳" },
      { href: "/admin/comercial/relatorios", rotulo: "Relatórios comerciais", icone: "▤" },
      { href: "/admin/comercial/configurar", rotulo: "Ajustes do CRM", icone: "⚙" },
      { href: "/admin/demandas", rotulo: "Demandas sem imóvel", icone: "⌖" },
      { href: "/admin/organizacoes", rotulo: "Organizações", icone: "▣" },
    ],
  },
  {
    id: "financeiro", nome: "Financeiro", icone: "$", href: "/admin/financeiro",
    principais: ["/admin/financeiro", "/admin/comissoes", "/admin/mensalidades", "/admin/financeiro/caixa", "/admin/financeiro/alugueis"],
    descricao: "Comissões, mensalidades, faturas e receita por mês.",
    itens: [
      { href: "/admin/financeiro/imovel", rotulo: "Financeiro do imóvel", icone: "◫" },
      { href: "/admin/financeiro", rotulo: "Indicadores", icone: "◫" },
      { href: "/admin/comissoes", rotulo: "Comissões", icone: "％" },
      { href: "/admin/mensalidades", rotulo: "Mensalidades", icone: "$" },
      { href: "/admin/financeiro/caixa", rotulo: "Caixa e contas", icone: "$" },
      { href: "/admin/financeiro/alugueis", rotulo: "Aluguéis", icone: "⌂" },
      { href: "/admin/registros/despesas", rotulo: "Despesas", icone: "−" },
      { href: "/admin/financeiro/resultado", rotulo: "Resultado e contabilidade", icone: "▤" },
      { href: "/admin/planos/painel", rotulo: "Painel de planos", icone: "◧" },
      { href: "/admin/registros/notas-fiscais", rotulo: "Notas fiscais", icone: "▧" },
      { href: "/admin/registros/lancamentos", rotulo: "Lançamentos", icone: "≡" },
      { href: "/admin/registros/fornecedores", rotulo: "Fornecedores", icone: "☺" },
      { href: "/admin/registros/centros-custo", rotulo: "Centros de custo", icone: "◩" },
      { href: "/admin/registros/plano-contas", rotulo: "Plano de contas", icone: "#" },
    ],
  },
  {
    id: "juridico", nome: "Jurídico", icone: "⚖", href: "/admin/juridico",
    principais: ["/admin/juridico", "/admin/juridico/lgpd", "/admin/registros/contratos-locacao"],
    descricao: "Termos e aceites, autorizações de venda, contratos e pedidos de titulares (LGPD).",
    itens: [
      { href: "/admin/juridico/imoveis", rotulo: "Análise dos imóveis", icone: "◫" },
      { href: "/admin/financeiro/alugueis", rotulo: "Aluguéis", icone: "◫" },
      { href: "/admin/juridico", rotulo: "Indicadores", icone: "◫" },
      { href: "/admin/juridico/lgpd", rotulo: "Pedidos LGPD", icone: "⛨" },
      { href: "/admin/registros/contratos-locacao", rotulo: "Contratos de locação", icone: "⌂" },
    ],
  },
  {
    id: "marketing", nome: "Marketing · Produção", icone: "✦", href: "/admin/marketing",
    principais: ["/admin/marketing", "/admin/marketing/fluxo", "/admin/registros/publicacoes", "/admin/marketing/comunicados"],
    descricao: "Origem dos leads, imóveis mais procurados, materiais de divulgação e vitrine do site.",
    itens: [
      { href: "/admin/marketing/producao", rotulo: "Pautas e calendário", icone: "◫" },
      { href: "/admin/marketing/imoveis", rotulo: "Produção por imóvel", icone: "◫" },
      { href: "/admin/marketing", rotulo: "Indicadores", icone: "◫" },
      { href: "/admin/marketing/fluxo", rotulo: "Imóveis para divulgar", icone: "⇢" },
      { href: "/admin/marketing/comunicados", rotulo: "Comunicados da Matriz", icone: "✉" },
      { href: "/admin/marketing/divulgadores", rotulo: "Programa de divulgadores", icone: "◫" },
      { href: "/admin/marketing/integracoes", rotulo: "Integrações", icone: "◫" },
      { href: "/admin/marketing/tags", rotulo: "Tags e pixels", icone: "</>" },
      { href: "/admin/ranking", rotulo: "Ranking de imóveis", icone: "★" },
      { href: "/admin/registros/publicacoes", rotulo: "Central de publicação", icone: "↗" },
      { href: "/admin/conhecimento", rotulo: "Conhecimento e IA", icone: "✎" },
    ],
  },
  {
    id: "marketing_trafego", nome: "Marketing · Tráfego", icone: "◢", href: "/admin/marketing/trafego",
    principais: ["/admin/marketing/trafego", "/admin/registros/campanhas", "/admin/marketing/tags"],
    descricao: "Planejamento de campanhas, investimento, conversão e resultados.",
    itens: [
      { href: "/admin/marketing/trafego", rotulo: "Tráfego e resultados", icone: "◢" },
      { href: "/admin/registros/campanhas", rotulo: "Campanhas", icone: "◎" },
      { href: "/admin/marketing/tags", rotulo: "Tags e pixels", icone: "</>" },
    ],
  },
  {
    id: "cartografia", nome: "Cartografia e dados", icone: "🗺", href: "/admin/cartografia",
    principais: ["/admin/cartografia", "/admin/cartografia/solicitacoes", "/admin/regioes", "/admin/car"],
    descricao: "Plantas urbanas, malha do CAR, municípios e fontes oficiais.",
    itens: [
      { href: "/admin/cartografia", rotulo: "Cartografia", icone: "🗺" },
      { href: "/admin/cartografia/solicitacoes", rotulo: "Solicitações cartográficas", icone: "⚑" },
      { href: "/admin/regioes", rotulo: "Regiões e CAR", icone: "⊕" },
      { href: "/admin/car", rotulo: "CAR: importação e cobertura", icone: "⇪" },
      { href: "/admin/fontes", rotulo: "Fontes oficiais", icone: "⇄" },
    ],
  },
  {
    id: "suporte", nome: "Suporte", icone: "☏", href: "/admin/suporte",
    principais: ["/admin/suporte"],
    descricao: "Chamados de usuários e visitantes, com histórico da conversa.",
    itens: [
      { href: "/admin/suporte", rotulo: "Chamados", icone: "☏" },
    ],
  },
  {
    id: "seguranca", nome: "Segurança", icone: "⛨", href: "/admin/seguranca",
    principais: ["/admin/seguranca", "/admin/seguranca/revisao", "/admin/auditoria"],
    descricao: "Acessos, tentativas de login, segundo fator e trilha de auditoria.",
    itens: [
      { href: "/admin/seguranca", rotulo: "Acessos e eventos", icone: "⛨" },
      { href: "/admin/seguranca/revisao", rotulo: "Revisão de acessos", icone: "☑" },
      { href: "/admin/auditoria-imobiliaria", rotulo: "Auditoria imobiliária", icone: "⧉" },
      { href: "/admin/auditoria", rotulo: "Auditoria", icone: "⧉" },
    ],
  },
  {
    id: "captacao", nome: "Captação", icone: "◫", href: "/admin/captacao",
    principais: ["/admin/captacao", "/admin/captacao/novo"],
    descricao: "Cadastro, fotos e acompanhamento dos imóveis do captador.",
    itens: [
      { href: "/admin/captacao", rotulo: "Carteira do captador", icone: "◫" },
      { href: "/admin/captacao/novo", rotulo: "Nova captação", icone: "◫" },
      { href: "/admin/consulta-imoveis/catalogo", rotulo: "Consulta de imóveis", icone: "⌕" },
    ],
  },
  {
    id: "recepcao", nome: "Recepção", icone: "◫", href: "/admin/leads/quadro",
    principais: ["/admin/atendimento", "/admin/leads/quadro", "/admin/consulta-imoveis/catalogo"],
    descricao: "Primeiro atendimento, consulta de imóveis e acompanhamento dos leads.",
    itens: [
      { href: "/admin/atendimento", rotulo: "Atendimento", icone: "◫" },
      { href: "/admin/leads/quadro", rotulo: "Quadro de leads", icone: "◫" },
      { href: "/admin/consulta-imoveis/catalogo", rotulo: "Consulta de imóveis", icone: "◫" },
    ],
  },
  {
    id: "administrativo", nome: "Administrativo imobiliário", icone: "◫", href: "/admin/imoveis/disponibilidade",
    principais: ["/admin/imoveis/disponibilidade", "/admin/captacao", "/admin/marketing/imoveis"],
    descricao: "Gestão de cadastros, disponibilidade, aprovações e documentos da imobiliária.",
    itens: [
      { href: "/admin/auditoria-imobiliaria", rotulo: "Auditoria imobiliária", icone: "⧉" },
      { href: "/admin/proprietarios", rotulo: "Proprietários", icone: "☺" },
      { href: "/admin/historico-negocios", rotulo: "Histórico da imobiliária", icone: "◫" },
      { href: "/admin/financeiro/empresarial", rotulo: "Financeiro empresarial", icone: "$" },
      { href: "/admin/financeiro/imovel", rotulo: "Financeiro por imóvel", icone: "$" },
      { href: "/admin/financeiro/comissoes", rotulo: "Comissões", icone: "$" },
      { href: "/admin/registros/despesas", rotulo: "Lançar despesa", icone: "$" },
      { href: "/admin/financeiro/despesas-importadas", rotulo: "Despesas importadas", icone: "$" },
      { href: "/admin/imoveis/disponibilidade", rotulo: "Disponibilidade", icone: "◫" },
      { href: "/admin/captacao", rotulo: "Captações", icone: "◫" },
      { href: "/admin/marketing/producao", rotulo: "Pautas e calendário", icone: "◫" },
      { href: "/admin/marketing/imoveis", rotulo: "Marketing dos imóveis", icone: "◫" },
      { href: "/admin/aprovacoes/imoveis", rotulo: "Aprovações de imóveis", icone: "◫" },
      { href: "/admin/juridico/imoveis", rotulo: "Análise jurídica", icone: "◫" },
      { href: "/admin/leads/quadro", rotulo: "Quadro de leads", icone: "◫" },
      { href: "/admin/clientes", rotulo: "Clientes", icone: "◫" },
      { href: "/admin/financeiro/alugueis", rotulo: "Aluguéis", icone: "◫" },
    ],
  },
  {
    id: "locacao", nome: "Locação", icone: "◫", href: "/admin/financeiro/alugueis",
    principais: ["/admin/financeiro/alugueis", "/admin/registros/contratos-locacao"],
    descricao: "Contratos de locação, parcelas e repasses.",
    itens: [
      { href: "/admin/financeiro/alugueis", rotulo: "Aluguéis", icone: "◫" },
      { href: "/admin/registros/contratos-locacao", rotulo: "Contratos de locação", icone: "◫" },
    ],
  },
  {
    id: "diretoria", nome: "Diretoria", icone: "◈", href: "/admin/relatorios",
    principais: ["/admin/aprovacoes", "/admin/relatorios", "/admin/usuarios", "/admin/atendimento/configurar", "/admin/automacoes"],
    descricao: "Indicadores gerais, equipe, regras comerciais e configurações do sistema.",
    itens: [
      { href: "/admin/marketing/integracoes", rotulo: "Integrações", icone: "◫" },
      { href: "/admin/painel-crm", rotulo: "Indicadores do CRM", icone: "◫" },
      { href: "/admin/aprovacoes/imoveis", rotulo: "Aprovações dos imóveis", icone: "◫" },
      { href: "/admin/movimentacoes", rotulo: "Movimentações", icone: "◫" },
      { href: "/admin/aprovacoes", rotulo: "Aprovações", icone: "✓" },
      { href: "/admin/relatorios", rotulo: "Relatórios", icone: "▤" },
      { href: "/admin/usuarios", rotulo: "Equipe e usuários", icone: "☺" },
      { href: "/admin/atendimento/configurar", rotulo: "Menu do WhatsApp e recepção", icone: "☰" },
      { href: "/admin/automacoes", rotulo: "Automações", icone: "⚙" },
      { href: "/admin/capacidade", rotulo: "Capacidade da equipe", icone: "◔" },
      { href: "/admin/ponto/equipe", rotulo: "Ponto da equipe", icone: "◷" },
      { href: "/admin/planos", rotulo: "Planos e nichos", icone: "◧" },
      { href: "/admin/planos/painel", rotulo: "Painel de planos", icone: "▤" },
      { href: "/admin/configuracoes", rotulo: "Configurações", icone: "⚙" },
    ],
  },
];

export const SETOR_IDS = SETORES.map((s) => s.id);
export const setorPorId = (id: string) => SETORES.find((s) => s.id === id) ?? null;

/** Setores que o membro enxerga. Diretoria: todos. */
export function setoresDe(role: string, setores: string[] | null | undefined): SetorId[] {
  if (role === "admin_central") return SETOR_IDS;
  return SETOR_IDS.filter((id) => id !== "diretoria" && (setores ?? []).includes(id));
}

export const PRIORIDADE_LABEL: Record<string, string> = { baixa: "Baixa", normal: "Normal", alta: "Alta" };
export const TAREFA_STATUS_LABEL: Record<string, string> = {
  aberta: "Aberta", andamento: "Em andamento", aguardando: "Aguardando terceiros", bloqueada: "Bloqueada",
  concluida: "Concluída", cancelada: "Cancelada",
};
/** Origem da tarefa (migration 0065): quem a criou. */
export const TAREFA_ORIGEM_LABEL: Record<string, string> = {
  manual: "Criada pela equipe", encaminhada: "Encaminhada por outro setor", automatica: "Gerada pelo sistema",
};
export const TAREFA_STATUS_ABERTOS = ["aberta", "andamento", "aguardando", "bloqueada"];
