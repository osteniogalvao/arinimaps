import { requisicaoBot } from "@/lib/atendimento-integracoes-externas";

export async function GET(req: Request, {params}:RouteContext<"/api/bot/v1/conversas/[id]">){return requisicaoBot(req,"consultar",(await params).id);}
