import "server-only";
import { textoConvitePesquisa } from "@/lib/atendimento-preferencias";
import { randomBytes,createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { canalDoContato,enviarPeloCanal } from "@/lib/meta-mensagens";

export const resumoToken=(t:string)=>createHash("sha256").update(t).digest("hex");

/** O convite é único por conversa, inclusive quando duas pessoas resolvem no mesmo instante. */
export async function convidarParaPesquisa(c:{id:string;telefone:string;fila_caixa_id?:string|null;responsavel?:string|null},autor:string){
  if(!c.fila_caixa_id)return;
  const db=supabaseAdmin();
  const [fila,bloq]=await Promise.all([
    db.from("atendimento_filas").select("id,mensagem_satisfacao").eq("id",c.fila_caixa_id).eq("tipo","caixa").eq("ativo",true).eq("pesquisa_satisfacao",true).maybeSingle(),
    db.from("atendimento_bloqueados").select("telefone").eq("telefone",c.telefone).maybeSingle(),
  ]);
  if(!fila.data||fila.error||bloq.data||bloq.error)return;
  const token=randomBytes(32).toString("base64url");
  const {data:p,error}=await db.from("atendimento_satisfacao").upsert({conversa_id:c.id,agente:c.responsavel||autor,token_hash:resumoToken(token)},{onConflict:"conversa_id",ignoreDuplicates:true}).select("id").maybeSingle();
  if(error||!p)return;
  const endereco=new URL("/avaliar-atendimento",process.env.NEXT_PUBLIC_SITE_URL||"https://arinibrasil.com.br");
  endereco.hash=token;
  const texto=textoConvitePesquisa(fila.data.mensagem_satisfacao,endereco);
  let entregue=false;
  try{
    const identificador=await enviarPeloCanal(c.telefone,texto);
    const canal=canalDoContato(c.telefone);
    entregue=canal!=="site";
    const gravada=await db.from("whatsapp_mensagens").insert({conversa_id:c.id,telefone:c.telefone,canal,direcao:"saida",wa_id:identificador||null,texto,status:"sent"});
    entregue ||= !gravada.error;
  }finally{
    await db.from("atendimento_satisfacao").update({estado:entregue?"enviada":"falha"}).eq("id",p.id);
  }
}
