"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";

const caminho = "/admin/financeiro/despesas-importadas";

export async function conciliarDespesa(form: FormData) {
  const user = await exigirSetor("financeiro", "administrativo");
  const id = String(form.get("id") ?? "");
  const acao = String(form.get("acao") ?? "");
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id) || !["criar", "vincular", "conferir"].includes(acao)) {
    redirect(caminho + "?aviso=invalida");
  }
  const codigo = String(form.get("codigo") ?? "").trim().toUpperCase();
  if (acao === "vincular" && !/^DP-\d{6,}$/.test(codigo)) redirect(caminho + "?aviso=codigo");
  const { error } = await supabaseAdmin().rpc("conciliar_despesa_antiga", { p_ator: user.id, p_id: id, p_acao: acao, p_codigo: codigo || null });
  if (error) redirect(caminho + "?aviso=" + (error.code === "23505" ? "vinculada" : error.code === "22023" ? "conferir" : "falha"));
  revalidatePath(caminho);
  revalidatePath("/admin/registros/despesas");
  redirect(caminho + "?aviso=salva");
}
