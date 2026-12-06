import "server-only";
import { FUNIL_QUALIFICACAO } from "@/lib/crmSetores";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** O Comercial pode consultar o registro original. O conteúdo da ficha encaminhada pertence ao setor atual. */
export async function importadosEncaminhados(ids: string[]) {
  const encaminhados = new Set<string>();
  if (!ids.length) return encaminhados;
  const { data, error } = await supabaseAdmin().from("crm_antigo_registros")
    .select("id_antigo,item:crm_itens!crm_item_id!inner(pipeline_id)")
    .eq("tabela","leads").in("id_antigo",ids).neq("item.pipeline_id", FUNIL_QUALIFICACAO);
  if (error) throw new Error("Não foi possível conferir o setor atual das fichas.");
  for (const vinculo of data ?? []) encaminhados.add(vinculo.id_antigo);
  return encaminhados;
}
