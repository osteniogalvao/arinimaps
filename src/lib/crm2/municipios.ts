import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** Municípios atendidos (para o seletor de cidade do formulário). */
export async function municipiosAtivos(): Promise<{ id: string; nome: string; uf: string }[]> {
  const { data } = await supabaseAdmin().from("municipalities").select("id, nome, uf").eq("ativo", true).order("nome").limit(1000);
  return (data ?? []) as { id: string; nome: string; uf: string }[];
}
