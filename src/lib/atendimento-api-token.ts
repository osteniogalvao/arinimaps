import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CorpoMuitoGrande, limitarFluxo } from "@/lib/seguranca/corpo-limitado";
import { limitar, respostaLimite } from "@/lib/seguranca/limite";

export const uuidApiCaixa = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const resumoToken = (valor: string) => createHash("sha256").update(valor).digest("hex");
export const gerarTokenCaixa = () => "aibcaixa_" + randomBytes(32).toString("hex");
export const respostaToken = (conteudo: unknown, status = 200) =>
  Response.json(conteudo, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

export async function pedidoApiCaixa(req: Request) {
  if (!req.body) return null;
  const obj: unknown = await new Response(limitarFluxo(req.body, 16384)).json();
  return obj && typeof obj === "object" && !Array.isArray(obj) ? obj as Record<string,unknown> : null;
}
export function erroPedidoToken(erro: unknown) {
  return respostaToken({ error: "Corpo inválido ou muito extenso." }, erro instanceof CorpoMuitoGrande ? 413 : 400);
}
export async function usarTokenCaixa(req: Request, operacao: "ler" | "situacao") {
  const token = req.headers.get("authorization")?.match(/^Bearer (aibcaixa_[a-f0-9]{64})$/i)?.[1];
  if (!token) return respostaToken({ error: "Credencial indisponível." }, 401);
  const db = supabaseAdmin();
  const hash = resumoToken(token);
  // O contador usa apenas o UUID de uma credencial vigente. A RPC revalida a autorização ao operar.
  const credencial = await db.from("atendimento_api_tokens").select("id,caixa:atendimento_filas!inner(ativo,tipo)")
    .eq("token_hash", hash).is("revogado_em", null).gt("expira_em", new Date().toISOString())
    .eq("caixa.ativo", true).eq("caixa.tipo", "caixa").maybeSingle();
  if (credencial.error) return respostaToken({ error: "Não foi possível consultar a Caixa." }, 503);
  if (!credencial.data) return respostaToken({ error: "Credencial indisponível." }, 401);
  const porCredencial = await limitar("caixa-api:credencial:" + credencial.data.id, 60, 60);
  if (!porCredencial.permitido) return respostaLimite(porCredencial, "solicitações");
  const params = new URL(req.url).searchParams;
  let conversa: unknown = params.get("id"), status: unknown = null;
  const apos = params.get("apos");
  if (operacao === "situacao") {
    try {
      const pedido = await pedidoApiCaixa(req);
      conversa = pedido?.id;
      status = pedido?.status;
    } catch (erro) { return erroPedidoToken(erro); }
    if (!conversa || !["aberta","pendente","resolvida"].includes(String(status))) {
      return respostaToken({ error: "Informe a conversa e a situação." }, 400);
    }
  }
  if ((conversa != null && (typeof conversa !== "string" || !uuidApiCaixa.test(conversa))) ||
      (apos != null && (!uuidApiCaixa.test(apos) || conversa != null || operacao !== "ler"))) {
    return respostaToken({ error: "Identificador inválido." }, 400);
  }
  const { data, error } = await db.rpc("fn_atendimento_api_caixa", {
    p_hash: hash, p_operacao: operacao, p_conversa: conversa ?? null, p_status: status, p_apos: apos,
  });
  if (!error) return respostaToken(data);
  if (error.code === "28000") return respostaToken({ error: "Credencial indisponível." }, 401);
  if (error.code === "42501") return respostaToken({ error: "Escopo insuficiente." }, 403);
  if (error.code === "P0002") return respostaToken({ error: "Conversa indisponível." }, 404);
  if (error.code === "22023") return respostaToken({ error: "Situação inválida." }, 400);
  return respostaToken({ error: "Não foi possível consultar a Caixa." }, 503);
}
