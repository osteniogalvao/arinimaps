"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PALETAS_ATENDIMENTO } from "@/lib/atendimento-paleta";

export default function Paleta({pessoal,padrao,leitura}:{pessoal:string;padrao:keyof typeof PALETAS_ATENDIMENTO;leitura:boolean}){
  const [salvando,setSalvando]=useState(false),[aviso,setAviso]=useState(""),router=useRouter();
  return <form className="grid gap-2" onSubmit={async e=>{
    e.preventDefault();const cor=new FormData(e.currentTarget).get("cor");setSalvando(true);
    try{const r=await fetch("/api/conta/preferencias",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({atendimento_cor:cor})});
      if(!r.ok)throw Error("Falha ao salvar a cor.");setAviso("Cor pessoal salva.");router.refresh();
    }catch(x){setAviso(x instanceof Error?x.message:"Falha ao salvar.");}finally{setSalvando(false);}
  }}><label>Minha cor na caixa<select disabled={leitura} className="campo" name="cor" defaultValue={pessoal}>
    <option value="auto">Seguir o padrão da conta ({PALETAS_ATENDIMENTO[padrao]})</option>
    {Object.entries(PALETAS_ATENDIMENTO).map(([id,n])=><option value={id} key={id}>{n}</option>)}</select></label>
    <button className="btn-contorno justify-self-start px-4 py-1.5" disabled={leitura||salvando}>Aplicar minha cor</button><p role="status">{aviso}</p></form>;
}
