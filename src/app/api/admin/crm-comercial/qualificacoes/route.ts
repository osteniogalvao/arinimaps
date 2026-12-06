import { NextResponse } from "next/server";
import { ator, temSetor } from "@/lib/authz";
import { FUNIL_QUALIFICACAO, normalizarDados, type CampoCrm } from "@/lib/crmSetores";
import { supabaseAdmin } from "@/lib/supabase/admin";

const erro = (mensagem: string, status: number) => NextResponse.json({ error: mensagem }, { status });
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export async function POST(req: Request) {
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "comercial", "recepcao", "administrativo")) return erro("Acesso de edição de leads necessário.", 403);
  const b = await req.json().catch(() => null);
  if (!b || typeof b.id !== "string" || !uuid.test(b.id)) return erro("Identificador inválido.", 400);
  const db = supabaseAdmin();
  if (b.acao === "converter") {
    if (typeof b.codigo !== "string" || !b.codigo.trim() || b.codigo.length > 40) return erro("Informe o código do imóvel.", 400);
    const r = await db.rpc("fn_converter_qualificacao", { p_item: b.id, p_autor: a.userId, p_codigo_imovel: b.codigo.trim(), p_vincular: b.vincular === true });
    if (r.error) return erro(r.error.code === "P0001" ? r.error.message : "Falha ao vincular a oportunidade.", r.error.code === "P0001" ? 409 : 503);
    return NextResponse.json(r.data);
  }
  if (b.acao !== "criar" || typeof b.nome !== "string" || !b.nome.trim() || b.nome.length > 200) return erro("Informe o nome do interessado.", 400);
  if (!b.dados || typeof b.dados !== "object" || Array.isArray(b.dados)) return erro("Campos de qualificação inválidos.", 400);
  const campos = await db.from("crm_campos").select("*").eq("pipeline_id", FUNIL_QUALIFICACAO);
  if (campos.error || !campos.data?.length) return erro("Não foi possível consultar os campos.", 503);
  const dados = normalizarDados(campos.data as CampoCrm[], b.dados);
  const r = await db.rpc("fn_qualificar_interessado", {
    p_id: b.id, p_autor: a.userId, p_nome: b.nome.trim(), p_observacoes: typeof b.observacoes === "string" ? b.observacoes : null, p_dados: dados,
  });
  if (r.error) return erro(r.error.code === "P0001" ? r.error.message : "Falha ao registrar o interessado.", r.error.code === "P0001" ? 409 : 503);
  return NextResponse.json({ item: r.data });
}
