import Link from "next/link";
import { exigirSetor } from "@/lib/setores-servidor";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import ConexaoWhatsapp from "@/components/crm/ConexaoWhatsapp";
import NavAtendimento from "@/components/atendimento/NavAtendimento";
import { acessoAtendimento } from "@/lib/atendimento-acesso";

export default async function ConexaoWhatsappPagina() {
  await exigirSetor("diretoria");
  const { triagem } = await acessoAtendimento();
  return (
    <div className="space-y-5">
      <CabecalhoPagina titulo="Conexão do WhatsApp" eyebrow="Central" />
      <NavAtendimento atual="conexao" triagem={triagem} diretoria />
      <ConexaoWhatsapp />
      <Link href="/admin/atendimento" className="underline">Voltar ao atendimento</Link>
    </div>
  );
}
