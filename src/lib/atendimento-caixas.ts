import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { estaAdiada, filtroVisivel, naAutomatica, nomeSetor, podeVer, SETORES_ATENDIMENTO, type AtorDaCaixa, type PapelAtendimento } from "@/lib/atendimento";

export type Caixa = { id: string; rotulo: string; total?: number; naoLidas?: number };

/**
 * Caixas do atendimento com a contagem das conversas em aberto que a pessoa
 * enxerga. Usada na lista de conversas e no menu lateral do Atendimento.
 */
export async function caixasDoAtendimento(a: AtorDaCaixa, papel: PapelAtendimento) {
  const triagem = papel !== "atendente";
  const meusSetores = SETORES_ATENDIMENTO.filter((s) => triagem || a.setores.includes(s));
  const admin = supabaseAdmin();
  const carregarAbertas = (depois?: string) => {
    let q = admin.from("atendimento_conversas")
      .select("id, setor, responsavel, fila_equipe_id, fila_caixa_id, nao_lidas, status, menu_enviado_em, menu_respondido_em, ari_ativa_em, adiada_ate, adiada_em, ultima_entrada_em")
      .neq("status", "resolvida").order("id").limit(500);
    const escopo=filtroVisivel(a,papel);
    if (escopo) q=q.or(escopo);
    return depois ? q.gt("id", depois) : q;
  };
  const [abertas, organizacao] = await Promise.all([
    carregarAbertas(), admin.from("atendimento_filas").select("id,tipo,nome").eq("ativo",true).order("nome"),
  ]);
  let pagina = abertas;
  const filas = (organizacao.data ?? []).filter(f => triagem || a.filasAtendimento?.includes(f.id));
  const todasVisiveis = [];
  while (pagina.data) {
    todasVisiveis.push(...pagina.data.filter((c) => podeVer(a, papel, c)));
    if (pagina.data.length < 500) break;
    pagina = await carregarAbertas(pagina.data[pagina.data.length - 1].id);
  }
  const error = pagina.error;
  const visiveis = todasVisiveis.filter((c) => !estaAdiada(c));
  const adiadas = todasVisiveis.filter((c) => estaAdiada(c));
  const conta = (f: (c: (typeof visiveis)[number]) => boolean) => {
    const l = visiveis.filter(f);
    return { total: l.length, naoLidas: l.reduce((s, c) => s + (c.nao_lidas ? 1 : 0), 0) };
  };
  const caixas: Caixa[] = [
    { id: "minhas", rotulo: "Minhas conversas", ...conta((c) => c.responsavel === a.userId || (!c.responsavel && !!c.fila_equipe_id && !!a.filasAtendimento?.includes(c.fila_equipe_id))) },
    // só o que precisa de uma pessoa decidir; quem está no menu ou com a Ari fica em "Automático"
    ...(triagem ? [{ id: "central", rotulo: "Caixa central", ...conta((c) => !c.fila_equipe_id && !c.setor && !c.responsavel && !naAutomatica(c)) }] : []),
    ...meusSetores.map((s) => ({ id: "setor:" + s, rotulo: nomeSetor(s), ...conta((c) => c.setor === s) })),
    ...filas.map(f => ({ id: f.tipo + ":" + f.id, rotulo: (f.tipo === "caixa" ? "Caixa · " : "Equipe · ") + f.nome,
      ...conta(c => (f.tipo === "caixa" ? c.fila_caixa_id : c.fila_equipe_id) === f.id) })),
    ...(triagem ? [{ id: "automatico", rotulo: "Automático (menu e Ari)", ...conta((c) => naAutomatica(c)) }] : []),
    ...(triagem ? [{ id: "todas", rotulo: "Todas em aberto", ...conta(() => true) }] : []),
    ...(adiadas.length ? [{ id: "adiadas", rotulo: "Adiadas", total: adiadas.length }] : []),
    { id: "nao_atendidas", rotulo: "Não atendidas" },
    { id: "mencoes", rotulo: "Menções" },
    { id: "resolvidas", rotulo: "Resolvidas" },
  ];
  const padrao = triagem && conta((c) => !c.fila_equipe_id && !c.setor && !c.responsavel && !naAutomatica(c)).total ? "central"
    : conta((c) => c.responsavel === a.userId).total ? "minhas"
    : meusSetores[0] ? "setor:" + meusSetores[0] : "minhas";
  return { caixas, padrao, erro: error?.message ?? null };
}
