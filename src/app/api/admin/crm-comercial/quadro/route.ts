import { NextResponse } from "next/server";
import { ator, temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { LEAD_STAGES } from "@/lib/crm2/tipos";

export async function PATCH(request: Request) {
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "comercial", "administrativo", "recepcao")) {
    return NextResponse.json({ error: "Acesso de edição de leads necessário." }, { status: 403 });
  }
  const b = await request.json().catch(() => null);
  if (!b || !["importado", "qualificacao"].includes(b.tipo) || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(b.id)
    || !(b.de === "sem_etapa" || LEAD_STAGES.some(s => s.key === b.de)) || !LEAD_STAGES.some(s => s.key === b.para)) {
    return NextResponse.json({ error: "Confira a ficha e as etapas." }, { status: 400 });
  }
  const { error } = await supabaseAdmin().rpc("fn_quadro_mover_qualificacao", {
    p_autor: a.userId, p_id: b.id, p_tipo: b.tipo, p_de: b.de, p_para: b.para,
  });
  if (!error) return NextResponse.json({ ok: true });
  return NextResponse.json({ error: error.code === "P0001" ? error.message : error.code === "P0002" ? "A ficha não pertence mais a este funil. Atualize o quadro." : "Não foi possível alterar a etapa." },
    { status: error.code === "P0002" ? 404 : error.code === "P0001" ? 409 : error.code === "42501" ? 403 : 500 });
}
