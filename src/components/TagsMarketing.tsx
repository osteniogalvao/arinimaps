"use client";
import { usePathname } from "next/navigation";
import { paginaPublicaParaTags } from "@/lib/tags-marketing";

/** Uma navegação troca o documento isolado e encerra os scripts da página anterior. */
export default function TagsMarketing() {
  const caminho=usePathname();
  if(!caminho || !paginaPublicaParaTags(caminho))return null;
  return <iframe key={caminho} title="Medição da página pública" aria-hidden="true" tabIndex={-1}
    className="hidden" sandbox="allow-scripts" referrerPolicy="no-referrer"
    src={"/api/marketing/pixels?pagina="+encodeURIComponent(caminho)}/>;
}
