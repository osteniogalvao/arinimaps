import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Ponto visto pelo gestor do setor (documento do Carlos, 03/12/2026, seção 2:
 * "disponibilizar ao gestor acesso aos relatórios de ponto e acompanhamento
 * dos funcionários"). O gestor vê quem atua nos setores que ele gere (0161);
 * decidir ajuste e mudar jornada continuam com a Diretoria.
 */
export async function setoresGeridos(userId: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin().from("profiles").select("setores_gestor").eq("user_id", userId).maybeSingle();
  // antes da 0161 não há gestor
  if (error) return [];
  return ((data?.setores_gestor ?? []) as string[]).filter((s) => s !== "diretoria");
}

/** Pessoas da equipe que atuam em algum dos setores informados. */
export async function equipeDosSetores(setores: string[]): Promise<Set<string>> {
  if (!setores.length) return new Set();
  const { data } = await supabaseAdmin().from("profiles").select("user_id").in("role", ["admin_central", "analista_arini"])
    .eq("ativo", true).overlaps("setores", setores);
  return new Set((data ?? []).map((p) => p.user_id as string));
}
