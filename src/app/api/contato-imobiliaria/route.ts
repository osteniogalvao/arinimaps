import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { jsonLimitado } from "@/lib/seguranca/json-limitado";
import { conferirOrigem } from "@/lib/seguranca/origem";
import { ipDoPedido, limitar, respostaLimite } from "@/lib/seguranca/limite";
import { FUNIL_QUALIFICACAO } from "@/lib/crmSetores";

const erro = (error:string,status:number) => Response.json({ error }, { status });
const interesses = new Set(["compra","locacao","rural","investimento"]);
export async function POST(request:Request) {
  if (!conferirOrigem(request).ok) return erro("Origem inválida.",403);
  const limite = await limitar("contato-imobiliaria:"+ipDoPedido(request),8,600);
  if (!limite.permitido) return respostaLimite(limite,"envios");
  const b = await jsonLimitado(request,10_000);
  const txt = (val:unknown) => typeof val==="string" ? val.trim() : "";
  const nome=txt(b?.nome), telefone=txt(b?.whatsapp), email=txt(b?.email), mensagem=txt(b?.mensagem), interesse=txt(b?.interesse);
  const pedido=txt(b?.pedido);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(pedido) || b?.aceite!=="on" || !interesses.has(interesse) || !nome || nome.length>180 ||
    telefone.length>30 || !/^\+?[\d ()-]+$/.test(telefone) || !/^\d{8,15}$/.test(telefone.replace(/\D/g,"")) || mensagem.length>2000 ||
    (email && (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))) return erro("Confira os campos e autorize o contato.",400);
  // A mesma ficha submetida duas vezes tem um único identificador. O cliente nunca escolhe o ID de um registro existente.
  const hash=createHash("sha256").update(JSON.stringify(["contato-imobiliaria",pedido,nome,telefone,email,mensagem,interesse])).digest("hex");
  const id=[hash.slice(0,8),hash.slice(8,12),"5"+hash.slice(13,16),"8"+hash.slice(17,20),hash.slice(20,32)].join("-");
  const db=supabaseAdmin();
  const ficha=await db.rpc("fn_qualificar_interessado",{p_id:id,p_autor:null,p_nome:nome,p_observacoes:mensagem,p_etapa_antiga:null,
    p_dados:{whatsapp:telefone,email:email||null,origem:"site",autorizou_contato:true,[interesse]:true}});
  if (ficha.error) {
    const anterior=await db.from("crm_itens").select("id").eq("id",id).eq("pipeline_id",FUNIL_QUALIFICACAO).maybeSingle();
    if (!anterior.data) return erro("Não foi possível registrar o contato.",503);
  }
  return Response.json({ok:true});
}
