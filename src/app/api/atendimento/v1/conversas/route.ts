import { usarTokenCaixa } from "@/lib/atendimento-api-token";

export const dynamic = "force-dynamic";
export function GET(req: Request) { return usarTokenCaixa(req, "ler"); }
export function PATCH(req: Request) { return usarTokenCaixa(req, "situacao"); }
