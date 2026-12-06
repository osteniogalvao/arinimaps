"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { logAudit } from "@/lib/audit";

export async function abrirNaCaptacao(form: FormData) {
  const user = await exigirSetor("operacoes", "administrativo", "comercial", "diretoria");
  if (user.equipe_acesso === "leitura") redirect("/admin/crm-antigo?falha=permissao");
  const origem = String(form.get("id") ?? "");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(origem)) redirect("/admin/crm-antigo?falha=origem");
  const { data, error } = await supabaseAdmin().rpc("fn_crm_importar_captacao", { p_origem: origem, p_autor: user.id, p_confirmar_titulo: form.get("confirmar_titulo") === "on" });
  if (error || !data) redirect("/admin/crm-antigo?falha=" + (error?.message.includes("Confira a correspondência") ? "conferencia" : "importacao"));
  await logAudit({ user_id: user.id, acao: "crm_negocios_imovel_reconciliado", entidade: "properties", entidade_id: data, property_id: data });
  revalidatePath("/admin/crm-antigo");
  redirect(`/admin/captacao/${data}`);
}
