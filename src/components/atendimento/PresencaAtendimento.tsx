"use client";
import { useEffect } from "react";
export default function PresencaAtendimento(){
  useEffect(()=>{
    let pendente=false;
    const sinal=async()=>{
      if(document.hidden||pendente)return;
      pendente=true;
      try{await fetch("/api/admin/atendimento/perfil",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({acao:"presenca"})});}
      catch{/* O próximo sinal renova a presença. */}finally{pendente=false;}
    };
    void sinal();const timer=setInterval(sinal,60_000);document.addEventListener("visibilitychange",sinal);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",sinal);};
  },[]);
  return null;
}
