import Link from "next/link";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { TABELA, TABELA_CAIXA, TD, TH, THEAD, TR } from "@/components/admin/estilos";
import { formatBRLFinanceiro as brl } from "@/lib/format";
import { exigirSetor } from "@/lib/setores-servidor";
import { lerEmLotes, paginaDe } from "@/lib/supabase/lotes";
import { supabaseAdmin } from "@/lib/supabase/admin";

const STATUS: Record<string,string>={registrada:"Registrada",cobrada:"Cobrada",paga:"Paga",conciliada:"Conciliada"};
export default async function ConsultaComissoes({searchParams}:PageProps<"/admin/financeiro/comissoes">) {
  const usuario=await exigirSetor("financeiro","administrativo");
  const {pagina,de,ate}=paginaDe((await searchParams).pagina,50);
  const db=supabaseAdmin();
  const [totais,lista,avulsas]=await Promise.all([
    lerEmLotes((i,f)=>db.from("comissoes_oficiais").select("valor,recebido,status").order("id").range(i,f),{maximo:Infinity}),
    db.from("comissoes_oficiais").select("id,base_calculo,percentual,valor,status,pago_em,sale:sales(data_venda,property:properties(codigo))",{count:"exact"})
      .order("created_at",{ascending:false}).order("id").range(de,ate),
    lerEmLotes((i,f)=>db.from("comissoes_avulsas").select("valor,status").order("id").range(i,f),{maximo:Infinity}),
  ]);
  const vendas=totais.data.reduce((s,c)=>s+Number(c.valor),0);
  const recebido=totais.data.reduce((s,c)=>s+Number(c.recebido??(["paga","conciliada"].includes(c.status)?c.valor:0)),0);
  const avulsasAbertas=avulsas.data.filter(c=>c.status==="a_pagar").reduce((s,c)=>s+Number(c.valor),0);
  return <div className="space-y-6"><CabecalhoPagina eyebrow="Financeiro" titulo="Consulta de comissões" subtitulo="Comissões de vendas e compromissos de comissões avulsas."/>
    <nav className="flex flex-wrap gap-4 text-verde"><Link href="/admin/registros/comissoes-avulsas">Comissões avulsas</Link><Link href="/admin/financeiro/empresarial">Financeiro empresarial</Link>
      {usuario.setores.includes("financeiro")&&<Link href="/admin/comissoes">Gestão de recebimentos</Link>}</nav>
    {totais.error||lista.error||avulsas.error?<p role="alert">Não foi possível consultar todas as comissões.</p>:<>
      <dl className="grid gap-4 sm:grid-cols-3">{[["De vendas a receber",vendas-recebido],["De vendas recebidas",recebido],["Avulsas a pagar",avulsasAbertas]].map(([t,v])=><div key={t} className="cartao p-4"><dt>{t}</dt><dd className="text-xl font-semibold">{brl(Number(v))}</dd></div>)}</dl>
      <div className={TABELA_CAIXA}><table className={TABELA}><thead className={THEAD}><tr>{["Imóvel","Venda","Base de cálculo","Percentual","Comissão","Situação"].map(h=><th key={h} className={TH}>{h}</th>)}</tr></thead>
      <tbody>{(lista.data??[]).map(c=>{
        const venda=c.sale as unknown as {data_venda:string;property:{codigo:string}|null}|null;
        return <tr key={c.id} className={TR}><td className={TD}>{venda?.property?.codigo||"—"}</td><td className={TD}>{venda?.data_venda?.split("-").reverse().join("/")||"—"}</td><td className={TD}>{brl(Number(c.base_calculo))}</td>
          <td className={TD}>{Number(c.percentual).toLocaleString("pt-BR")}%</td><td className={TD}>{brl(Number(c.valor))}</td><td className={TD}>{STATUS[c.status]??c.status}</td></tr>;
      })}{!lista.data?.length&&<tr><td colSpan={6} className={TD}>Nenhuma comissão de venda nesta página.</td></tr>}</tbody></table></div>
      <nav className="flex gap-3 text-verde">{pagina>1&&<Link href={"?pagina="+(pagina-1)}>Anterior</Link>}{(lista.count??0)>ate+1&&<Link href={"?pagina="+(pagina+1)}>Próxima</Link>}</nav>
    </>}
  </div>;
}
