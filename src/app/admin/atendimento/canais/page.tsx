import Link from "next/link";
import { redirect } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { temSetor } from "@/lib/authz";
import { provedorWhatsapp } from "@/lib/meta";
import { telegramConfigurado, mensagensSociaisConfiguradas } from "@/lib/meta-mensagens";
import { supabaseAdmin } from "@/lib/supabase/admin";

export default async function Canais({searchParams}:{searchParams:Promise<{tipo?:string}>}){
  const {a,diretoria}=await acessoAtendimento();
  if(!diretoria)redirect("/admin/atendimento");
  const canal=(await searchParams).tipo,publico=temSetor(a,"diretoria");
  const site=await supabaseAdmin().from("settings").select("valor").eq("chave","atendimento_chat_site").maybeSingle();
  const opcoes=[
    {id:"whatsapp",nome:"WhatsApp",estado:provedorWhatsapp()?"Provedor configurado":"Aguardando configuração",explica:"Confira o provedor da empresa, abra a conexão e leia o QR quando usar a Evolution.",href:"/admin/comercial/whatsapp/conexao",acao:"Abrir conexão e pareamento"},
    ...(publico?[{id:"linhas",nome:"Outras linhas do WhatsApp",estado:"Cadastro por linha",explica:"Confira as instâncias e os provedores associados a cada linha.",href:"/admin/atendimento/configurar/linhas-whatsapp",acao:"Gerenciar linhas"}]:[]),
    {id:"chat",nome:"Chat do site",estado:site.error?"Estado indisponível":site.data?.valor===true?"Ativo":"Desativado",explica:"Ative o atendimento no site da empresa.",href:"/admin/atendimento/configurar#canais",acao:"Configurar chat do site"},
    {id:"widget",nome:"Chat em outro site",estado:"Instalação por domínio",explica:"Cadastre a origem HTTPS autorizada e copie o código da instalação.",href:"/admin/atendimento/configurar#widgets",acao:"Gerenciar instalações"},
    {id:"redes",nome:"Instagram e Messenger",estado:mensagensSociaisConfiguradas()?"Credenciais presentes":"Aguardando credenciais",explica:"O administrador da Página vincula os ativos na Meta e habilita o webhook. A chave é provisionada no servidor.",href:"/admin/atendimento/configurar#canais",acao:"Conferir canais sociais"},
    {id:"telegram",nome:"Telegram",estado:telegramConfigurado()?"Credencial presente":"Aguardando credencial",explica:"Cadastre o token do bot no cofre do servidor e então registre o webhook pelo Atendimento.",href:"/admin/atendimento/configurar#canais",acao:"Abrir configuração do bot"},
    ...(publico?[{id:"externos",nome:"E-mail, SMS e API",estado:"Cadastro por caixa",explica:"Crie uma caixa, informe o remetente e o setor e vincule a credencial do servidor antes de ativar.",href:"/admin/atendimento/configurar/canais-externos",acao:"Cadastrar ou editar caixa"}]:[])
  ];
  const atual=opcoes.find(o=>o.id===canal);
  return <div className="space-y-4"><CabecalhoPagina titulo="Canais" eyebrow="Atendimento"/>
    <nav aria-label="Escolher canal" className="flex flex-wrap gap-2">{opcoes.map(o=><Link className="btn-contorno px-3 py-2" aria-current={o===atual?"page":undefined} key={o.id} href={"?tipo="+o.id}>{o.nome}</Link>)}</nav>
    {atual?<section className="cartao space-y-3 p-5"><h2 className="font-semibold">{atual.nome}</h2><p>{atual.estado}</p><p>{atual.explica}</p><Link href={atual.href} className="text-verde underline">{atual.acao}</Link></section>:<p>Escolha o canal que quer conectar ou conferir.</p>}</div>;
}
