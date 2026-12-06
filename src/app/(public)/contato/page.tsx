import type { Metadata } from "next";
import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import { CabecalhoPagina, Conteudo } from "@/components/ui/Pagina";
import FormularioComercial from "./FormularioComercial";

export const metadata: Metadata = { title: "Contato com a imobiliária" };

export default function ContatoImobiliario() {
  return <>
    <SiteHeader />
    <Conteudo className="max-w-3xl py-10">
      <CabecalhoPagina eyebrow="Arini Negócios Imobiliários" titulo="Fale com a equipe comercial" subtitulo="Conte o que procura. A equipe da imobiliária entrará em contato." />
      <FormularioComercial />
      <Link className="text-verde underline" href="/suporte">Preciso de suporte com a plataforma</Link>
    </Conteudo>
  </>;
}
