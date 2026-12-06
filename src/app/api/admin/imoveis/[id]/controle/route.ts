import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { STATUS_PARECER } from "@/lib/imovel/partes";
import { PAPEIS_IMOVEL } from "@/lib/registros";
import { supabaseAdmin } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const erro = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request, ctx: RouteContext<"/api/admin/imoveis/[id]/controle">) {
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "juridico", "administrativo", "diretoria")) return erro("Acesso restrito à equipe responsável.", 403);
  const { id } = await ctx.params;
  if (!UUID.test(id)) return erro("Imóvel inválido.", 404);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return erro("Dados inválidos.");
  const db = supabaseAdmin();
  const { data: p, error: leitura } = await db.from("properties").select("id").eq("id", id).maybeSingle();
  if (leitura) return erro("Não foi possível consultar o imóvel.", 503);
  if (!p) return erro("Imóvel não encontrado.", 404);
  if (b.acao === "parecer") {
    if (!temSetor(a, "juridico", "diretoria")) return erro("A análise é de responsabilidade do Jurídico.", 403);
    if (!Object.hasOwn(STATUS_PARECER, b.status) || ["matricula_atualizada", "tem_onus", "apto_juridicamente"].some((k) => typeof b[k] !== "boolean") ||
        typeof b.observacoes !== "string" || b.observacoes.length > 5000) return erro("Confira os campos da análise.");
    const linha = { status: b.status, matricula_atualizada: b.matricula_atualizada, tem_onus: b.tem_onus, apto_juridicamente: b.apto_juridicamente,
      observacoes: b.observacoes.trim(), responsavel: a.userId };
    const consulta = b.versao
      ? db.from("crm_pareceres_imovel").update(linha).eq("property_id", id).eq("updated_at", b.versao)
      : db.from("crm_pareceres_imovel").insert({ ...linha, property_id: id });
    const { data, error } = await consulta.select("updated_at").maybeSingle();
    if (error && error.code !== "23505") return erro("Não foi possível salvar o parecer.", 503);
    if (!data || error) return erro("O parecer foi atualizado. Recarregue a ficha para consultar a nova versão.", 409);
  } else if (b.acao === "vincular") {
    if (!PAPEIS_IMOVEL.some(([k]) => k === b.papel) || !["cliente", "proprietario"].includes(b.origem) ||
        !UUID.test(b.pessoa_id ?? "") || typeof b.observacao !== "string" || b.observacao.length > 1000) return erro("Escolha a pessoa, o papel e uma observação de até 1.000 caracteres.");
    const cliente = b.origem === "cliente";
    const { data: pessoa, error: erroPessoa } = await db.from(cliente ? "crm_clientes_equipe" : "crm_proprietarios_equipe")
      .select("id").eq("id", b.pessoa_id).eq("ativo", true).maybeSingle();
    if (erroPessoa) return erro("Não foi possível consultar a pessoa.", 503);
    if (!pessoa) return erro("Cadastro inativo ou inexistente.", 404);
    const { error } = await db.from("crm_imovel_partes").insert({ property_id: id, [cliente ? "cliente_id" : "proprietario_id"]: pessoa.id,
      papel: b.papel, observacao: b.observacao.trim() || null, criado_por: a.userId });
    if (error?.code === "23505") return erro("A pessoa já tem esse papel no imóvel.", 409);
    if (error) return erro("Não foi possível vincular a pessoa.", 503);
  } else if (b.acao === "desvincular") {
    if (!UUID.test(b.vinculo_id ?? "")) return erro("Vínculo inválido.");
    const { data, error } = await db.from("crm_imovel_partes").delete().eq("id", b.vinculo_id).eq("property_id", id).select("id").maybeSingle();
    if (error) return erro("Não foi possível retirar o vínculo.", 503);
    if (!data) return erro("Vínculo não encontrado neste imóvel.", 404);
  } else return erro("Ação desconhecida.");
  await logAudit({ user_id: a.userId, acao: "imovel_" + b.acao, entidade: "properties", entidade_id: id, property_id: id });
  return Response.json({ ok: true });
}
