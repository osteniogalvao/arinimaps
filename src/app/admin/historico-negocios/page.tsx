import Link from "next/link";
import { exigirEquipe } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { aba } from "@/components/admin/estilos";

const ABAS = { agenda_events:"Agenda",sector_observations:"Observações",approvals:"Aprovações" } as const;
const rotular=(v:unknown)=>typeof v==="string"?v.replaceAll("_"," "):"";
const texto=(v:unknown)=>typeof v==="string"?v:"";
const dia=(v:string)=>new Date(v).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"});
const PAGINA=40;

export default async function HistoricoNegocios({ searchParams }: PageProps<"/admin/historico-negocios">) {
  const user=await exigirEquipe(), params=await searchParams;
  const diretoria=user.setores.includes("diretoria"), aprovacoes=diretoria||user.setores.includes("administrativo");
  const tabs=Object.keys(ABAS).filter(t=>t!=="approvals"||aprovacoes) as (keyof typeof ABAS)[];
  const tab=tabs.find(t=>t===params.tipo)??"agenda_events";
  const bruto=typeof params.pagina==="string"?Number(params.pagina):1;
  const pagina=Number.isSafeInteger(bruto)&&bruto>0&&bruto<=10000?bruto:1;
  let q=supabaseAdmin().from("crm_historico_negocios").select("origem_id,dados,ocorrido_em",{count:"exact"}).eq("tabela",tab);
  if(!diretoria)q=q.overlaps("setores",user.setores);
  const { data,error,count }=await q.order("ocorrido_em",{ascending:false}).order("origem_id").range((pagina-1)*PAGINA,pagina*PAGINA-1);
  return <div className="max-w-5xl space-y-5">
    <CabecalhoPagina eyebrow="Central" titulo="Histórico da imobiliária" subtitulo="Registros do CRM Arini Negócios disponíveis para os seus setores." />
    <nav className="flex flex-wrap gap-2">{tabs.map(t=><Link key={t} className={aba(t===tab)} href={`?tipo=${t}`}>{ABAS[t]}</Link>)}</nav>
    {error ? <p role="alert">Não foi possível consultar o histórico.</p> : <>
    <p className="text-sm text-texto-2">{count??0} registros · Página {pagina}</p>
    <ul className="space-y-3">{data?.map(r=>{
      const d=r.dados??{};
      const titulo=texto(d.titulo)||(tab==="approvals"?"Aprovação de "+rotular(d.stage):"Observação de "+rotular(d.autor_sector));
      const setor=rotular(d.setor_destino??d.target_sector),status=rotular(d.status)||(tab==="sector_observations"?(d.resolvido?"resolvida":"aberta"):"");
      return <li key={r.origem_id} className="cartao space-y-1 p-4 text-sm"><div className="font-semibold">{titulo}</div>
        <p>{dia(r.ocorrido_em)}{status&&" · "+status}{setor&&" · Destino: "+setor}</p>
        {d.tipo&&<p>Tipo: {rotular(d.tipo)}</p>}{d.local&&<p>Local: {texto(d.local)}</p>}
        {d.decidido_em&&<p>Decisão registrada em {dia(d.decidido_em)}</p>}
        {texto(d.texto??d.observacoes??d.comentario)&&<p className="whitespace-pre-wrap">{texto(d.texto??d.observacoes??d.comentario)}</p>}
      </li>;
    })}</ul>
    {!data?.length&&<p>Nenhum registro nesta página.</p>}
    <div className="flex gap-5 text-sm text-verde underline">{pagina>1&&<Link href={`?tipo=${tab}&pagina=${pagina-1}`}>Página anterior</Link>}
      {pagina*PAGINA<(count??0)&&<Link href={`?tipo=${tab}&pagina=${pagina+1}`}>Próxima página</Link>}</div></>}
  </div>;
}
