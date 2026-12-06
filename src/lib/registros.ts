/**
 * Cadastros da Central (Central de CRMs, etapas 2 em diante).
 *
 * Um cadastro novo = uma entrada aqui. A tela (/admin/registros/[recurso]), a
 * API (/api/admin/registros/[recurso]), a validação e a trava de acesso saem
 * deste registro, então campo, permissão e tela nunca ficam fora de sincronia.
 * Fluxos com regra própria (aprovar despesa, emitir nota) entram como `acoes`,
 * tratadas na API por recurso.
 *
 * Arquivo sem dependência de servidor: o componente da tela também o lê.
 */
import type { SetorId } from "@/lib/setores";

export const PAPEIS_IMOVEL: [string, string][] = [
  ["comprador", "Comprador"], ["vendedor", "Vendedor"], ["locatario", "Locatário"], ["locador", "Locador"],
  ["proprietario", "Proprietário"], ["fornecedor", "Fornecedor"], ["parceiro", "Parceiro"],
  ["investidor", "Investidor"], ["outro", "Outro"],
];

export type TipoCampo =
  | "texto" | "textarea" | "numero" | "dinheiro" | "data" | "datahora"
  | "select" | "bool" | "membro" | "ref" | "email" | "telefone";

export type Campo = {
  nome: string;
  rotulo: string;
  tipo: TipoCampo;
  obrigatorio?: boolean;
  /** select: [valor, rótulo] */
  opcoes?: [string, string][];
  /** ref: tabela e coluna mostrada */
  ref?: { tabela: string; rotulo: string; filtroAtivo?: boolean; filtro?: { coluna: string; valores: string[] }; extra?: string };
  /** aparece como coluna na lista */
  lista?: boolean;
  /** não aparece no formulário (preenchido pelo sistema) */
  sistema?: boolean;
  /** só no formulário de criação */
  soCriar?: boolean;
  ajuda?: string;
  padrao?: string | number | boolean;
};

export type Acao = {
  id: string;
  rotulo: string;
  /** status em que a ação aparece */
  quando: string[];
  pedeMotivo?: boolean;
  pergunta?: string;
  tom?: "verde" | "critico" | "neutro";
  /** só quem atua nestes setores vê a ação */
  setores?: SetorId[];
};

export type Recurso = {
  id: string;
  tabela: string;
  titulo: string;
  singular: string;
  eyebrow: string;
  descricao: string;
  ler: SetorId[];
  escrever: SetorId[];
  /** Setores autorizados somente a cadastrar, além dos que podem editar. */
  criarTambem?: SetorId[];
  campos: Campo[];
  ordem: { coluna: string; asc?: boolean };
  /** coluna de status (abas de filtro e ações) */
  status?: { coluna: string; rotulos: Record<string, string>; abertos?: string[]; editaveis?: string[] };
  acoes?: Acao[];
  /** coluna de código mostrada antes do título */
  codigo?: string;
  /** coluna usada como título da linha */
  tituloColuna: string;
  /** coluna preenchida com quem criou */
  autorColuna?: string;
  /** permite excluir (senão só arquiva/cancela) */
  excluir?: boolean;
  /** busca por texto nestas colunas */
  busca?: string[];
};

export const DESPESA_STATUS: Record<string, string> = {
  pendente: "Aguardando aprovação", aprovada: "Aprovada, a pagar", reprovada: "Reprovada", paga: "Paga", cancelada: "Cancelada",
};
export const NF_STATUS: Record<string, string> = {
  rascunho: "Rascunho", enviada: "Enviada à prefeitura", emitida: "Emitida", cancelada: "Cancelada", erro: "Com erro",
  emitindo: "Em emissão", conferir: "Conferir no Asaas",
};

export const RECURSOS: Recurso[] = [
  {
    id: "corretores-equipe", tabela: "crm_corretores_equipe", titulo: "Cadastro de corretores", singular: "corretor", eyebrow: "Administrativo",
    descricao: "Corretores da imobiliária e da rede de parceiros. O vínculo com uma conta existente é opcional.",
    ler: ["administrativo","diretoria"], escrever: ["diretoria"], criarTambem: ["administrativo"], excluir: true,
    tituloColuna: "nome", autorColuna: "criado_por", ordem: {coluna:"nome",asc:true}, busca: ["nome","creci","telefone","email"],
    campos: [
      {nome:"nome",rotulo:"Nome",tipo:"texto",obrigatorio:true}, {nome:"creci",rotulo:"CRECI",tipo:"texto",lista:true},
      {nome:"cpf_cnpj",rotulo:"CPF/CNPJ",tipo:"texto"}, {nome:"telefone",rotulo:"Telefone",tipo:"telefone",lista:true},
      {nome:"email",rotulo:"E-mail",tipo:"email"}, {nome:"usuario_vinculado",rotulo:"Conta existente da equipe",tipo:"membro"},
      {nome:"observacoes",rotulo:"Observações",tipo:"textarea"},
    ],
  },
  {
    id: "clientes-equipe", tabela: "crm_clientes_equipe", titulo: "Cadastro de clientes", singular: "pessoa", eyebrow: "Clientes",
    descricao: "Pessoas e empresas que participam de negócios da imobiliária, inclusive antes da primeira oportunidade.",
    ler: ["administrativo", "juridico", "diretoria"], escrever: ["administrativo", "juridico", "diretoria"],
    tituloColuna: "nome", autorColuna: "criado_por", ordem: { coluna: "nome", asc: true }, busca: ["nome", "telefone", "email", "cpf_cnpj"],
    campos: [
      { nome: "nome", rotulo: "Nome ou razão social", tipo: "texto", obrigatorio: true },
      { nome: "tipo", rotulo: "Tipo", tipo: "select", obrigatorio: true, opcoes: PAPEIS_IMOVEL, padrao: "comprador", lista: true },
      { nome: "cpf_cnpj", rotulo: "CPF ou CNPJ", tipo: "texto" }, { nome: "telefone", rotulo: "Telefone", tipo: "telefone", lista: true },
      { nome: "whatsapp", rotulo: "WhatsApp", tipo: "telefone" }, { nome: "email", rotulo: "E-mail", tipo: "email", lista: true },
      { nome: "endereco", rotulo: "Endereço", tipo: "texto" }, { nome: "cidade", rotulo: "Cidade", tipo: "texto" },
      { nome: "uf", rotulo: "UF", tipo: "texto" }, { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
      { nome: "ativo", rotulo: "Ativo", tipo: "bool", padrao: true, lista: true },
    ],
  },
  {
    id: "despesas", tabela: "despesas", titulo: "Despesas", singular: "despesa", eyebrow: "Financeiro",
    descricao: "Todo gasto entra aqui, passa pela aprovação e, quando pago, vira lançamento contábil sozinho. Acima da alçada, só a Diretoria aprova.",
    ler: ["financeiro", "administrativo", "diretoria"], criarTambem: ["administrativo"], escrever: ["financeiro", "diretoria"],
    codigo: "codigo", tituloColuna: "descricao", autorColuna: "solicitante",
    ordem: { coluna: "created_at" }, busca: ["descricao", "codigo", "documento"],
    status: { coluna: "status", rotulos: DESPESA_STATUS, abertos: ["pendente", "aprovada"] },
    campos: [
      { nome: "descricao", rotulo: "Descrição", tipo: "texto", obrigatorio: true },
      { nome: "valor", rotulo: "Valor", tipo: "dinheiro", obrigatorio: true, lista: true },
      { nome: "categoria_id", rotulo: "Categoria da despesa", tipo: "ref", ref: { tabela: "despesa_categorias", rotulo: "nome", filtroAtivo: true }, lista: true },
      { nome: "fornecedor_id", rotulo: "Fornecedor", tipo: "ref", ref: { tabela: "fornecedores", rotulo: "nome", filtroAtivo: true }, lista: true },
      { nome: "property_id", rotulo: "Imóvel (gasto do imóvel)", tipo: "ref", ref: { tabela: "properties", rotulo: "codigo" },
        ajuda: "Só se o gasto é de um imóvel: aparece no Financeiro do imóvel (migration 0178)." },
      { nome: "centro_custo_id", rotulo: "Centro de custo", tipo: "ref", ref: { tabela: "centros_custo", rotulo: "nome", filtroAtivo: true }, obrigatorio: true, lista: true },
      { nome: "conta_id", rotulo: "Conta", tipo: "ref", ref: { tabela: "plano_contas", rotulo: "nome", filtroAtivo: true } },
      { nome: "conta_bancaria_id", rotulo: "Paga pela conta (caixa)", tipo: "ref", ref: { tabela: "contas_bancarias", rotulo: "nome", filtroAtivo: true }, ajuda: "Vazio: conta principal." },
      { nome: "competencia", rotulo: "Competência", tipo: "data" },
      { nome: "vencimento", rotulo: "Vencimento", tipo: "data", lista: true },
      { nome: "forma_pagamento", rotulo: "Forma de pagamento", tipo: "select",
        opcoes: [["pix", "Pix"], ["boleto", "Boleto"], ["cartao", "Cartão"], ["transferencia", "Transferência"], ["dinheiro", "Dinheiro"]] },
      { nome: "documento", rotulo: "Nº da nota ou recibo do fornecedor", tipo: "texto" },
      { nome: "recorrente", rotulo: "Repete todo mês", tipo: "bool" },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
    ],
    acoes: [
      { id: "aprovar", rotulo: "Aprovar", quando: ["pendente"], tom: "verde" },
      { id: "reprovar", rotulo: "Reprovar", quando: ["pendente"], pedeMotivo: true, tom: "critico" },
      { id: "pagar", rotulo: "Marcar como paga", quando: ["aprovada"], tom: "verde" },
      { id: "cancelar", rotulo: "Cancelar", quando: ["pendente", "aprovada"], pedeMotivo: true },
    ],
  },
  {
    id: "fornecedores", tabela: "fornecedores", titulo: "Fornecedores", singular: "fornecedor", eyebrow: "Financeiro",
    descricao: "Quem recebe os pagamentos da Arini.",
    ler: ["financeiro", "diretoria"], escrever: ["financeiro", "diretoria"],
    tituloColuna: "nome", ordem: { coluna: "nome", asc: true }, busca: ["nome", "cpf_cnpj"],
    campos: [
      { nome: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true },
      { nome: "cpf_cnpj", rotulo: "CPF ou CNPJ", tipo: "texto", lista: true },
      { nome: "email", rotulo: "E-mail", tipo: "email", lista: true },
      { nome: "telefone", rotulo: "Telefone", tipo: "telefone" },
      { nome: "pix", rotulo: "Chave Pix", tipo: "texto" },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
      { nome: "ativo", rotulo: "Ativo", tipo: "bool", padrao: true, lista: true },
    ],
  },
  {
    id: "centros-custo", tabela: "centros_custo", titulo: "Centros de custo", singular: "centro de custo", eyebrow: "Financeiro",
    descricao: "Onde cada despesa pesa. Começa com um por setor.",
    ler: ["financeiro", "diretoria"], escrever: ["diretoria"],
    tituloColuna: "nome", ordem: { coluna: "nome", asc: true },
    campos: [
      { nome: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true },
      { nome: "setor", rotulo: "Setor", tipo: "select", lista: true, opcoes: [
        ["diretoria", "Diretoria"], ["operacoes", "Operações"], ["comercial", "Comercial"], ["financeiro", "Financeiro"],
        ["juridico", "Jurídico"], ["marketing", "Marketing · Produção"], ["marketing_trafego", "Marketing · Tráfego"], ["cartografia", "Cartografia"], ["suporte", "Suporte"], ["seguranca", "Segurança"]] },
      { nome: "ativo", rotulo: "Ativo", tipo: "bool", padrao: true, lista: true },
    ],
  },
  {
    id: "plano-contas", tabela: "plano_contas", titulo: "Plano de contas", singular: "conta", eyebrow: "Financeiro",
    descricao: "As contas usadas nos lançamentos e no arquivo do contador.",
    ler: ["financeiro", "diretoria"], escrever: ["diretoria"],
    codigo: "codigo", tituloColuna: "nome", ordem: { coluna: "codigo", asc: true },
    campos: [
      { nome: "codigo", rotulo: "Código", tipo: "texto", obrigatorio: true },
      { nome: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true },
      { nome: "tipo", rotulo: "Tipo", tipo: "select", obrigatorio: true, lista: true,
        opcoes: [["receita", "Receita"], ["despesa", "Despesa"], ["ativo", "Ativo"], ["passivo", "Passivo"]] },
      { nome: "ativo", rotulo: "Ativa", tipo: "bool", padrao: true, lista: true },
    ],
  },
  {
    id: "lancamentos", tabela: "lancamentos_contabeis", titulo: "Lançamentos contábeis", singular: "lançamento", eyebrow: "Financeiro",
    descricao: "Despesas pagas, comissões recebidas e mensalidades pagas entram sozinhas. Aqui também cabe um lançamento avulso.",
    ler: ["financeiro", "diretoria"], escrever: ["financeiro", "diretoria"],
    tituloColuna: "historico", autorColuna: "criado_por", ordem: { coluna: "data" }, busca: ["historico"],
    status: { coluna: "natureza", rotulos: { entrada: "Entrada", saida: "Saída" } },
    campos: [
      { nome: "data", rotulo: "Data", tipo: "data", obrigatorio: true, lista: true },
      { nome: "historico", rotulo: "Histórico", tipo: "texto", obrigatorio: true },
      { nome: "natureza", rotulo: "Natureza", tipo: "select", obrigatorio: true, opcoes: [["entrada", "Entrada"], ["saida", "Saída"]] },
      { nome: "valor", rotulo: "Valor", tipo: "dinheiro", obrigatorio: true, lista: true },
      { nome: "conta_id", rotulo: "Conta", tipo: "ref", ref: { tabela: "plano_contas", rotulo: "nome" }, obrigatorio: true, lista: true },
      { nome: "centro_custo_id", rotulo: "Centro de custo", tipo: "ref", ref: { tabela: "centros_custo", rotulo: "nome" } },
      { nome: "conta_bancaria_id", rotulo: "Conta do caixa", tipo: "ref", ref: { tabela: "contas_bancarias", rotulo: "nome", filtroAtivo: true }, lista: true, ajuda: "Vazio: conta principal." },
      { nome: "origem", rotulo: "Origem", tipo: "texto", sistema: true, lista: true },
      { nome: "estornado", rotulo: "Estornado", tipo: "bool", sistema: true, lista: true },
    ],
    acoes: [{ id: "estornar", rotulo: "Estornar", quando: ["entrada", "saida"], pedeMotivo: true, tom: "critico" }],
  },
  {
    id: "contas-bancarias", tabela: "contas_bancarias", titulo: "Contas e caixa", singular: "conta", eyebrow: "Financeiro",
    descricao: "Bancos, cartões, caixa físico e gateway. Todo lançamento cai numa conta (sem escolher, vai para a conta principal); o saldo aparece em Financeiro > Caixa. Só a Diretoria cria e edita contas e saldos; o Financeiro lança entradas e despesas.",
    // contas e saldos são da Diretoria; o gestor financeiro só lança (documento do Carlos, 03/12, seção 5)
    ler: ["financeiro", "diretoria"], escrever: ["diretoria"],
    tituloColuna: "nome", ordem: { coluna: "nome", asc: true }, busca: ["nome", "banco"],
    campos: [
      { nome: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true },
      { nome: "tipo", rotulo: "Tipo", tipo: "select", obrigatorio: true, lista: true, padrao: "conta_corrente", opcoes: [
        ["conta_corrente", "Conta corrente"], ["poupanca", "Poupança"], ["caixa", "Caixa físico"], ["investimento", "Investimento"], ["gateway", "Gateway (Asaas etc.)"], ["cartao", "Cartão de crédito (0190)"]] },
      { nome: "banco", rotulo: "Banco", tipo: "texto", lista: true },
      { nome: "agencia", rotulo: "Agência", tipo: "texto" },
      { nome: "numero", rotulo: "Número da conta", tipo: "texto" },
      { nome: "saldo_inicial", rotulo: "Saldo inicial", tipo: "dinheiro", padrao: 0, lista: true },
      { nome: "saldo_inicial_em", rotulo: "Saldo inicial em", tipo: "data", ajuda: "Lançamentos antes desta data não entram no saldo." },
      { nome: "ativo", rotulo: "Ativa", tipo: "bool", padrao: true, lista: true },
    ],
  },
  {
    id: "contratos-locacao", tabela: "contratos_locacao", titulo: "Contratos de locação", singular: "contrato de locação", eyebrow: "Aluguéis",
    descricao: "Cada contrato gera a parcela do mês sozinho. O pagamento do inquilino e o repasse ao proprietário são lançados no caixa; a diferença é a taxa de administração.",
    ler: ["financeiro", "locacao", "administrativo", "juridico", "diretoria"], escrever: ["financeiro", "locacao", "administrativo", "diretoria"],
    codigo: "codigo", tituloColuna: "inquilino_nome", autorColuna: "criado_por", ordem: { coluna: "created_at" },
    busca: ["codigo", "inquilino_nome", "proprietario_nome", "endereco"],
    status: { coluna: "status", rotulos: { ativo: "Ativo", suspenso: "Suspenso", encerrado: "Encerrado" }, abertos: ["ativo", "suspenso"] },
    campos: [
      { nome: "property_id", rotulo: "Imóvel no ARINI (opcional)", tipo: "ref", ref: { tabela: "properties", rotulo: "codigo", extra: "titulo" } },
      { nome: "endereco", rotulo: "Endereço do imóvel", tipo: "texto", lista: true },
      { nome: "inquilino_nome", rotulo: "Inquilino", tipo: "texto", obrigatorio: true },
      { nome: "inquilino_doc", rotulo: "CPF/CNPJ do inquilino", tipo: "texto" },
      { nome: "inquilino_telefone", rotulo: "Telefone do inquilino", tipo: "telefone" },
      { nome: "inquilino_email", rotulo: "E-mail do inquilino", tipo: "email" },
      { nome: "proprietario_nome", rotulo: "Proprietário", tipo: "texto", obrigatorio: true, lista: true },
      { nome: "proprietario_doc", rotulo: "CPF/CNPJ do proprietário", tipo: "texto" },
      { nome: "proprietario_telefone", rotulo: "Telefone do proprietário", tipo: "telefone" },
      { nome: "proprietario_pix", rotulo: "Pix do proprietário (repasse)", tipo: "texto" },
      { nome: "valor_aluguel", rotulo: "Aluguel mensal", tipo: "dinheiro", obrigatorio: true, lista: true },
      { nome: "taxa_administracao", rotulo: "Taxa de administração (%)", tipo: "numero", padrao: 10 },
      { nome: "dia_vencimento", rotulo: "Dia do vencimento (1 a 28)", tipo: "numero", padrao: 10, lista: true },
      { nome: "dias_repasse", rotulo: "Repassar quantos dias após o pagamento", tipo: "numero", padrao: 5 },
      { nome: "inicio", rotulo: "Início", tipo: "data", obrigatorio: true },
      { nome: "fim", rotulo: "Fim", tipo: "data", lista: true },
      { nome: "indice_reajuste", rotulo: "Índice de reajuste", tipo: "select", padrao: "IGP-M", opcoes: [["IGP-M", "IGP-M"], ["IPCA", "IPCA"], ["INPC", "INPC"], ["outro", "Outro"]] },
      { nome: "garantia", rotulo: "Garantia", tipo: "select", opcoes: [["fiador", "Fiador"], ["caucao", "Caução"], ["seguro_fianca", "Seguro-fiança"], ["titulo", "Título de capitalização"], ["sem", "Sem garantia"]] },
      { nome: "contrato_url", rotulo: "Link do contrato assinado", tipo: "texto" },
      { nome: "conta_bancaria_id", rotulo: "Conta que recebe", tipo: "ref", ref: { tabela: "contas_bancarias", rotulo: "nome", filtroAtivo: true } },
      { nome: "responsavel", rotulo: "Responsável", tipo: "membro" },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
    ],
    acoes: [
      { id: "suspender", rotulo: "Suspender cobrança", quando: ["ativo"], pedeMotivo: true },
      { id: "reativar", rotulo: "Reativar", quando: ["suspenso"], tom: "verde" },
      { id: "encerrar", rotulo: "Encerrar contrato", quando: ["ativo", "suspenso"], pedeMotivo: true, tom: "critico" },
    ],
  },
  {
    id: "notas-fiscais", tabela: "notas_fiscais", titulo: "Notas fiscais", singular: "nota fiscal", eyebrow: "Central fiscal",
    descricao: "Notas de serviço (NFS-e) da Arini. Com o Asaas configurado, \"Emitir\" manda a nota para a prefeitura; sem ele, a nota fica registrada para emissão manual.",
    ler: ["financeiro", "diretoria"], escrever: ["financeiro", "diretoria"],
    codigo: "codigo", tituloColuna: "tomador_nome", autorColuna: "criado_por", ordem: { coluna: "created_at" },
    busca: ["tomador_nome", "tomador_doc", "codigo", "numero"],
    status: { coluna: "status", rotulos: NF_STATUS, abertos: ["rascunho", "emitindo", "conferir", "enviada", "erro"], editaveis: ["rascunho"] },
    campos: [
      { nome: "tomador_nome", rotulo: "Tomador (quem recebe a nota)", tipo: "texto", obrigatorio: true },
      { nome: "tomador_doc", rotulo: "CPF ou CNPJ do tomador", tipo: "texto", obrigatorio: true, lista: true },
      { nome: "tomador_email", rotulo: "E-mail do tomador", tipo: "email" },
      { nome: "descricao", rotulo: "Descrição do serviço", tipo: "textarea", obrigatorio: true },
      { nome: "valor", rotulo: "Valor", tipo: "dinheiro", obrigatorio: true, lista: true },
      { nome: "origem", rotulo: "Origem", tipo: "select", opcoes: [["manual", "Avulsa"], ["comissao", "Comissão"], ["mensalidade", "Mensalidade"]], padrao: "manual" },
      { nome: "numero", rotulo: "Número", tipo: "texto", sistema: true, lista: true },
      { nome: "erro", rotulo: "Erro", tipo: "texto", sistema: true },
    ],
    acoes: [
      { id: "emitir", rotulo: "Emitir", quando: ["rascunho"], tom: "verde" },
      { id: "atualizar", rotulo: "Consultar situação", quando: ["enviada", "erro"] },
      { id: "vincular", rotulo: "Vincular nota do Asaas", quando: ["conferir", "emitindo"], pedeMotivo: true, pergunta: "Informe o ID da nota localizada no Asaas." },
      { id: "confirmar_ausencia", rotulo: "Confirmei no Asaas que a nota não existe", quando: ["conferir", "emitindo"], pedeMotivo: true },
      { id: "cancelar", rotulo: "Cancelar nota", quando: ["rascunho", "enviada", "emitida", "erro"], pedeMotivo: true, tom: "critico" },
    ],
  },
];

export const PUBLICACAO_STATUS: Record<string, string> = {
  rascunho: "Rascunho", aprovacao: "Esperando aprovação", agendada: "Aprovada e agendada", publicada: "Publicada",
  enviando: "Em publicação", conferir: "Conferir no canal", erro: "Com erro", cancelada: "Cancelada ou retirada",
};
export const CANAIS_PUBLICACAO: [string, string][] = [
  ["instagram", "Instagram"], ["facebook", "Facebook"], ["portais", "Portais (feed XML)"], ["site", "Destaque no site"],
];

RECURSOS.push(
  {
    id: "publicacoes", tabela: "publicacoes", titulo: "Central de publicação", singular: "publicação", eyebrow: "Marketing",
    descricao: "A edição prepara a publicação e manda para aprovação; o tráfego aprova, agenda e publica. Instagram e Facebook saem pela Meta; portais recebem pelo feed XML.",
    ler: ["marketing", "diretoria"], escrever: ["marketing", "diretoria"],
    codigo: "codigo", tituloColuna: "legenda", autorColuna: "criado_por", ordem: { coluna: "created_at" }, busca: ["legenda", "codigo"],
    status: { coluna: "status", rotulos: PUBLICACAO_STATUS,
      abertos: ["rascunho", "aprovacao", "agendada", "enviando", "conferir", "erro"], editaveis: ["rascunho", "erro"] },
    campos: [
      { nome: "property_id", rotulo: "Imóvel", tipo: "ref", obrigatorio: true, lista: true, soCriar: true,
        ref: { tabela: "properties", rotulo: "codigo", extra: "titulo", filtro: { coluna: "status", valores: ["publicado", "em_negociacao"] } } },
      { nome: "canal", rotulo: "Canal", tipo: "select", obrigatorio: true, lista: true, opcoes: CANAIS_PUBLICACAO },
      { nome: "legenda", rotulo: "Legenda", tipo: "textarea", ajuda: "Vazia: use \"Gerar legenda\" para a IA escrever a partir da ficha." },
      { nome: "agendada_para", rotulo: "Publicar em", tipo: "datahora", lista: true, ajuda: "Vazio: publica assim que for aprovada." },
      { nome: "link_externo", rotulo: "Link", tipo: "texto", sistema: true },
    ],
    acoes: [
      { id: "gerar_legenda", rotulo: "Gerar legenda", quando: ["rascunho", "erro"] },
      { id: "enviar", rotulo: "Enviar para aprovação", quando: ["rascunho", "erro"], tom: "verde" },
      { id: "aprovar", rotulo: "Aprovar", quando: ["aprovacao"], tom: "verde" },
      { id: "devolver", rotulo: "Devolver", quando: ["aprovacao"], pedeMotivo: true },
      { id: "publicar", rotulo: "Publicar agora", quando: ["agendada"], tom: "verde" },
      { id: "confirmar_entrega", rotulo: "Conferi no canal: foi publicada", quando: ["conferir"], pedeMotivo: true, tom: "verde" },
      { id: "confirmar_ausencia", rotulo: "Conferi no canal: voltar ao rascunho", quando: ["conferir"], pedeMotivo: true },
      { id: "cancelar", rotulo: "Cancelar ou retirar", quando: ["rascunho", "aprovacao", "agendada", "publicada", "erro"], pedeMotivo: true, tom: "critico" },
    ],
  },
  {
    id: "campanhas", tabela: "campanhas", titulo: "Campanhas de tráfego", singular: "campanha", eyebrow: "Marketing",
    descricao: "Cada campanha paga com o seu utm_campaign. Os leads que chegam com esse código entram na conta dela em Tráfego e resultados.",
    ler: ["marketing_trafego", "diretoria", "financeiro"], escrever: ["marketing_trafego", "diretoria"],
    tituloColuna: "nome", autorColuna: "criado_por", ordem: { coluna: "created_at" }, busca: ["nome", "utm_campaign"],
    campos: [
      { nome: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true },
      { nome: "canal", rotulo: "Canal", tipo: "select", obrigatorio: true, lista: true, opcoes: [["meta", "Meta (Instagram/Facebook)"], ["google", "Google"], ["portal", "Portal"], ["outro", "Outro"]] },
      { nome: "utm_campaign", rotulo: "utm_campaign", tipo: "texto", lista: true, ajuda: "O mesmo código usado no link do anúncio (?utm_campaign=…)." },
      { nome: "property_id", rotulo: "Imóvel (se for de um só)", tipo: "ref", ref: { tabela: "properties", rotulo: "codigo", extra: "titulo", filtro: { coluna: "status", valores: ["publicado", "em_negociacao"] } } },
      { nome: "inicio", rotulo: "Início", tipo: "data", lista: true },
      { nome: "fim", rotulo: "Fim", tipo: "data" },
      { nome: "orcamento", rotulo: "Orçamento", tipo: "dinheiro" },
      { nome: "gasto", rotulo: "Gasto até agora", tipo: "dinheiro", lista: true },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
      { nome: "ativa", rotulo: "Ativa", tipo: "bool", padrao: true, lista: true },
    ],
  },
  // ─── Cadastros do CRM da Arini Negócios que faltavam (auditoria 01/12/2026, migration 0184) ───
  {
    id: "parceiros", tabela: "crm_parceiros", titulo: "Corretores parceiros", singular: "corretor parceiro", eyebrow: "Comercial",
    descricao: "Corretores e imobiliárias parceiras que não entram no sistema (no CRM antigo: corretor \"parceiro, sem login\"). Quem tem login fica em Corretores e metas.",
    ler: ["comercial", "financeiro", "diretoria"], escrever: ["comercial", "diretoria"],
    tituloColuna: "nome", autorColuna: "criado_por", ordem: { coluna: "nome", asc: true }, busca: ["nome", "creci", "imobiliaria", "telefone", "email"],
    campos: [
      { nome: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true },
      { nome: "creci", rotulo: "CRECI", tipo: "texto", lista: true },
      { nome: "imobiliaria", rotulo: "Imobiliária", tipo: "texto", lista: true },
      { nome: "telefone", rotulo: "Telefone", tipo: "telefone", lista: true },
      { nome: "email", rotulo: "E-mail", tipo: "email" },
      { nome: "cidade", rotulo: "Cidade", tipo: "texto", lista: true },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
      { nome: "ativo", rotulo: "Ativo", tipo: "bool", padrao: true, lista: true },
    ],
  },
  {
    id: "proprietarios-equipe", tabela: "crm_proprietarios_equipe", titulo: "Proprietários cadastrados pela equipe", singular: "proprietário", eyebrow: "Operações",
    descricao: "Proprietário que a equipe cadastra direto, sem conta no site (como no CRM antigo). Quem anuncia pelo site aparece em Proprietários.",
    ler: ["operacoes", "comercial", "administrativo", "juridico", "diretoria"], escrever: ["operacoes", "comercial", "administrativo", "juridico", "diretoria"],
    tituloColuna: "nome", autorColuna: "criado_por", ordem: { coluna: "nome", asc: true }, busca: ["nome", "telefone", "email", "cidade"],
    campos: [
      { nome: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true },
      { nome: "cpf_cnpj", rotulo: "CPF ou CNPJ", tipo: "texto" },
      { nome: "telefone", rotulo: "Telefone", tipo: "telefone", lista: true },
      { nome: "email", rotulo: "E-mail", tipo: "email", lista: true },
      { nome: "cidade", rotulo: "Cidade", tipo: "texto", lista: true },
      { nome: "property_id", rotulo: "Imóvel no ARINI (opcional)", tipo: "ref", ref: { tabela: "properties", rotulo: "codigo", extra: "titulo" }, lista: true },
      { nome: "responsavel", rotulo: "Responsável na equipe", tipo: "membro" },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
      { nome: "ativo", rotulo: "Ativo", tipo: "bool", padrao: true, lista: true },
    ],
  },
  {
    id: "documentos-clientes", tabela: "crm_documentos_clientes", titulo: "Documentos de clientes", singular: "documento", eyebrow: "Clientes",
    descricao: "Documentos pedidos e recebidos de cada cliente (no CRM antigo, dentro da ficha do cliente). Guarde o arquivo no Drive e cole o link.",
    ler: ["comercial", "juridico", "diretoria"], escrever: ["comercial", "juridico", "diretoria"],
    tituloColuna: "cliente_nome", autorColuna: "criado_por", ordem: { coluna: "created_at" }, busca: ["cliente_nome", "cliente_telefone", "descricao"],
    status: { coluna: "status", rotulos: { pendente: "Pendente", entregue: "Entregue", assinado: "Assinado", cancelado: "Cancelado" }, abertos: ["pendente", "entregue"], editaveis: ["pendente", "entregue", "assinado"] },
    campos: [
      { nome: "cliente_nome", rotulo: "Cliente", tipo: "texto", obrigatorio: true },
      { nome: "cliente_telefone", rotulo: "Telefone do cliente", tipo: "telefone", lista: true, ajuda: "O mesmo telefone da ficha do cliente: o documento aparece lá." },
      { nome: "tipo", rotulo: "Tipo", tipo: "select", obrigatorio: true, lista: true, padrao: "documento_pessoal", opcoes: [
        ["documento_pessoal", "Documento pessoal (RG/CPF/CNH)"], ["comprovante_residencia", "Comprovante de residência"], ["comprovante_renda", "Comprovante de renda"],
        ["certidao", "Certidão"], ["contrato", "Contrato"], ["procuracao", "Procuração"], ["outro", "Outro"]] },
      { nome: "descricao", rotulo: "Descrição", tipo: "texto" },
      { nome: "link", rotulo: "Link do arquivo (Drive)", tipo: "texto" },
      { nome: "property_id", rotulo: "Imóvel (opcional)", tipo: "ref", ref: { tabela: "properties", rotulo: "codigo", extra: "titulo" } },
      { nome: "responsavel", rotulo: "Responsável", tipo: "membro" },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
    ],
    acoes: [
      { id: "entregue", rotulo: "Marcar entregue", quando: ["pendente"], tom: "verde" },
      { id: "assinado", rotulo: "Marcar assinado", quando: ["pendente", "entregue"], tom: "verde" },
      { id: "cancelar", rotulo: "Cancelar", quando: ["pendente", "entregue"], pedeMotivo: true, tom: "critico" },
    ],
  },
  {
    id: "comissoes-avulsas", tabela: "comissoes_avulsas", titulo: "Comissões avulsas", singular: "comissão avulsa", eyebrow: "Financeiro",
    descricao: "Comissão fora de uma venda registrada: parceria, indicação ou serviço (a \"Nova comissão geral\" do CRM antigo). As comissões das vendas ficam em Comissões.",
    ler: ["financeiro", "administrativo", "diretoria"], criarTambem: ["administrativo"], escrever: ["financeiro", "diretoria"],
    codigo: "codigo", tituloColuna: "descricao", autorColuna: "criado_por", ordem: { coluna: "created_at" }, busca: ["codigo", "descricao", "beneficiario_nome"],
    status: { coluna: "status", rotulos: { a_pagar: "A pagar", paga: "Paga", cancelada: "Cancelada" }, abertos: ["a_pagar"] },
    campos: [
      { nome: "descricao", rotulo: "Descrição", tipo: "texto", obrigatorio: true, ajuda: "Ex.: parceria, indicação, serviço." },
      { nome: "beneficiario_tipo", rotulo: "Tipo do beneficiário", tipo: "select", obrigatorio: true, padrao: "parceiro", opcoes: [
        ["captador", "Captador"], ["corretor", "Corretor"], ["parceiro", "Parceiro"], ["imobiliaria", "Imobiliária"], ["outro", "Outro"]] },
      { nome: "beneficiario_nome", rotulo: "Beneficiário", tipo: "texto", obrigatorio: true, lista: true },
      { nome: "parceiro_id", rotulo: "Corretor parceiro (se for)", tipo: "ref", ref: { tabela: "crm_parceiros", rotulo: "nome", filtroAtivo: true } },
      { nome: "property_id", rotulo: "Imóvel (opcional)", tipo: "ref", ref: { tabela: "properties", rotulo: "codigo", extra: "titulo" } },
      { nome: "valor", rotulo: "Valor", tipo: "dinheiro", obrigatorio: true, lista: true },
      { nome: "percentual", rotulo: "Percentual (%)", tipo: "numero" },
      { nome: "perc_empresa", rotulo: "% Empresa", tipo: "numero" },
      { nome: "perc_terceiros", rotulo: "% Terceiros", tipo: "numero" },
      { nome: "data_inicio", rotulo: "Data início", tipo: "data" },
      { nome: "data_fechamento", rotulo: "Data fechamento", tipo: "data", lista: true },
      { nome: "conta_bancaria_id", rotulo: "Conta / caixa", tipo: "ref", ref: { tabela: "contas_bancarias", rotulo: "nome", filtroAtivo: true } },
      { nome: "pago_em", rotulo: "Paga em", tipo: "data", sistema: true, lista: true },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
    ],
    acoes: [
      { id: "pagar", rotulo: "Marcar como paga", quando: ["a_pagar"], tom: "verde" },
      { id: "cancelar", rotulo: "Cancelar", quando: ["a_pagar"], pedeMotivo: true, tom: "critico" },
    ],
  },
  {
    id: "contratos", tabela: "contratos_gerais", titulo: "Contratos", singular: "contrato", eyebrow: "Jurídico",
    descricao: "Cadastro dos contratos de captação, exclusividade, compra e venda, permuta, locação e parceria. Depois de cadastrado, o contrato anda pelas etapas em Jurídico > Contratos (Entrada até Ativo), com a lista de documentos, o ITBI e o aviso de vencimento. O aluguel mensal continua em Contratos de locação (Aluguéis).",
    ler: ["juridico", "comercial", "operacoes", "diretoria"], escrever: ["juridico", "diretoria"],
    codigo: "codigo", tituloColuna: "partes", autorColuna: "criado_por", ordem: { coluna: "created_at" }, busca: ["codigo", "partes"],
    status: { coluna: "status", rotulos: { rascunho: "Rascunho", enviado: "Enviado para assinar", assinado: "Assinado", cancelado: "Cancelado" }, abertos: ["rascunho", "enviado"], editaveis: ["rascunho", "enviado", "assinado"] },
    campos: [
      { nome: "tipo", rotulo: "Tipo", tipo: "select", obrigatorio: true, lista: true, opcoes: [
        ["captacao", "Captação"], ["exclusividade", "Exclusividade"], ["venda", "Compra e venda"], ["parceria", "Parceria"], ["permuta", "Permuta"], ["locacao", "Locação"], ["outro", "Outro"]] },
      { nome: "property_id", rotulo: "Imóvel", tipo: "ref", ref: { tabela: "properties", rotulo: "codigo", extra: "titulo" }, lista: true },
      { nome: "partes", rotulo: "Partes (nomes)", tipo: "texto", obrigatorio: true },
      { nome: "valor", rotulo: "Valor", tipo: "dinheiro", lista: true },
      { nome: "inicio", rotulo: "Início", tipo: "data" },
      { nome: "validade", rotulo: "Validade", tipo: "data", lista: true, ajuda: "Exclusividade: o Jurídico vê o que vence nos próximos 30 dias." },
      { nome: "link", rotulo: "Link do contrato (Drive)", tipo: "texto" },
      { nome: "assinado_em", rotulo: "Assinado em", tipo: "data", sistema: true, lista: true },
      { nome: "responsavel", rotulo: "Responsável", tipo: "membro" },
      { nome: "observacoes", rotulo: "Observações", tipo: "textarea" },
    ],
    acoes: [
      { id: "enviar", rotulo: "Marcar enviado para assinar", quando: ["rascunho"] },
      { id: "assinar", rotulo: "Marcar assinado", quando: ["rascunho", "enviado"], tom: "verde" },
      { id: "cancelar", rotulo: "Cancelar", quando: ["rascunho", "enviado", "assinado"], pedeMotivo: true, tom: "critico" },
    ],
  },
);

export const recursoPorId = (id: string) => RECURSOS.find((r) => r.id === id) ?? null;
