"use client";
import { useState } from "react";
export default function AppsDaConversa({conversa,apps}:{conversa:string;apps:{id:string;nome:string}[]}) {
  const [ativo,definir]=useState("");
  if(!apps.length)return null;
  return <section className="space-y-2"><h3 className="text-[11px] font-bold uppercase tracking-wide text-texto-2">Apps da conversa</h3>
    <label className="block text-xs">Abrir app<select className="campo" value={ativo} onChange={e=>definir(e.target.value)}><option value="">Escolher app</option>{apps.map(a=><option key={a.id} value={a.id}>{a.nome}</option>)}</select></label>
    {apps.some(a=>a.id===ativo)&&<iframe className="h-80 w-full rounded border border-linha" sandbox="allow-scripts" referrerPolicy="no-referrer" title={apps.find(a=>a.id===ativo)!.nome} src={`/api/admin/atendimento/${conversa}/apps/${ativo}`}/>}</section>;
}
