/**
 * Rótulos do CRM da Arini Negócios (lib/types.ts de lá) adaptados aos dados do
 * Arini Brasil. O status de verdade é o do Arini Brasil (properties.status +
 * marketing_status); aqui ele ganha o nome e a cor que o CRM antigo mostrava.
 */

export const PROPERTY_TYPE_LABELS: Record<string, string> = {
  casa: "Casa", apartamento: "Apartamento", lote: "Lote", terreno: "Terreno", loteamento: "Loteamento",
  fazenda: "Fazenda", sitio: "Sítio", chacara: "Chácara", rancho: "Rancho", comercial: "Comercial",
  galpao: "Galpão", rural: "Rural", urbano: "Urbano", outros: "Outros",
};
/** Tipos do antigo que são terra (área em hectares, imóvel rural aqui). */
export const TIPOS_RURAIS = ["rural", "terreno", "fazenda", "sitio", "chacara", "rancho"];

export const CATEGORY_LABELS: Record<string, string> = {
  venda: "Venda", locacao: "Aluguel", venda_locacao: "Venda / Aluguel", rural: "Rural", arrendamento: "Arrendamento", leilao: "Leilão",
};

/** Etapa do imóvel no vocabulário do CRM antigo. */
export type EtapaImovel =
  | "rascunho" | "aguardando_aprovacao_captacao" | "corrigir" | "aprovado_captacao" | "em_marketing"
  | "aguardando_aprovacao_marketing" | "publicado" | "reservado" | "vendido" | "suspenso" | "inativo";

export const STATUS_LABELS: Record<EtapaImovel, string> = {
  rascunho: "Rascunho",
  aguardando_aprovacao_captacao: "Aguardando Aprovação (Captação)",
  corrigir: "Correção pedida",
  aprovado_captacao: "Aprovado pela Administração",
  em_marketing: "Em Marketing",
  aguardando_aprovacao_marketing: "Aguardando Aprovação (Marketing)",
  publicado: "Publicado",
  reservado: "Reservado",
  vendido: "Vendido",
  suspenso: "Suspenso",
  inativo: "Inativo",
};

export const STATUS_VARIANT: Record<EtapaImovel, "default" | "muted" | "success" | "warning" | "gold" | "danger"> = {
  rascunho: "muted", aguardando_aprovacao_captacao: "warning", corrigir: "danger", aprovado_captacao: "gold",
  em_marketing: "default", aguardando_aprovacao_marketing: "warning", publicado: "success", reservado: "gold",
  vendido: "success", suspenso: "danger", inativo: "danger",
};

/** Status do Arini Brasil (+ fluxo do Marketing) → etapa do CRM antigo. */
export function etapaDoImovel(status: string, marketing: string | null | undefined): EtapaImovel {
  switch (status) {
    case "rascunho": return "rascunho";
    case "pendente": case "em_analise": return "aguardando_aprovacao_captacao";
    case "correcao": return "corrigir";
    case "aprovado":
      if (marketing === "aguardando_aprovacao") return "aguardando_aprovacao_marketing";
      if (marketing && marketing !== "aprovado") return "em_marketing";
      return "aprovado_captacao";
    case "publicado": return "publicado";
    case "em_negociacao": return "reservado";
    case "vendido": case "historico": return "vendido";
    case "suspenso": return "suspenso";
    default: return "inativo";
  }
}

/** Filtro de etapa do antigo → status do Arini Brasil. */
export const STATUS_DA_ETAPA: Record<EtapaImovel, string[]> = {
  rascunho: ["rascunho"], aguardando_aprovacao_captacao: ["pendente", "em_analise"], corrigir: ["correcao"],
  aprovado_captacao: ["aprovado"], em_marketing: ["aprovado"], aguardando_aprovacao_marketing: ["aprovado"],
  publicado: ["publicado"], reservado: ["em_negociacao"], vendido: ["vendido", "historico"], suspenso: ["suspenso"],
  inativo: ["inativo", "reprovado"],
};

// ===== Leads (oportunidades do Arini Brasil, nas colunas do kanban antigo) =====
export type LeadStage = "novo" | "atendimento" | "agendado" | "visitou" | "proposta" | "negociacao" | "fechado" | "perdido" | "pos_venda";

export const LEAD_STAGES: { key: LeadStage; label: string; color: string; etapa: string }[] = [
  { key: "novo", label: "Novo", color: "bg-blue-500", etapa: "novo_lead" },
  { key: "atendimento", label: "Em Atendimento", color: "bg-indigo-500", etapa: "em_atendimento" },
  { key: "agendado", label: "Agendado", color: "bg-purple-500", etapa: "visita_agendada" },
  { key: "visitou", label: "Visitou", color: "bg-pink-500", etapa: "visitou" },
  { key: "proposta", label: "Proposta", color: "bg-yellow-500", etapa: "proposta_enviada" },
  { key: "negociacao", label: "Negociação", color: "bg-orange-500", etapa: "negociacao" },
  { key: "fechado", label: "Fechado", color: "bg-emerald-500", etapa: "fechado" },
  { key: "perdido", label: "Perdido", color: "bg-red-500", etapa: "perdido" },
  { key: "pos_venda", label: "Pós-venda", color: "bg-teal-500", etapa: "pos_venda" },
];

/** Etapa do funil do Arini Brasil → coluna do kanban do antigo. */
export function colunaDaEtapa(etapa: string): LeadStage {
  switch (etapa) {
    case "novo_lead": return "novo";
    case "primeiro_contato": case "qualificacao": case "em_atendimento": return "atendimento";
    case "visita_agendada": return "agendado";
    case "visitou": return "visitou";
    case "proposta_enviada": case "contraproposta": return "proposta";
    case "negociacao": case "aceite": case "contrato": return "negociacao";
    case "fechado": return "fechado";
    case "pos_venda": return "pos_venda";
    default: return "perdido";
  }
}

export const ORIGENS_LEAD: Record<string, string> = {
  instagram: "Instagram", facebook: "Facebook", site: "Site", pagina: "Página do imóvel", mapa: "Mapa", whatsapp: "WhatsApp",
  ligacao: "Ligação", indicacao: "Indicação", trafego_pago: "Tráfego pago", placa: "Placa", portal: "Portal", tiktok: "TikTok",
  messenger: "Messenger", telegram: "Telegram", email: "E-mail", balcao: "Balcão", importacao: "Importação", outros: "Outros",
};

/** Nome do setor do Arini Brasil, como aparecia o setor no CRM antigo. */
export const SETOR_LABEL: Record<string, string> = {
  diretoria: "Diretoria", operacoes: "Operações (Captação)", comercial: "Comercial (Recepção / Leads)", financeiro: "Financeiro",
  juridico: "Jurídico", marketing: "Marketing", marketing_trafego: "Marketing · Tráfego", cartografia: "Cartografia",
  suporte: "Suporte", seguranca: "Segurança", captacao: "Captação", administrativo: "Administrativo imobiliário", recepcao: "Recepção", locacao: "Locação",
};
