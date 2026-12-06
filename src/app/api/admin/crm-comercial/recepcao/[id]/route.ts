import { ator, temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { marcarPrimeiroAtendimento } from "@/lib/central";

const falha = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/admin/crm-comercial/recepcao/[id]">,
) {
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "recepcao", "comercial", "administrativo"))
    return falha("Sem permissão para registrar.", 403);
  const { id } = await params;
  const b = await request.json().catch(() => null);
  const admin = supabaseAdmin();
  const { data: op, error } = await admin
    .from("oportunidades_oficiais")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (error) return falha("Falha ao consultar a oportunidade.", 500);
  if (!op) return falha("Oportunidade não encontrada.", 404);
  const descricao = String(b?.descricao ?? "").trim();
  if (b?.tipo === "interacao") {
    if (
      !["Ligação", "WhatsApp", "Reunião", "Visita", "Proposta", "E-mail", "Nota"].includes(b.categoria) ||
      !descricao ||
      descricao.length > 2000
    )
      return falha("Confira o tipo e o conteúdo da interação.", 400);
    const { error } = await admin
      .from("opportunity_events")
      .insert({
        opportunity_id: id,
        tipo: "interacao_recepcao",
        descricao: `${b.categoria} · ${descricao}`,
        autor: a.userId,
      });
    if (error) return falha("Falha ao registrar a interação.", 500);
    await marcarPrimeiroAtendimento(id, a.userId);
  } else if (b?.tipo === "agenda") {
    const dataLocal = (valor: unknown) =>
      typeof valor === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(valor) ? valor + "-03:00" : null;
    const { error } = await (
      await supabaseServer()
    ).rpc("fn_agendar_lead", {
      p_oportunidade: id,
      p_tipo: b.categoria,
      p_inicio: dataLocal(b.inicio),
      p_fim: dataLocal(b.fim),
      p_observacoes: descricao,
      p_setor: ["recepcao", "comercial", "administrativo"].find((s) => a.setores.some((v) => v === s)),
    });
    if (error)
      return falha(
        error.code === "22023"
          ? "Confira o período, o tipo e as observações."
          : "Não foi possível agendar para este setor.",
        error.code === "42501" ? 403 : 400,
      );
  } else return falha("Ação inválida.", 400);
  return Response.json({ ok: true });
}
