import { imoveisDaVitrine } from "@/lib/imovel/vitrine";
import { limitarEmMemoria } from "@/lib/geo/limiteMemoria";
import { ipDoPedido, respostaLimite } from "@/lib/seguranca/limite";

/**
 * Lista pública dos imóveis no ar, para a prateleira do site da Arini
 * (arininegociosimobiliarios.com.br; áudio do Carlos de 28/11/2026 11h38):
 * "puxar todos os imóveis que a gente divulgar no Arini Brasil" e, no clique,
 * levar à ficha com o mapa daqui. Só o que a vitrine pública (/imoveis) já mostra.
 */
export const revalidate = 600;

type Bruto = {
  codigo: string; titulo: string; tipo: string; status: string; valor: number | null; published_at: string | null; modalidade: string | null;
  municipality: { nome: string; uf: string } | null; geo: { area_m2: number | null } | null; media: { storage_path: string; capa: boolean }[] | null;
};

export async function GET(request: Request) {
  const limite = limitarEmMemoria(`vitrine-lista:${ipDoPedido(request)}`, 60, 60);
  if (!limite.permitido) return respostaLimite(limite, "leitura dos imóveis");
  const { data, error } = await imoveisDaVitrine().eq("demonstracao", false).order("published_at", { ascending: false }).limit(500);
  if (error) return Response.json({ error: "Lista indisponível." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://arinibrasil.com.br";
  const midia = (p: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/${p}`;
  const imoveis = ((data ?? []) as unknown as Bruto[]).map((p) => {
    const capa = (p.media ?? []).find((m) => m.capa) ?? (p.media ?? [])[0];
    return {
      codigo: p.codigo, titulo: p.titulo, tipo: p.tipo, modalidade: p.modalidade, em_negociacao: p.status === "em_negociacao",
      valor: p.valor == null ? null : Number(p.valor), area_m2: p.geo?.area_m2 == null ? null : Number(p.geo.area_m2),
      municipio: p.municipality?.nome ?? null, uf: p.municipality?.uf ?? null,
      foto: capa ? midia(capa.storage_path) : null, link: `${site}/imovel/${encodeURIComponent(p.codigo)}`, publicado_em: p.published_at,
    };
  });
  return Response.json({ imoveis, atualizado_em: new Date().toISOString() }, {
    headers: { "Cache-Control": "public, max-age=600", "Access-Control-Allow-Origin": "*" },
  });
}
