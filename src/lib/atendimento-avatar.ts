import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { evolutionFotoContato } from "@/lib/whatsapp/evolution";
const max=2*1024*1024;
export function cdnAvatar(url:string){
  if(!URL.canParse(url))return false;
  const u=new URL(url);
  return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&/(^|\.)whatsapp\.(net|com)$/i.test(u.hostname);
}
export async function atualizarAvatar(id:string,telefone:string,manual=false,baixar:typeof fetch=fetch){
  const db=supabaseAdmin(),agora=new Date().toISOString();
  const corte=new Date(Date.now()-(manual?60_000:30*86400_000)).toISOString();
  const reserva=await db.from("atendimento_conversas").update({avatar_tentativa_em:agora}).eq("id",id)
    .or("avatar_tentativa_em.is.null,avatar_tentativa_em.lt."+corte).select("id").maybeSingle();
  if(reserva.error)throw Error("Não foi possível registrar a solicitação.");
  if(!reserva.data)return "recente";
  const url=await evolutionFotoContato(telefone);
  if(!url||!cdnAvatar(url))return "indisponivel";
  const r=await baixar(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(6000)});
  if(!r.ok||!r.body||Number(r.headers.get("content-length")||0)>max)return "indisponivel";
  const leitor=r.body.getReader(),partes:Buffer[]=[];let total=0;
  for(;;){const v=await leitor.read();if(v.done)break;total+=v.value.length;if(total>max){await leitor.cancel();return "indisponivel";}partes.push(Buffer.from(v.value));}
  const bruto=Buffer.concat(partes),imagem=sharp(bruto,{limitInputPixels:4096*4096});
  const meta=await imagem.metadata();
  if(!["jpeg","png","webp"].includes(meta.format||""))return "indisponivel";
  const bytes=await imagem.rotate().resize(512,512,{fit:"inside",withoutEnlargement:true}).webp().toBuffer();
  const hash=createHash("sha256").update(bytes).digest("hex"),chave=`atendimento/avatars/${id}/${hash}.webp`;
  const gravada=await db.storage.from("docs").upload(chave,bytes,{contentType:"image/webp",upsert:false});
  if(gravada.error && !["409","Duplicate"].includes(String(("statusCode" in gravada.error?gravada.error.statusCode:undefined)??gravada.error.name)))throw Error("Falha ao guardar a foto.");
  const vinculo=await db.from("atendimento_conversas").update({avatar_arquivo:chave,avatar_em:agora}).eq("id",id).eq("avatar_tentativa_em",agora).select("id").maybeSingle();
  if(vinculo.error)throw Error("Falha ao vincular a foto.");
  return vinculo.data?"atualizada":"recente";
}
