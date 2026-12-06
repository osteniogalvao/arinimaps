import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { ProducaoImovel } from "./ProducaoImovel";

export default async function Pauta({ params }: PageProps<"/admin/marketing/producao/[id]">) {
  const user = await exigirSetor("marketing", "operacoes", "administrativo");
  const { id } = await params;
  const db = supabaseAdmin();
  const [p, pcs, mid] = await Promise.all([
    db
      .from("crm_mkt_pautas")
      .select(
        "id,property_id,codigo_origem,plataformas,formatos,situacao_origem,prevista,realizada,pasta,observacoes,versao,imovel:properties(codigo,titulo)",
      )
      .eq("id", id)
      .maybeSingle(),
    db
      .from("crm_mkt_pecas")
      .select("id,tipo,titulo,dia,publicada,observacoes")
      .eq("pauta_id", id)
      .eq("ocultada", false)
      .order("dia", { nullsFirst: false })
      .order("criada_em"),
    db
      .from("crm_mkt_arquivos")
      .select("id,tipo,fase,nome,tamanho,mime")
      .eq("pauta_id", id)
      .eq("ocultado", false)
      .order("ordem")
      .order("criado_em"),
  ]);
  if (p.error || pcs.error || mid.error) throw new Error("Não foi possível ler o material de produção.");
  if (!p.data) notFound();
  const im = p.data.imovel as unknown as { codigo: string; titulo: string | null } | null;
  const editar =
    user.equipe_acesso !== "leitura" && user.setores.some((s) => s === "marketing" || s === "administrativo");
  return (
    <div className="max-w-5xl space-y-4">
      <Link href="/admin/marketing/producao" className="text-verde underline">
        Calendário e pautas
      </Link>
      <CabecalhoPagina
        eyebrow={im?.codigo ?? p.data.codigo_origem ?? "Marketing"}
        titulo={im?.titulo ?? "Pauta de divulgação"}
      />
      {p.data.situacao_origem && (
        <p>Última situação no CRM imobiliário · {String(p.data.situacao_origem).replaceAll("_", " ")}</p>
      )}
      {p.data.property_id && (
        <Link
          href={`/admin/marketing/imoveis/${p.data.property_id}`}
          className="inline-block text-verde underline"
        >
          Abrir fluxo de aprovação do imóvel
        </Link>
      )}
      <ProducaoImovel pauta={p.data} pecas={pcs.data} arquivos={mid.data} editar={editar} />
    </div>
  );
}
