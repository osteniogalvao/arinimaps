import Link from "next/link";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { CAMPO_COMPACTO, TABELA, TABELA_CAIXA, TD, TH, THEAD, TR } from "@/components/admin/estilos";
import { formatBRLFinanceiro as brl } from "@/lib/format";
import { exigirSetor } from "@/lib/setores-servidor";
import { lerEmLotes } from "@/lib/supabase/lotes";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { diaSP } from "@/lib/ponto";

type Movimento = { data:string; natureza:string; valor:number };
export default async function FinanceiroEmpresarial({ searchParams }: PageProps<"/admin/financeiro/empresarial">) {
  const user = await exigirSetor("financeiro","administrativo");
  const sp=await searchParams;
  const hoje=diaSP(new Date());
  const vencidas = sp.despesas === "vencidas";
  const mes=typeof sp.mes==="string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes) ? sp.mes : hoje.slice(0,7);
  const inicio=mes+"-01";
  const fim=new Date(inicio+"T12:00:00Z");fim.setUTCMonth(fim.getUTCMonth()+1);
  const proximo=fim.toISOString().slice(0,10);
  const db=supabaseAdmin();
  const [mov,desp]=await Promise.all([
    lerEmLotes<Movimento>((i,f)=>db.from("lancamentos_contabeis").select("data,natureza,valor").eq("estornado",false)
      .neq("origem","transferencia").gte("data",inicio).lt("data",proximo).order("id").range(i,f),{maximo:Infinity}),
    lerEmLotes((i,f)=>{
      const abertas = db.from("despesas").select("codigo,descricao,vencimento,status,valor").in("status",["pendente","aprovada"]);
      const periodo = vencidas ? abertas.lt("vencimento",hoje) : abertas.gte("vencimento",inicio).lt("vencimento",proximo);
      return periodo.order("vencimento").order("id").range(i,f);
    },{maximo:Infinity}),
  ]);
  const entradas=mov.data.filter(m=>m.natureza==="entrada").reduce((n,m)=>n+Number(m.valor),0);
  const saidas=mov.data.filter(m=>m.natureza==="saida").reduce((n,m)=>n+Number(m.valor),0);
  return <div className="space-y-6"><CabecalhoPagina eyebrow="Financeiro" titulo="Financeiro empresarial" subtitulo="Entradas e saídas do período e despesas em aberto por vencimento."/>
    <nav className="flex flex-wrap gap-4 text-verde"><Link href="/admin/registros/despesas">Despesas</Link><Link href="/admin/financeiro/despesas-importadas">Despesas importadas</Link>
      <Link href="/admin/financeiro/comissoes">Comissões</Link><Link href="/admin/financeiro/imovel">Financeiro do imóvel</Link>
      {user.setores.includes("financeiro") && <Link href="/admin/financeiro">Faturas e recebimentos</Link>}</nav>
    <form className="flex flex-wrap items-end gap-2"><label>Mês dos movimentos<input type="month" name="mes" required defaultValue={mes} className={CAMPO_COMPACTO+" block"}/></label>
      <label>Despesas<select name="despesas" defaultValue={vencidas?"vencidas":"mes"} className={CAMPO_COMPACTO+" block"}><option value="mes">Em aberto no mês</option><option value="vencidas">Todas as vencidas</option></select></label>
      <button className="btn-contorno px-4 py-2">Consultar</button></form>
    {mov.error||desp.error ? <p role="alert">Não foi possível carregar todos os movimentos do período.</p> : <>
      <dl className="grid gap-4 sm:grid-cols-3">{[["Entradas",entradas],["Saídas",saidas],[vencidas?"Despesas vencidas":"Despesas a pagar",desp.data.reduce((n,d)=>n+Number(d.valor),0)]].map(([r,v])=><div className="cartao p-4" key={r}><dt>{r}</dt><dd className="text-xl font-semibold">{brl(Number(v))}</dd></div>)}</dl>
      <div className={TABELA_CAIXA}><table className={TABELA}><caption className="p-3 text-left font-semibold">{vencidas?"Despesas vencidas em aberto":"Despesas em aberto do mês"}</caption><thead className={THEAD}><tr>{["Código","Descrição","Vencimento","Valor","Situação"].map(h=><th key={h} className={TH}>{h}</th>)}</tr></thead>
        <tbody>{desp.data.map(d=><tr key={d.codigo} className={TR}><td className={TD}>{d.codigo}</td><td className={TD}>{d.descricao}</td><td className={TD}>{d.vencimento.split("-").reverse().join("/")}</td><td className={TD}>{brl(Number(d.valor))}</td><td className={TD}>{d.status==="aprovada"?"Aprovada":"Aguardando aprovação"}</td></tr>)}
          {!desp.data.length&&<tr><td className={TD} colSpan={5}>{vencidas?"Nenhuma despesa vencida em aberto.":"Nenhuma despesa em aberto com vencimento neste mês."}</td></tr>}</tbody></table></div>
    </>}
  </div>;
}
