import { requisicaoBot } from "@/lib/atendimento-integracoes-externas";

export async function POST(req: Request){return requisicaoBot(req,"transferir");}
