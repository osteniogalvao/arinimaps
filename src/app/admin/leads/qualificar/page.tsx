import { randomUUID } from "node:crypto";
import Link from "next/link";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { FUNIL_QUALIFICACAO, type CampoCrm } from "@/lib/crmSetores";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import Qualificar from "./Qualificar";

export default async function NovoInteressado() {
  await exigirSetor("comercial", "recepcao", "administrativo");
  const { data, error } = await supabaseAdmin().from("crm_campos").select("*")
    .eq("pipeline_id", FUNIL_QUALIFICACAO).order("ordem");
  if (error || !data?.length) throw new Error("Não foi possível consultar os campos de qualificação.");
  return <div className="max-w-3xl space-y-5">
    <CabecalhoPagina eyebrow="Comercial" titulo="Interessado sem imóvel definido" subtitulo="Registre o nome e os interesses. O imóvel pode ser escolhido durante a qualificação." />
    <Link className="text-verde underline" href={`/admin/crm/${FUNIL_QUALIFICACAO}`}>Abrir quadro de qualificação</Link>
    <Qualificar id={randomUUID()} campos={data as CampoCrm[]} />
  </div>;
}
