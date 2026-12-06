import "server-only";
import { atorAtendimento, filtroVisivel, papelAtendimento, podeVer } from "@/lib/atendimento";
import { textoSemEnderecoDoAnexo } from "@/lib/atendimento-anexos-legado";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { SetorId } from "@/lib/setores";

/** As prévias da mesa obedecem ao mesmo acesso e à mesma fila da Caixa. */
export async function conversasNaMesa(setor: SetorId) {
  const ator = await atorAtendimento();
  if (!ator) return null;
  const papel = await papelAtendimento(ator);
  const db = supabaseAdmin();
  const visivel = filtroVisivel(ator, papel);
  function fila(contagem = false) {
    let consulta = db.from("atendimento_fila_operacional")
      .select("id,codigo,nome,telefone,setor,responsavel,fila_equipe_id,fila_caixa_id,nao_lidas,ultimo_texto,ultima_mensagem_em", { count: "exact", head: contagem })
      .neq("status", "resolvida").eq("adiada", false);
    if (visivel) consulta = consulta.or(visivel);
    return setor === "diretoria"
      ? consulta.is("fila_equipe_id", null).is("setor", null).is("responsavel", null).eq("automatica", false)
      : consulta.eq("setor", setor);
  }
  const [previas, semResponsavel, naoLidas] = await Promise.all([
    fila().order("ultima_mensagem_em", { ascending: false }).order("id").limit(5),
    fila(true).is("responsavel", null),
    fila(true).gt("nao_lidas", 0),
  ]);
  return {
    data: (previas.data ?? []).filter((c) => podeVer(ator, papel, c)).map((c) => ({
      id: c.id, codigo: c.codigo, nome: c.nome, telefone: c.telefone, responsavel: c.responsavel,
      nao_lidas: c.nao_lidas, ultima_mensagem_em: c.ultima_mensagem_em, ultimo_texto: textoSemEnderecoDoAnexo(c.ultimo_texto),
    })),
    total: previas.count ?? 0, semResponsavel: semResponsavel.count ?? 0, naoLidas: naoLidas.count ?? 0,
    error: !!(previas.error || semResponsavel.error || naoLidas.error),
  };
}
