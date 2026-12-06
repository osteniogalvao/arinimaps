"use client";
import { useEffect,useState } from "react";
import Link from "next/link";
type Agente={id:string;nome:string;presenca:string;abertas:number;pendentes:number;primeira_vencida:number;proxima_vencida:number;resolucao_vencida:number};
type Dados={agentes:Agente[];abertas:number;pendentes:number;semResponsavel:number;naoLidas:number;maisAntiga:{id:string;codigo:string;ultima_entrada_em:string}|null;atualizado:string};
export default function AtendimentoAoVivo(){
  const [d,setD]=useState<Dados|null>(null),[erro,setErro]=useState(false);
  useEffect(()=>{
    let vivo=true,carregando=false;
    const buscar=async()=>{
      if(document.hidden||carregando)return;carregando=true;
      try{const r=await fetch("/api/admin/atendimento/relacionamento",{cache:"no-store"});if(!r.ok)throw Error();const j=await r.json();if(vivo){setD(j);setErro(false);}}
      catch{if(vivo)setErro(true);}finally{carregando=false;}
    };
    void buscar();const timer=setInterval(buscar,30_000);document.addEventListener("visibilitychange",buscar);
    return ()=>{vivo=false;clearInterval(timer);document.removeEventListener("visibilitychange",buscar);};
  },[]);
  return <section className="cartao space-y-3 p-5"><h2 className="font-semibold">Fila ao vivo</h2>{erro&&<p role="status">Falha na atualização dos indicadores.</p>}
    {d?<><dl className="grid grid-cols-2 gap-3 md:grid-cols-4">{[["Abertas",d.abertas],["Aguardando cliente",d.pendentes],["Abertas sem responsável",d.semResponsavel],["Com mensagens não lidas",d.naoLidas]].map(([label,n])=><div key={label}><dt className="text-sm text-texto-2">{label}</dt><dd className="text-xl font-semibold">{n}</dd></div>)}</dl>
      {d.maisAntiga&&<Link href={"/admin/atendimento?conversa="+d.maisAntiga.id} className="block text-verde underline">Não lida há mais tempo · {d.maisAntiga.codigo} · {new Date(d.maisAntiga.ultima_entrada_em).toLocaleString("pt-BR")}</Link>}
      {d.agentes.length>0&&<div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="py-2 text-left font-semibold">Atendimentos e prazos por agente</caption><thead><tr>{["Agente","Presença","Abertas","Aguardando","Primeira resposta vencida","Próxima resposta vencida","Resolução vencida"].map(t=><th className="p-2" key={t}>{t}</th>)}</tr></thead><tbody>{d.agentes.map(a=><tr key={a.id}>{[a.nome||"Sem nome",({disponivel:"Disponível",ocupado:"Ocupado",ausente:"Ausente",offline:"Offline"} as Record<string,string>)[a.presenca],a.abertas,a.pendentes,a.primeira_vencida,a.proxima_vencida,a.resolucao_vencida].map((v,i)=><td className="p-2" key={i}>{v}</td>)}</tr>)}</tbody></table></div>}
      <p className="text-xs text-texto-2">Atualizado às {new Date(d.atualizado).toLocaleTimeString("pt-BR")}</p></>:!erro&&<p>Carregando indicadores…</p>}</section>;
}
