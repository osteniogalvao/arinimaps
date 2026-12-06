import { usarTokenCaixa } from "@/lib/atendimento-api-token";
import { ipDoPedido, limitar, respostaLimite } from "@/lib/seguranca/limite";

export const dynamic = "force-dynamic";
async function atender(req: Request, operacao: "ler" | "situacao") {
  const porIp = await limitar("caixa-api:ip:" + ipDoPedido(req), 180, 60);
  if (!porIp.permitido) return respostaLimite(porIp, "solicitações");
  return usarTokenCaixa(req, operacao);
}
export function GET(req: Request) { return atender(req, "ler"); }
export function PATCH(req: Request) { return atender(req, "situacao"); }
