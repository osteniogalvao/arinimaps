import "server-only";
import type { Ator } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { estaAdiada, naAutomatica, nomeSetor, podeVer, SETORES_ATENDIMENTO, type PapelAtendimento } from "@/lib/atendimento";

export type Caixa = { id: string; rotulo: string; total?: number; naoLidas?: number };

/**
 * Caixas do atendimento com a contagem das conversas em aberto que a pessoa
 * enxerga. Usada na lista de conversas e no menu lateral do Atendimento.
 */
export async function caixasDoAtendimento(a: Ator, papel: PapelAtendimento) {
  const triagem = papel !== "atendente";
  const meusSetores = SETORES_ATENDIMENTO.filter((s) => triagem || a.setores.includes(s));
  const { data: abertas, error } = await supabaseAdmin().from("atendimento_conversas")
    .select("setor, responsavel, nao_lidas, status, menu_enviado_em, menu_respondido_em, ari_ativa_em, adiada_ate, adiada_em, ultima_entrada_em").neq("status", "resolvida").limit(5000);
  const todasVisiveis = (abertas ?? []).filter((c) => podeVer(a, papel, c));
  const visiveis = todasVisiveis.filter((c) => !estaAdiada(c));
  const adiadas = todasVisiveis.filter((c) => estaAdiada(c));
  const conta = (f: (c: (typeof visiveis)[number]) => boolean) => {
    const l = visiveis.filter(f);
    return { total: l.length, naoLidas: l.reduce((s, c) => s + (c.nao_lidas ? 1 : 0), 0) };
  };
  const caixas: Caixa[] = [
    { id: "minhas", rotulo: "Minhas conversas", ...conta((c) => c.responsavel === a.userId) },
    // só o que precisa de uma pessoa decidir; quem está no menu ou com a Ari fica em "Automático"
    ...(triagem ? [{ id: "central", rotulo: "Caixa central", ...conta((c) => !c.setor && !naAutomatica(c)) }] : []),
    ...meusSetores.map((s) => ({ id: "setor:" + s, rotulo: nomeSetor(s), ...conta((c) => c.setor === s) })),
    ...(triagem ? [{ id: "automatico", rotulo: "Automático (menu e Ari)", ...conta((c) => naAutomatica(c)) }] : []),
    ...(triagem ? [{ id: "todas", rotulo: "Todas em aberto", ...conta(() => true) }] : []),
    ...(adiadas.length ? [{ id: "adiadas", rotulo: "Adiadas", total: adiadas.length }] : []),
    { id: "resolvidas", rotulo: "Resolvidas" },
  ];
  const padrao = triagem && conta((c) => !c.setor && !naAutomatica(c)).total ? "central"
    : conta((c) => c.responsavel === a.userId).total ? "minhas"
    : meusSetores[0] ? "setor:" + meusSetores[0] : "minhas";
  return { caixas, padrao, erro: error?.message ?? null };
}
