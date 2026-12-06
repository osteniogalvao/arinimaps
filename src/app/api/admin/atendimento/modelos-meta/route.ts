import { atorAtendimento,papelAtendimento } from "@/lib/atendimento";
import { catalogoModelosMeta,contaCatalogoMeta } from "@/lib/atendimento-modelos-meta-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { conferirOrigem } from "@/lib/seguranca/origem";
import { limitar } from "@/lib/seguranca/limite";

export async function POST(req:Request){
  const a=await atorAtendimento();
  if(!a?.ehArini||a.somenteLeitura||await papelAtendimento(a)!=="administrador"||!conferirOrigem(req).ok)return Response.json({error:"A administração do Atendimento sincroniza os modelos."},{status:403});
  const conta=contaCatalogoMeta();if(!conta)return Response.json({error:"A Cloud API exige número, token e conta comercial do WhatsApp configurados."},{status:503});
  if(!(await limitar("modelos-meta:sincronizar:"+conta,6,600)).permitido)return Response.json({error:"Aguarde antes de sincronizar novamente."},{status:429});
  try {
    const inicio=new Date().toISOString();
    const modelos=await catalogoModelosMeta(conta);
    const {error}=await supabaseAdmin().rpc("fn_atendimento_salvar_catalogo_meta",{p_conta:conta,p_modelos:modelos,p_inicio:inicio});
    if(error)return Response.json({error:"Não foi possível salvar o catálogo."},{status:503});
    return Response.json({ok:true,total:modelos.length});
  }catch{return Response.json({error:"A Meta não confirmou o catálogo completo. A última sincronização foi preservada."},{status:503});}
}
