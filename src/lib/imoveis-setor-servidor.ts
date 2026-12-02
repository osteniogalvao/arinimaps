import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { SetorId } from "@/lib/setores";

/**
 * Imóveis que esperam cada setor (áudio e vídeo do Carlos, 02/12/2026):
 * "os documentos não estão caindo no Jurídico, as fotos e vídeos não estão
 * caindo no Marketing; cada um analisa a sua parte e sobe para a Matriz aprovar".
 * Sem tabela nova: a fila sai da situação do próprio imóvel.
 *  - Jurídico: imóvel em análise com a matrícula (ou edital) ainda não conferida.
 *  - Marketing: imóvel em análise ou no ar com fotos/vídeos e divulgação ainda não aprovada.
 *  - Operações e Diretoria (a Matriz): todos os imóveis em análise, com o que cada setor já fez.
 */
export type ImovelEsperando = {
  id: string; codigo: string; titulo: string; status: string; tipo: string;
  docsOk: boolean; temDoc: boolean; fotos: number; videos: number; marketingOk: boolean;
};

const EM_ANALISE = ["pendente", "em_analise"];

export async function imoveisEsperandoSetor(setor: SetorId): Promise<ImovelEsperando[] | null> {
  if (!["juridico", "marketing", "operacoes", "diretoria"].includes(setor)) return null;
  const admin = supabaseAdmin();
  const status = setor === "marketing" ? [...EM_ANALISE, "aprovado", "publicado"] : EM_ANALISE;
  const { data, error } = await admin.from("properties")
    .select("id, codigo, titulo, status, tipo, modalidade, marketing_status")
    .eq("demonstracao", false).in("status", status).order("created_at", { ascending: true }).limit(300);
  if (error) return null;
  const lista = data ?? [];
  if (!lista.length) return [];
  const ids = lista.map((p) => p.id as string);
  const [{ data: docs }, { data: midia }] = await Promise.all([
    admin.from("property_documents").select("property_id, tipo, verificado").in("property_id", ids).is("substituido_por", null),
    admin.from("property_media").select("property_id, tipo").in("property_id", ids),
  ]);
  const itens: ImovelEsperando[] = lista.map((p) => {
    const chave = p.modalidade === "leilao" ? "edital" : "matricula";
    const meus = (docs ?? []).filter((d) => d.property_id === p.id);
    const m = (midia ?? []).filter((x) => x.property_id === p.id);
    return {
      id: p.id as string, codigo: p.codigo as string, titulo: p.titulo as string, status: p.status as string, tipo: p.tipo as string,
      temDoc: meus.length > 0,
      docsOk: meus.some((d) => d.tipo === chave && d.verificado),
      fotos: m.filter((x) => x.tipo === "foto").length,
      videos: m.filter((x) => x.tipo === "video").length,
      marketingOk: p.marketing_status === "aprovado",
    };
  });
  if (setor === "juridico") return itens.filter((i) => !i.docsOk);
  if (setor === "marketing") return itens.filter((i) => !i.marketingOk && (i.fotos + i.videos > 0));
  return itens;
}
