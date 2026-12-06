import Link from "next/link";
import { redirect } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { TokensDaCaixa } from "./TokensDaCaixa";

export const metadata = {title:"Tokens da API de conversas"};
export default async function Tokens() {
  const { a } = await acessoAtendimento();
  if (!temSetor(a,"diretoria")) redirect("/admin/atendimento");
  const db = supabaseAdmin();
  const [tokens, caixas] = await Promise.all([
    db.from("atendimento_api_tokens").select("id,destinatario,prefixo,caixa_id,leitura,escrita,expira_em,revogado_em,ultimo_uso_em").order("criado_em",{ascending:false}),
    db.from("atendimento_filas").select("id,nome,ativo").eq("tipo","caixa").order("nome"),
  ]);
  return <div className="max-w-4xl space-y-5">
    <CabecalhoPagina eyebrow="Atendimento" titulo="Tokens da API de conversas" subtitulo="Autorize um sistema identificado a consultar ou atualizar conversas de uma caixa."/>
    <Link className="text-verde underline" href="/admin/atendimento/integracoes">Integrações do Atendimento</Link>
    {tokens.error || caixas.error ? <p role="alert">Não foi possível consultar as credenciais.</p>
      : <TokensDaCaixa tokens={tokens.data} caixas={caixas.data} podeEditar={!a.somenteLeitura}/>}
    <details className="cartao p-5"><summary>Como usar o token no sistema autorizado</summary>
      <p>Envie a chave no cabeçalho Authorization com o prefixo Bearer. GET em <code>/api/atendimento/v1/conversas</code> retorna até 100 conversas com ID, código, canal e situação. O campo proximo fornece o cursor para a consulta seguinte com <code>?apos=</code>. Para consultar uma conversa, use <code>?id=</code>.</p>
      <p>Com a permissão de escrita, envie PATCH ao mesmo endereço com os campos JSON id e status. As situações aceitas são aberta, pendente e resolvida.</p>
    </details>
  </div>;
}
