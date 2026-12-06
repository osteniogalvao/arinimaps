export const CAMPOS_SEGMENTO={
  status:"Situação",prioridade:"Prioridade",canal:"Canal",setor:"Setor",responsavel:"Responsável",fila_equipe_id:"Equipe",
  fila_caixa_id:"Caixa",etiquetas:"Etiqueta",etapa:"Etapa do lead",origem:"Origem do lead",empresa_contato_id:"Empresa",bloqueado:"Contato bloqueado",
};
export const CAMPOS_REGRA={...CAMPOS_SEGMENTO,mensagem:"Conteúdo da mensagem",direcao:"Direção da mensagem",interna:"Nota interna",horario_comercial:"Dentro do expediente"};
export const OPERADORES={igual:"é igual a",diferente:"é diferente de",contem:"contém",nao_contem:"não contém",existe:"está preenchido",nao_existe:"está vazio"};
export const EVENTOS={conversa_criada:"Conversa criada",conversa_atualizada:"Conversa alterada",mensagem_criada:"Mensagem registrada",conversa_resolvida:"Conversa resolvida"};
export const ACOES={prioridade:"Mudar prioridade",status:"Mudar situação",etiqueta:"Adicionar etiqueta",remover_etiqueta:"Remover etiqueta",equipe:"Atribuir equipe",responsavel:"Atribuir responsável",nota:"Adicionar nota interna",mensagem:"Responder ao contato"};
export type Condicao={campo:string;operador:string;valor:string};
export type Acao={tipo:string;valor:string};
export type Segmento={id:string;nome:string;tipo:string;pessoal:boolean;autor:string;condicoes:Condicao[]};
export type Regra={id:string;nome:string;ativo:boolean;evento:string;condicoes:Condicao[];acoes:Acao[]};
export type Empresa={id:string;nome:string;dominio?:string|null;email?:string|null;telefone?:string|null;cidade?:string|null;uf?:string|null;setor?:string|null;observacoes?:string|null};
export type Opcao={id:string;nome:string};
export const idValido=(v:unknown):v is string=>typeof v==="string" && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(v);
const possui=(o:object,k:unknown)=>typeof k==="string" && Object.hasOwn(o,k);
export function condicoesValidas(cs:unknown,regra=false):cs is Condicao[] {
  return Array.isArray(cs) && cs.length<=12 && cs.every(c=>c && possui(regra?CAMPOS_REGRA:CAMPOS_SEGMENTO,c.campo) && possui(OPERADORES,c.operador)
    && typeof c.valor==="string" && c.valor.length<=300 && (["existe","nao_existe"].includes(c.operador)||!!c.valor.trim()));
}
export function acoesValidas(as:unknown):as is Acao[] {
  return Array.isArray(as) && as.length>0 && as.length<=10 && as.every(a=>{
    if (!a || !possui(ACOES,a.tipo) || typeof a.valor!=="string" || !a.valor.trim() || a.valor.length>2000) return false;
    if (a.tipo==="prioridade") return ["baixa","normal","alta","urgente"].includes(a.valor);
    if (a.tipo==="status") return ["aberta","pendente","resolvida"].includes(a.valor);
    if (a.tipo==="equipe"||a.tipo==="responsavel") return idValido(a.valor);
    return a.tipo==="nota" || a.tipo==="mensagem" || /^[\p{L}\p{N}_-]{1,40}$/u.test(a.valor);
  });
}
