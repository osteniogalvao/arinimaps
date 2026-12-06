import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enviarArquivoWhatsapp } from "@/lib/meta";

type Entrada = {id?:string; conversa:string; telefone:string; oportunidade?:string|null; autor:string|null;
  dados:Buffer; mime:string; tipo:"image"|"audio"|"video"|"document"; nome:string; legenda:string};

/** A cópia particular e o registro existem antes do envio. Uma repetição do mesmo ID não dispara duas mensagens. */
export async function enviarMidiaNaConversa(e:Entrada){
  const id=e.id||randomUUID(),db=supabaseAdmin();
  const nome=e.nome.replace(/[^\w.\- ]+/g,"_").slice(0,120)||"arquivo";
  const texto=e.tipo==="audio"?"[audio]":e.legenda||(e.tipo==="document"?"[document] "+nome:`[${e.tipo}]`);
  const reserva=await db.from("whatsapp_mensagens").insert({id,telefone:e.telefone,direcao:"saida",tipo:e.tipo,texto,
    conversa_id:e.conversa,opportunity_id:e.oportunidade??null,enviado_por:e.autor,status:"preparando",canal:"whatsapp"});
  if(reserva.error){
    if(reserva.error.code==="23505"){
      const ant=await db.from("whatsapp_mensagens").select("status,conversa_id,enviado_por").eq("id",id).maybeSingle();
      if(ant.data?.conversa_id===e.conversa && ant.data.enviado_por===e.autor && ["sent","read","delivered","enviada","entregue","lida"].includes(ant.data.status))return {id,duplicada:true};
      throw new Error("O envio já foi registrado. Confira a conversa.");
    }
    throw new Error("Não foi possível registrar o envio.");
  }
  const copia=await db.storage.from("docs").upload(`whatsapp/midia/${id}/${nome}`,e.dados,{contentType:e.mime,upsert:false});
  if(copia.error){
    await db.from("whatsapp_mensagens").update({status:"falha",erro:"Falha na cópia privada antes do envio."}).eq("id",id);
    throw new Error("Não foi possível guardar o arquivo. O envio foi interrompido.");
  }
  let codigo:string;
  try{
    codigo=e.telefone.startsWith("wa:")
      ? await (await import("@/lib/whatsapp/linhas")).enviarNaLinha(e.telefone,e.legenda,{tipo:e.tipo,dados:e.dados,nome,mime:e.mime,legenda:e.legenda})
      : await enviarArquivoWhatsapp(e.telefone,{tipo:e.tipo,base64:e.dados.toString("base64"),mimetype:e.mime,nome,legenda:e.tipo==="audio"?undefined:e.legenda});
  }catch(e){
    await db.from("whatsapp_mensagens").update({status:"falha",erro:"O provedor não confirmou o envio."}).eq("id",id);
    throw e;
  }
  const gravada=await db.from("whatsapp_mensagens").update({wa_id:codigo,status:"sent",erro:null}).eq("id",id).eq("status","preparando").select("id").maybeSingle();
  if(gravada.error||!gravada.data)throw new Error("O provedor aceitou o arquivo. A cópia está guardada; confira a confirmação antes de reenviar.");
  return {id,duplicada:false};
}
