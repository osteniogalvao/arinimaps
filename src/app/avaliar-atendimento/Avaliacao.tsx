"use client";
import { useState,type FormEvent } from "react";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
export default function Avaliacao(){
  const [ok,setOk]=useState(false),[erro,setErro]=useState(""),[ocupado,setOcupado]=useState(false);
  async function avaliar(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setErro("");setOcupado(true);
    try{
      const dados=new FormData(e.currentTarget);
      const r=await fetch("/api/atendimento/avaliar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:location.hash.slice(1),nota:Number(dados.get("nota")),comentario:dados.get("comentario")})});
      if(!r.ok)throw Error((await r.json()).error||"Não foi possível registrar.");
      history.replaceState(null,"",location.pathname);setOk(true);
    }catch(e){setErro(e instanceof Error?e.message:"Falha ao registrar.");}finally{setOcupado(false);}
  }
  if(ok)return <p role="status">Obrigado. Sua avaliação foi registrada.</p>;
  return <form onSubmit={avaliar} className="cartao space-y-4 p-5"><fieldset><legend>Qual nota você dá ao seu atendimento?</legend><div className="mt-2 flex gap-3">{[1,2,3,4,5].map(n=><label key={n}><input type="radio" required name="nota" value={n}/> {n}</label>)}</div></fieldset>
    <label className="block">Comentário opcional<textarea name="comentario" maxLength={800} className={CAMPO_COMPACTO+" mt-1 block w-full"}/></label>
    {erro&&<p role="alert">{erro}</p>}<button className="btn-verde px-4 py-2" disabled={ocupado}>Enviar avaliação</button></form>;
}
