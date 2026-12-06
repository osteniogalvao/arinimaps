import { redirect } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { supabaseAdmin } from "@/lib/supabase/admin";
import GestaoFilas from "./GestaoFilas";

export default async function FilasAtendimento() {
  const {a,papel}=await acessoAtendimento();
  if(papel!=="administrador") redirect("/admin/atendimento");
  const db=supabaseAdmin();
  const [filas,politicas,atributos,membros,pessoas]=await Promise.all([
    db.from("atendimento_filas").select("id,nome,tipo,descricao,ativo,canal,politica_id,fuso,horarios").order("nome"),
    db.from("atendimento_politicas_sla").select("*").order("nome"),db.from("atendimento_atributos").select("*").order("nome"),
    db.from("atendimento_filas_membros").select("fila_id,user_id"),
    db.from("profiles").select("user_id,nome").eq("ativo",true).in("role",["admin_central","analista_arini"]).order("nome"),
  ]);
  if([filas,politicas,atributos,membros,pessoas].some(r=>r.error))throw new Error("Falha ao carregar a organização da Caixa.");
  return <div className="space-y-5">
    <CabecalhoPagina eyebrow="Atendimento" titulo="Organização da Caixa" subtitulo="Configure equipes, caixas de entrada, membros, prazos e campos personalizados."/>
    <GestaoFilas filas={(filas.data??[]).map(f=>({...f,membros:(membros.data??[]).filter(m=>m.fila_id===f.id).map(m=>m.user_id)}))}
      politicas={politicas.data??[]} atributos={atributos.data??[]} pessoas={pessoas.data??[]} leitura={!!a.somenteLeitura}/>
  </div>;
}
