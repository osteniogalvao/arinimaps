"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { preencherModelo, type ModeloAtendimento } from "@/lib/atendimento-modelos-meta";

export function CatalogoModelos({configurado,dados,editar}:{configurado:boolean;dados:{modelos:ModeloAtendimento[];sincronizado_em:string}|null;editar:boolean}){
  const router=useRouter();
  const [ocupado,setOcupado]=useState(false),[msg,setMsg]=useState("");
  return <section className="cartao space-y-3 p-5"><h2 className="text-xl font-semibold">Modelos do WhatsApp</h2>
    {!configurado?<p className="text-sm">Configure o número, token e conta comercial da Cloud API da Meta para sincronizar os modelos.</p>:<>
    <p className="text-sm">{dados?`Última sincronização em ${new Date(dados.sincronizado_em).toLocaleString("pt-BR")}. ${dados.modelos.length} modelos.`:"Catálogo ainda não sincronizado."}</p>
    {editar&&<button disabled={ocupado} className="btn-contorno px-3 py-2 text-sm" onClick={async()=>{
      setOcupado(true);try{const r=await fetch("/api/admin/atendimento/modelos-meta",{method:"POST"}),j=await r.json();
        setMsg(r.ok?"Catálogo sincronizado.":j.error??"Falha ao sincronizar.");if(r.ok)router.refresh();}catch{setMsg("Falha de conexão.");}finally{setOcupado(false);}
    }}>Sincronizar com a Meta</button>}
    {!!dados?.modelos.length&&<details><summary>Ver modelos e situações</summary><ul className="mt-2 space-y-1 text-sm">{dados.modelos.map(m=><li key={m.id}>{m.nome} · {m.idioma} · {m.status}{m.limite?" · "+m.limite:""}</li>)}</ul></details>}
    <p role="status">{msg}</p></>}
  </section>;
}
export function EnviarModeloAtendimento({conversa,enviado}:{conversa:string;enviado:()=>Promise<void>}){
  const [opcoes,setOpcoes]=useState<ModeloAtendimento[]|null>(null),[escolha,setEscolha]=useState(""),[valores,setValores]=useState<string[]>([]);
  const [ocupado,setOcupado]=useState(false),[aviso,setAviso]=useState(""),[pedido,setPedido]=useState("");
  const m=opcoes?.find(o=>o.id===escolha), preview=m?preencherModelo(m,valores):null;
  async function abrir(){
    setOcupado(true);setAviso("");
    try {const r=await fetch(`/api/admin/atendimento/${conversa}/modelos-meta`,{cache:"no-store"}),j=await r.json();
      if(!r.ok){setAviso(j.error??"Falha ao carregar os modelos.");return;}
      setOpcoes(j.modelos);if(!j.modelos.length)setAviso("Nenhum modelo aprovado no catálogo. A administração do Atendimento pode sincronizá-lo.");
    }catch{setAviso("Falha de conexão.");}finally{setOcupado(false);}
  }
  return <div className="space-y-2 text-sm">
    {opcoes===null?<button type="button" className="text-verde underline" disabled={ocupado} onClick={()=>void abrir()}>Usar modelo aprovado</button>:<>
    <label>Modelo do WhatsApp <select value={escolha} onChange={e=>{const id=e.target.value;setEscolha(id);setValores(Array(opcoes.find(o=>o.id===id)?.campos.length??0).fill(""));setPedido(crypto.randomUUID());setAviso("");}}>
      <option value="">Escolher…</option>{opcoes.map(o=><option key={o.id} value={o.id} disabled={!!o.limite}>{o.nome} · {o.idioma}{o.limite?" (formato especial)":""}</option>)}</select></label>
    {m&&<><p className="whitespace-pre-wrap rounded bg-superficie-2 p-2">{preview?.texto??[m.cabecalho,m.corpo,m.rodape].filter(Boolean).join("\n")}</p>
      {m.campos.map((c,i)=><label key={i} className="block">{c.formato?`ID da mídia ${c.formato} na conta Meta`:`${c.componente==="header"?"Cabeçalho":c.componente==="button"?"Botão":"Corpo"} · ${c.chave}`}
        <input value={valores[i]??""} onChange={e=>{setValores(v=>v.map((s,j)=>j===i?e.target.value:s));setPedido(crypto.randomUUID());}} maxLength={500} className="ml-2 rounded border p-1"/></label>)}
      <button type="button" className="btn-verde px-3 py-1.5" disabled={ocupado||!preview} onClick={async()=>{
        setOcupado(true);setAviso("");
        try{const r=await fetch(`/api/admin/atendimento/${conversa}/modelos-meta`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pedido,modelo:m.id,valores})});const j=await r.json();
          if(!r.ok){setAviso(j.error??"Falha ao enviar.");return;}
          setAviso("A Meta confirmou o envio.");setEscolha("");setOpcoes(null);await enviado();
        }catch{setAviso("Sem confirmação. Consulte a conversa antes de repetir.");}finally{setOcupado(false);}
      }}>Enviar modelo para esta conversa</button></>}
      <button type="button" className="ml-2 underline" disabled={ocupado} onClick={()=>{setEscolha("");setOpcoes(null);setAviso("");}}>Fechar modelos</button></>}
    {aviso&&<p role="status">{aviso}</p>}
  </div>;
}
