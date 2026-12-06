import { ipDoPedido,limitar,respostaLimite } from "@/lib/seguranca/limite";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { resumoToken } from "@/lib/atendimento-satisfacao";
export async function POST(req:Request){
  const limite=await limitar("csat:"+ipDoPedido(req),20,300);
  if(!limite.permitido)return respostaLimite(limite,"avaliação do atendimento");
  const b=await req.json().catch(()=>null);
  if(typeof b?.token!=="string"||!/^[-\w]{43}$/.test(b.token)||!Number.isInteger(b.nota)||b.nota<1||b.nota>5||typeof b.comentario!=="string"||b.comentario.length>800)
    return Response.json({error:"Confira o convite recebido e escolha uma nota de 1 a 5."},{status:400});
  const {data,error}=await supabaseAdmin().from("atendimento_satisfacao").update({nota:b.nota,comentario:b.comentario.trim()||null,respondida_em:new Date().toISOString()})
    .eq("token_hash",resumoToken(b.token)).in("estado",["enviada","preparada"]).is("respondida_em",null).gt("created_at",new Date(Date.now()-30*86400000).toISOString()).select("id").maybeSingle();
  if(error)return Response.json({error:"Falha ao registrar a avaliação."},{status:503});
  return data?Response.json({ok:true}):Response.json({error:"Este convite já foi utilizado ou expirou."},{status:410});
}
