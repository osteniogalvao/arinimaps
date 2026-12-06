import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lerEmLotes } from "@/lib/supabase/lotes";
import type { Ator } from "@/lib/authz";
import { podeVer, type Conversa, type PapelAtendimento } from "@/lib/atendimento";
import { canalDoContatoRotulo, PERFIL_LABEL } from "@/lib/atendimento-rotulos";

export const CANAIS = ["WhatsApp", "Instagram", "Messenger", "Telegram", "Chat do site", "E-mail", "SMS", "API"];
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export type Contato = {
  telefone: string; nome: string | null; perfil_tipo: string | null; etiquetas: string[];
  ultima: Conversa; conversas: number; abertas: number;
};
export type FiltroContatos = { busca: string; canal: string; perfil: string };

export function filtroContatos(sp: Record<string, string | string[] | undefined>): FiltroContatos {
  return {
    busca: typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "",
    canal: typeof sp.canal === "string" && CANAIS.includes(sp.canal) ? sp.canal : "",
    perfil: typeof sp.perfil === "string" && sp.perfil in PERFIL_LABEL ? sp.perfil : "",
  };
}

/**
 * Contatos do atendimento: uma linha por pessoa que já falou com a empresa,
 * juntando as conversas pelo telefone (ou pela conta da rede social). Cada
 * pessoa vê só os contatos das conversas que já pode ver no atendimento.
 */
export async function lerContatos(a: Ator, papel: PapelAtendimento, f: FiltroContatos) {
  const { data, error } = await lerEmLotes<Conversa>((de, ate) => supabaseAdmin().from("atendimento_conversas")
    .select("id, codigo, telefone, nome, perfil_tipo, setor, responsavel, fila_equipe_id, fila_caixa_id, status, etiquetas, ultima_mensagem_em, ultimo_texto")
    .order("ultima_mensagem_em", { ascending: false }).order("id").range(de, ate) as never, { maximo: 20_000 });
  const porContato = new Map<string, Contato>();
  for (const c of data) {
    if (!podeVer(a, papel, c)) continue;
    const x = porContato.get(c.telefone);
    if (!x) porContato.set(c.telefone, { telefone: c.telefone, nome: c.nome, perfil_tipo: c.perfil_tipo, etiquetas: [...(c.etiquetas ?? [])], ultima: c, conversas: 1, abertas: c.status !== "resolvida" ? 1 : 0 });
    else {
      x.conversas++; if (c.status !== "resolvida") x.abertas++;
      x.nome ??= c.nome; x.perfil_tipo ??= c.perfil_tipo;
      for (const e of c.etiquetas ?? []) if (!x.etiquetas.includes(e)) x.etiquetas.push(e);
    }
  }
  const termo = semAcento(f.busca), digitos = f.busca.replace(/\D/g, "");
  const contatos = [...porContato.values()].filter((c) =>
    (!f.busca || semAcento(c.nome ?? "").includes(termo) || (digitos.length >= 4 && c.telefone.includes(digitos)) || c.etiquetas.some((e) => semAcento(e).includes(termo)))
    && (!f.canal || canalDoContatoRotulo(c.telefone) === f.canal)
    && (!f.perfil || c.perfil_tipo === f.perfil));
  return { contatos, error };
}
