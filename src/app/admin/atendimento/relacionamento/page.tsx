import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import Relacionamento from "./Relacionamento";

export const metadata={title:"Relacionamento do atendimento"};
export default async function Pagina({searchParams}:{searchParams:Promise<{dias?:string}>}){
  const {a,diretoria}=await acessoAtendimento(),db=supabaseAdmin();
  const dias=Number((await searchParams).dias)||30;
  const vazio=Promise.resolve({data:[],error:null});
  const [segmentos,regras,empresas,filas,pessoas,execucoes,csat,saidas]=await Promise.all([
    db.from("atendimento_segmentos").select("*").or(`pessoal.eq.false,autor.eq.${a.userId}`).order("nome"),
    diretoria?db.from("atendimento_regras").select("*").order("nome"):vazio,
    diretoria?db.from("atendimento_empresas").select("*").order("nome"):db.from("atendimento_empresas").select("id,nome").order("nome"),
    db.from("atendimento_filas").select("id,nome,tipo,pesquisa_satisfacao,mensagem_satisfacao").eq("ativo",true).order("nome"),
    db.from("profiles").select("user_id,nome").in("role",["admin_central","analista_arini"]).eq("ativo",true).order("nome"),
    diretoria?db.from("atendimento_regra_execucoes").select("id,regra_id,resultado,created_at").order("created_at",{ascending:false}).limit(50):vazio,
    diretoria?db.rpc("fn_atendimento_metricas_csat",{p_dias:[7,30,90].includes(dias)?dias:30}):vazio,
    diretoria?db.from("atendimento_regra_saidas").select("id,estado,criada_em").order("criada_em",{ascending:false}).limit(50):vazio,
  ]);
  if([segmentos,regras,empresas,filas,pessoas,execucoes,csat,saidas].some(r=>r.error))throw new Error("Não foi possível carregar os cadastros do atendimento.");
  return <div className="space-y-5"><CabecalhoPagina titulo="Relacionamento do atendimento" eyebrow="Caixa de entrada"/>
    <Relacionamento segmentos={segmentos.data??[]} regras={regras.data??[]} empresas={empresas.data??[]} filas={filas.data??[]}
      pessoas={(pessoas.data??[]).map(p=>({id:p.user_id,nome:p.nome||"Sem nome"}))} eu={a.userId} gestao={diretoria}
      edita={!a.somenteLeitura} execucoes={execucoes.data??[]} saidas={saidas.data??[]} csat={csat.data??[]} dias={dias}/></div>;
}
