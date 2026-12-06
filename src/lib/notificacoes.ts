import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { emailDoProfile, sendEmail } from "@/lib/notify";
import { urlDoSite } from "@/lib/compartilhar";

export type Nivel = "info" | "atencao" | "critico";

/**
 * Notificação em 3 níveis (migration 0067): info fica só no sino; atenção
 * aparece em destaque; crítico também vai por e-mail na hora. `chave` evita
 * avisar duas vezes a mesma coisa. Nunca lança.
 */
export async function notificar(userId: string | null | undefined, nivel: Nivel, titulo: string, texto: string | null, link: string | null, chave?: string) {
  if (!userId) return;
  try {
    const conversa = link?.match(/^\/admin\/atendimento\?conversa=([\da-f-]{36})$/i)?.[1];
    if (conversa) {
      const acesso = await supabaseAdmin().rpc("fn_atendimento_recebe_aviso", { p_pessoa: userId, p_conversa: conversa });
      if (acesso.error || !acesso.data) return;
    }
    const chaveRegistro = chave || (nivel === "critico" ? "critico:" + randomUUID() : null);
    const { error } = await supabaseAdmin().rpc("fn_notificar", {
      p_user: userId, p_nivel: nivel, p_titulo: titulo, p_texto: texto ?? "", p_link: link ?? "", p_chave: chaveRegistro,
    });
    if (error) return;
    if (nivel === "critico" && chaveRegistro) {
      const { data: aviso, error: erroAviso } = await supabaseAdmin().from("notificacoes").select("id,email_em")
        .eq("user_id", userId).eq("chave", chaveRegistro).maybeSingle();
      if (erroAviso || !aviso || aviso.email_em) return;
      const site = urlDoSite();
      const aceito = await sendEmail(await emailDoProfile(userId), titulo, `${texto ?? ""}\n\n${link ? site + link : ""}`.trim(), "notificacao-" + aviso.id);
      if (!aceito) return;
      await supabaseAdmin().from("notificacoes").update({ email_em: new Date().toISOString() })
        .eq("id", aviso.id).is("email_em", null);
    }
  } catch (e) {
    console.error("notificar:", e);
  }
}
