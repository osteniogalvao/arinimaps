import { atorAtendimento,papelAtendimento,podeVer } from "@/lib/atendimento";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { atualizarAvatar } from "@/lib/atendimento-avatar";
import { provedorWhatsapp } from "@/lib/meta";
import { idValido } from "@/lib/atendimento-relacionamento";
type Ctx={params:Promise<{id:string}>};
async function conversa(ctx:Ctx,editar=false){
  const a=await atorAtendimento(),{id}=await ctx.params;
  if(!a || !idValido(id) || (editar&&a.somenteLeitura))return null;
  const r=await supabaseAdmin().from("atendimento_conversas").select("id,telefone,setor,responsavel,fila_caixa_id,fila_equipe_id,avatar_arquivo").eq("id",id).maybeSingle();
  return r.data&&podeVer(a,await papelAtendimento(a),r.data)?r.data:null;
}
export async function GET(_req:Request,ctx:Ctx){
  const c=await conversa(ctx);
  if(!c?.avatar_arquivo?.startsWith("atendimento/avatars/"+c.id+"/"))return new Response(null,{status:404});
  const r=await supabaseAdmin().storage.from("docs").download(c.avatar_arquivo);
  if(r.error||!r.data)return new Response(null,{status:404});
  return new Response(r.data,{headers:{"Content-Type":r.data.type||"image/jpeg","Cache-Control":"private,no-store","X-Content-Type-Options":"nosniff"}});
}
export async function POST(_req:Request,ctx:Ctx){
  const c=await conversa(ctx,true);
  if(!c)return Response.json({error:"Acesso à conversa necessário."},{status:403});
  if(provedorWhatsapp()!=="evolution"||!/^\d{10,15}$/.test(c.telefone))return Response.json({error:"A foto requer contato de WhatsApp conectado pela Evolution."},{status:409});
  try{return Response.json({resultado:await atualizarAvatar(c.id,c.telefone,true)});}
  catch{return Response.json({error:"Falha ao atualizar a foto."},{status:503});}
}
