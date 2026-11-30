import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enviarPeloCanal } from "@/lib/meta-mensagens";
import { ETIQUETA_SEM_CAMPANHAS, PEDE_PARAR_CAMPANHAS } from "@/lib/atendimento-campanhas";

/**
 * "PARAR CAMPANHAS" (0182): o contato ganha a etiqueta sem-campanhas e não
 * entra em mais nenhum disparo. A mensagem e a confirmação ficam no histórico
 * da conversa. Devolve true quando tratou a mensagem (o resto do fluxo pula).
 */
export async function pararCampanhas(telefone: string, texto: string, waId: string, recebida: string | null) {
  if (!PEDE_PARAR_CAMPANHAS.test(texto)) return false;
  const db = supabaseAdmin();
  const { data: c } = await db.from("atendimento_conversas").select("id, etiquetas").eq("telefone", telefone).maybeSingle();
  if (!c) return false;
  const etiquetas = [...new Set([...(c.etiquetas ?? []), ETIQUETA_SEM_CAMPANHAS])];
  await db.from("atendimento_conversas").update({ etiquetas }).eq("id", c.id);
  await db.from("whatsapp_mensagens").insert({ wa_id: waId, telefone, recebida_em: recebida, direcao: "entrada", tipo: "text", texto, conversa_id: c.id });
  const resposta = "Pronto, você não vai mais receber nossas campanhas. Se precisar de algo, é só escrever aqui.";
  try {
    const saida = await enviarPeloCanal(telefone, resposta);
    await db.from("whatsapp_mensagens").insert({ wa_id: saida || null, telefone, direcao: "saida", texto: resposta, conversa_id: c.id, status: "sent" });
  } catch (e) {
    console.error("campanhas: confirmação de saída não enviada", e instanceof Error ? e.message : e);
  }
  return true;
}
