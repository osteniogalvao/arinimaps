import Link from "next/link";
import {exigirSetor} from "@/lib/setores-servidor";
import {supabaseAdmin} from "@/lib/supabase/admin";
import {CabecalhoPagina} from "@/components/ui/Pagina";
import {CadastroIntegracao} from "./CadastroIntegracao";

export default async function IntegracoesDaCaixa(){
  await exigirSetor("diretoria");const db=supabaseAdmin();
  const [d,c,e]=await Promise.all([
    db.from("atendimento_integracoes_externas").select("id,tipo,nome,url,ativa,caixa_id,eventos").order("nome"),
    db.from("atendimento_filas").select("id,nome").eq("tipo","caixa").eq("ativo",true).order("nome"),
    db.from("atendimento_entregas_externas").select("id,evento,estado,retorno,criado_em").order("criado_em",{ascending:false}).limit(50),
  ]);
  if(d.error||c.error||e.error)throw new Error("Falha ao consultar integrações.");
  return <div className="max-w-4xl space-y-4"><CabecalhoPagina eyebrow="Atendimento" titulo="Bots e webhooks"/>
    <Link href="/admin/atendimento/configurar" className="text-verde underline">Configuração da Caixa</Link>
    <Link href="/admin/atendimento/configurar/tokens" className="text-verde underline">Tokens da API de conversas</Link>
    {d.data.map(v=><CadastroIntegracao key={v.id} dados={v} caixas={c.data}/>)}
    <CadastroIntegracao caixas={c.data}/>
    <section className="cartao p-5"><h2 className="font-semibold">Entregas recentes</h2>
      {!e.data.length&&<p>Nenhuma entrega nesta instalação.</p>}
      {e.data.map(r=><p key={r.id}>{new Date(r.criado_em).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})} · {r.evento} · {r.estado} {r.retorno||""}</p>)}
    </section></div>;
}
