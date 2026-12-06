import { createHash } from "node:crypto";
import { atorAtendimento,papelAtendimento,podeVer,podeTriar,type Conversa } from "@/lib/atendimento";
import { contaCatalogoMeta,verificarModeloMeta } from "@/lib/atendimento-modelos-meta-servidor";
import { preencherModelo,type ModeloAtendimento } from "@/lib/atendimento-modelos-meta";
import { enviarModeloWhatsapp,MetaErro } from "@/lib/meta";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { conferirOrigem } from "@/lib/seguranca/origem";
import { jsonLimitado } from "@/lib/seguranca/json-limitado";
import { limitar } from "@/lib/seguranca/limite";

type Ctx=RouteContext<"/api/admin/atendimento/[id]/modelos-meta">;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{"Cache-Control":"private, no-store"}});
async function preparar(ctx:Ctx){
  const a=await atorAtendimento();if(!a?.ehArini||a.somenteLeitura)return {erro:json({error:"Sem acesso ao envio de modelos."},403)};
  const {id}=await ctx.params;if(!uuid.test(id))return {erro:json({error:"Conversa inválida."},404)};
  const db=supabaseAdmin(),[r,papel]=await Promise.all([db.from("atendimento_conversas").select("*").eq("id",id).maybeSingle(),papelAtendimento(a)]);
  if(r.error)return {erro:json({error:"Falha ao consultar a fila."},503)};
  const c=r.data as Conversa|null;
  if(!c)return {erro:json({error:"Conversa não encontrada."},404)};
  if(!podeVer(a,papel,c)||(!c.setor&&!c.responsavel&&!podeTriar(papel)))return {erro:json({error:"Conversa fora da sua fila."},403)};
  if(!/^\+?\d{8,16}$/.test(c.telefone))return {erro:json({error:"Selecione uma conversa de WhatsApp."},400)};
  const conta=contaCatalogoMeta();if(!conta)return {erro:json({error:"Os modelos precisam da Cloud API da Meta ativa nesta conta."},503)};
  const {data,error}=await db.from("atendimento_catalogo_meta").select("modelos,sincronizado_em").eq("conta",conta).maybeSingle();
  if(error)return {erro:json({error:"Falha ao carregar o catálogo."},503)};
  return {db,c,a,modelos:(data?.modelos??[]) as ModeloAtendimento[],sincronizado:data?.sincronizado_em??null};
}
export async function GET(_req:Request,ctx:Ctx){const p=await preparar(ctx);if(p.erro)return p.erro;
  return json({modelos:p.modelos.filter(m=>m.status==="APPROVED"),sincronizado:p.sincronizado});}
export async function POST(req:Request,ctx:Ctx){
  if(!conferirOrigem(req).ok)return json({error:"Origem não autorizada."},403);
  const p=await preparar(ctx);if(p.erro)return p.erro;
  const {a,c,db}=p,b=await jsonLimitado(req,20000);
  if(!b||typeof b.pedido!=="string"||!uuid.test(b.pedido)||typeof b.modelo!=="string"||!Array.isArray(b.valores))return json({error:"Pedido inválido."},400);
  const m=p.modelos.find(x=>x.id===b.modelo);
  if(!m)return json({error:"Modelo ausente do catálogo desta conta."},404);
  const assinatura=createHash("sha256").update(JSON.stringify([c.id,a.userId,m.id,b.valores])).digest("hex");
  const anterior=async()=>{
    const r=await db.from("atendimento_envios_modelo").select("assinatura,situacao,wa_id").eq("id",b.pedido).eq("conversa_id",c.id).eq("autor",a.userId).maybeSingle();
    if(r.error)return json({error:"Falha ao consultar o envio."},503);
    if(!r.data)return null;
    if(r.data.assinatura!==assinatura)return json({error:"Este pedido pertence a outro envio."},409);
    if(r.data.situacao==="incerto"&&r.data.wa_id){
      const conf=await db.rpc("fn_atendimento_confirmar_modelo",{p_pedido:b.pedido,p_wa_id:r.data.wa_id});
      if(!conf.error)return json({ok:true});
    }
    return r.data.situacao==="confirmado"?json({ok:true}):json({error:r.data.situacao==="recusado"?"A Meta recusou este envio.":"O envio aguarda confirmação. Confira o histórico antes de tentar novamente."},409);
  };
  const repetido=await anterior();if(repetido)return repetido;
  const bloqueio=await db.from("atendimento_bloqueados").select("telefone").eq("telefone",c.telefone).maybeSingle();
  if(bloqueio.error||bloqueio.data)return json({error:"Envio indisponível para este contato."},bloqueio.error?503:403);
  if(!(await limitar("atendimento:"+a.userId,60,600)).permitido)return json({error:"Aguarde antes de enviar novamente."},429);
  const atual=await verificarModeloMeta(m.id).catch(()=>null);
  if(!atual||atual.id!==m.id||atual.nome!==m.nome||atual.idioma!==m.idioma||atual.status!=="APPROVED")return json({error:"A Meta não confirmou que o modelo está aprovado."},409);
  const versao=(v:ModeloAtendimento)=>JSON.stringify([v.campos.map(c=>[c.componente,c.chave,c.indice??null,c.nomeado,c.formato??null]),v.corpo,v.cabecalho,v.rodape]);
  if(versao(atual)!==versao(m))return json({error:"A definição mudou. Sincronize o catálogo antes de enviar."},409);
  const envio=preencherModelo(atual,b.valores);
  if(!envio)return json({error:"Confira os parâmetros solicitados pelo modelo."},400);
  const reserva=await db.from("atendimento_envios_modelo").insert({id:b.pedido,conversa_id:c.id,autor:a.userId,assinatura,modelo:m.nome,texto:envio.texto});
  if(reserva.error){if(reserva.error.code==="23505")return await anterior()??json({error:"Pedido já utilizado."},409);return json({error:"Não foi possível reservar o envio."},503);}
  let wa:string;
  try {wa=await enviarModeloWhatsapp(c.telefone.replace(/^\+/,""),[],{name:atual.nome,language:{code:atual.idioma}},undefined,envio.componentes);}
  catch(e){
    const incerto=!(e instanceof MetaErro)||e.entregaIncerta;
    await db.from("atendimento_envios_modelo").update({situacao:incerto?"incerto":"recusado"}).eq("id",b.pedido).eq("situacao","reservado");
    return json({error:incerto?"A Meta não confirmou a entrega. Confira o histórico antes de repetir.":"A Meta recusou o envio do modelo."},incerto?503:422);
  }
  const registro=await db.rpc("fn_atendimento_confirmar_modelo",{p_pedido:b.pedido,p_wa_id:wa});
  if(registro.error) {
    await db.from("atendimento_envios_modelo").update({situacao:"incerto",wa_id:wa}).eq("id",b.pedido).eq("situacao","reservado");
    return json({error:"A Meta aceitou o envio. O registro local aguarda reconciliação."},503);
  }
  return json({ok:true});
}
