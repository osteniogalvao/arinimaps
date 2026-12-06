import { atorAtendimento,papelAtendimento,podeVer } from "@/lib/atendimento";
import { destinoAppPainel } from "@/lib/atendimento-conta";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { urlDoSite } from "@/lib/compartilhar";

const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export async function GET(req:Request,ctx:{params:Promise<{id:string;app:string}>}){
  const a=await atorAtendimento(), {id,app}=await ctx.params;
  const falha=(status:number)=>new Response(null,{status,headers:{"Cache-Control":"private, no-store"}});
  if(!a?.ehArini)return falha(403);
  if(!uuid.test(id)||!uuid.test(app))return falha(404);
  const db=supabaseAdmin();
  const c=await db.from("atendimento_conversas").select("id,responsavel,setor,fila_caixa_id,fila_equipe_id").eq("id",id).maybeSingle();
  if(c.error)return falha(503);
  if(!c.data||!podeVer(a,await papelAtendimento(a),c.data))return falha(403);
  const r=await db.from("atendimento_apps_painel").select("origem,endereco").eq("id",app).eq("ativo",true).maybeSingle();
  if(r.error)return falha(503);
  const d=r.data&&destinoAppPainel(r.data.endereco,r.data.origem,urlDoSite());
  if(!d)return falha(404);
  const url=d.endereco.replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const html='<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>App do atendimento</title><style>html,body,iframe{border:0;width:100%;height:100%;margin:0;display:block}</style></head><body><iframe title="App externo" sandbox="allow-scripts" referrerpolicy="no-referrer" src="'+url+'"></iframe></body></html>';
  return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(),microphone=(),geolocation=(),payment=()","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-src "+d.origem+"; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'none'" }});
}
