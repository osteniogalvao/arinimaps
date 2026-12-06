import Link from "next/link";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { exigirSetor } from "@/lib/setores-servidor";
import { facebookConfigurado, instagramConfigurado, provedorWhatsapp } from "@/lib/meta";
import { mensagensSociaisConfiguradas, telegramConfigurado } from "@/lib/meta-mensagens";

export const metadata = { title: "Integrações do Marketing" };

export default async function IntegracoesMarketing() {
  const user = await exigirSetor("marketing");
  const provedor = provedorWhatsapp();
  const social = mensagensSociaisConfiguradas() && !!(process.env.META_VERIFY_TOKEN || process.env.WHATSAPP_VERIFY_TOKEN);
  const whatsapp = provedor === "evolution" ? (process.env.EVOLUTION_WEBHOOK_TOKEN?.length ?? 0) >= 16 :
    provedor === "meta" && !!process.env.WHATSAPP_APP_SECRET && !!process.env.WHATSAPP_VERIFY_TOKEN;
  const integracoes = [
    { nome: "Instagram Direct e Messenger", descricao: "Recepção e resposta na caixa de Atendimento.", webhook: "/api/webhooks/meta-mensagens", configurada: social },
    { nome: "Instagram", descricao: "Publicação de imóveis pelo perfil comercial.", configurada: instagramConfigurado() },
    { nome: "Facebook", descricao: "Publicação de imóveis na página.", configurada: facebookConfigurado() },
    { nome: "WhatsApp", descricao: provedor === "evolution" ? "Atendimento pela Evolution API." : "Atendimento pela API do WhatsApp.", webhook: provedor === "evolution" ? "/api/webhooks/whatsapp/evolution" : "/api/webhooks/whatsapp", configurada: whatsapp },
    { nome: "Telegram", descricao: "Recepção e resposta pelo bot de Atendimento.", webhook: "/api/webhooks/telegram", configurada: telegramConfigurado() && !!process.env.TELEGRAM_WEBHOOK_SECRET },
  ];
  return <div className="max-w-4xl space-y-6">
    <CabecalhoPagina eyebrow="Marketing" titulo="Integrações" subtitulo="O estado indica se as credenciais necessárias estão presentes no servidor. A assinatura do webhook e a autorização da conta são confirmadas no painel do provedor."/>
    <ul className="divide-y divide-linha rounded-xl border border-linha">{integracoes.map((item) =>
      <li key={item.nome} className="space-y-1 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{item.nome}</strong>
        <Etiqueta tom={item.configurada ? "verde" : "neutro"}>{item.configurada ? "Credenciais configuradas" : "Configuração pendente"}</Etiqueta>
      </div><p className="text-sm">{item.descricao}</p>{item.webhook && <code className="break-all text-xs">{item.webhook}</code>}</li>)}
      <li className="space-y-1 p-4"><strong>TikTok</strong><p className="text-sm">O pixel de campanhas é configurado em Tags e pixels. A captação automática de leads do TikTok está indisponível.</p></li>
    </ul>
    <nav className="flex flex-wrap gap-3">
      <Link className="btn-contorno px-4 py-2" href="/admin/marketing/tags">Tags e pixels</Link>
      <Link className="btn-contorno px-4 py-2" href="/admin/registros/publicacoes">Central de publicação</Link>
      {user.setores.includes("diretoria") && <Link className="btn-contorno px-4 py-2" href="/admin/comercial/whatsapp/conexao">Conexão do WhatsApp</Link>}
    </nav>
  </div>;
}
