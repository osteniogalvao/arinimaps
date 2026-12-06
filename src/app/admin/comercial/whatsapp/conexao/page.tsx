import { redirect } from "next/navigation";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import ConexaoWhatsapp from "@/components/crm/ConexaoWhatsapp";
import CascaAtendimento from "@/components/atendimento/CascaAtendimento";

/** "Canais" do menu do Atendimento: conexão do número de WhatsApp (QR Code). */
export default async function ConexaoWhatsappPagina() {
  if ((await acessoAtendimento()).papel !== "administrador") redirect("/admin/atendimento");
  return (
    <CascaAtendimento>
      <div className="space-y-5">
        <CabecalhoPagina titulo="Canais" eyebrow="Atendimento" subtitulo="Conexão do número de WhatsApp da empresa. Os outros canais (Instagram, Messenger, Telegram e chat do site) ligam pelas variáveis do servidor." />
        <ConexaoWhatsapp />
      </div>
    </CascaAtendimento>
  );
}
