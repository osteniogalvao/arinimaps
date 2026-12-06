import "server-only";
import { GRAPH, MetaErro, provedorWhatsapp } from "@/lib/meta";
import { lerModeloMeta, type ModeloAtendimento } from "@/lib/atendimento-modelos-meta";

export const contaCatalogoMeta = () => {
  const id = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  return provedorWhatsapp()==="meta" && id && /^\d{1,32}$/.test(id) ? id : null;
};
export async function catalogoModelosMeta(conta:string) {
  if(conta!==contaCatalogoMeta())throw new MetaErro("A conta da Cloud API não está configurada.");
  const modelos:ModeloAtendimento[]=[], cursores=new Set<string>();
  let cursor:string|undefined;
  do {
    const u=new URL(GRAPH+"/"+conta+"/message_templates");
    u.searchParams.set("fields","id,name,language,status,category,components,parameter_format");u.searchParams.set("limit","100");
    if(cursor)u.searchParams.set("after",cursor);
    const resp=await fetch(u,{headers:{Authorization:"Bearer "+process.env.WHATSAPP_TOKEN},signal:AbortSignal.timeout(12000),cache:"no-store"});
    if(!resp.ok)throw new MetaErro("A Meta recusou a leitura do catálogo.",resp.status);
    const j=await resp.json();if(!Array.isArray(j.data))throw new MetaErro("A Meta devolveu um catálogo inválido.");
    for(const item of j.data){const m=lerModeloMeta(item);if(!m)throw new MetaErro("Modelo sem identificação ou estrutura reconhecível.");modelos.push(m);}
    cursor=j.paging?.next?j.paging?.cursors?.after:undefined;
    if(j.paging?.next&&(!cursor||cursores.has(cursor)||cursores.size>=100))throw new MetaErro("A sincronização não chegou ao fim.");
    if(cursor)cursores.add(cursor);
  }while(cursor);
  return modelos;
}
export async function verificarModeloMeta(id:string) {
  if(!contaCatalogoMeta()||!/^\d{1,32}$/.test(id))return null;
  const r=await fetch(GRAPH+"/"+id+"?fields=id,name,language,status,category,components,parameter_format",{
    headers:{Authorization:"Bearer "+process.env.WHATSAPP_TOKEN},signal:AbortSignal.timeout(10000),cache:"no-store"});
  if(!r.ok)throw new MetaErro("Não foi possível conferir a aprovação com a Meta.",r.status);
  return lerModeloMeta(await r.json());
}
