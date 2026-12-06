import { ator, temSetor } from "@/lib/authz";
import { erroPedidoToken, gerarTokenCaixa, pedidoApiCaixa, respostaToken, resumoToken, uuidApiCaixa } from "@/lib/atendimento-api-token";
import { supabaseAdmin } from "@/lib/supabase/admin";

async function gerenciar(req: Request, revogar = false) {
  const pessoa = await ator();
  if (!pessoa || pessoa.somenteLeitura || !temSetor(pessoa, "diretoria")) {
    return respostaToken({ error: "Acesso de escrita da Diretoria necessário." }, pessoa ? 403 : 401);
  }
  let dados;
  try { dados = await pedidoApiCaixa(req); } catch (erro) { return erroPedidoToken(erro); }
  if (!dados) return respostaToken({ error: "Pedido inválido." }, 400);
  const db = supabaseAdmin();
  if (revogar) {
    if (typeof dados.id !== "string" || !uuidApiCaixa.test(dados.id)) return respostaToken({ error: "Identificador inválido." }, 400);
    const { error } = await db.from("atendimento_api_tokens").update({ revogado_em: new Date().toISOString(), revogado_por: pessoa.userId })
      .eq("id", dados.id).is("revogado_em", null);
    return error ? respostaToken({ error: "Falha ao revogar." }, 503) : respostaToken({ ok: true });
  }
  const destino = typeof dados.destinatario === "string" ? dados.destinatario.trim() : "";
  const caixa = dados.caixa, dias = dados.dias, leitura = dados.leitura === true, escrita = dados.escrita === true;
  if (!destino || destino.length > 120 || typeof caixa !== "string" || !uuidApiCaixa.test(caixa) ||
      typeof dias !== "number" || !Number.isInteger(dias) || dias < 1 || dias > 365 || !(leitura || escrita)) {
    return respostaToken({ error: "Informe sistema destinatário, caixa ativa, validade de 1 a 365 dias e ao menos uma permissão." }, 400);
  }
  const fila = await db.from("atendimento_filas").select("id").eq("id", caixa).eq("ativo", true).eq("tipo", "caixa").maybeSingle();
  if (fila.error) return respostaToken({ error: "Falha ao consultar a caixa." }, 503);
  if (!fila.data) return respostaToken({ error: "Caixa indisponível." }, 400);
  const token = gerarTokenCaixa();
  const { error } = await db.from("atendimento_api_tokens").insert({
    caixa_id: caixa, destinatario: destino, criado_por: pessoa.userId, leitura, escrita,
    expira_em: new Date(Date.now() + dias * 86400000).toISOString(), token_hash: resumoToken(token), prefixo: token.slice(0, 17),
  });
  return error ? respostaToken({ error: "Falha ao emitir o token." }, 503) : respostaToken({ token }, 201);
}
export function POST(req: Request) { return gerenciar(req); }
export function DELETE(req: Request) { return gerenciar(req, true); }
