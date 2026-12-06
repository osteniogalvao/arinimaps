import { timingSafeEqual } from "node:crypto";
import { entregarEventosExternos } from "@/lib/atendimento-integracoes-externas";

export const maxDuration=90;
export async function POST(req:Request){
  const real=Buffer.from(process.env.SAUDE_TOKEN??""), recebido=Buffer.from(req.headers.get("x-saude-token")??"");
  if(!real.length||recebido.length!==real.length||!timingSafeEqual(recebido,real))return Response.json({error:"Não autorizado."},{status:401});
  return Response.json(await entregarEventosExternos());
}
