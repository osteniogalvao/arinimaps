"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function Preferencias({som,desktop,leitura}:{som:boolean|null;desktop:boolean;leitura:boolean}){
  const router=useRouter(), [estado,setEstado]=useState(""),[salvando,setSalvando]=useState(false);
  async function salvar(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const dados=new FormData(e.currentTarget),querDesktop=dados.has("desktop");
    setSalvando(true);
    try{
      if(querDesktop && (!("Notification" in window)|| (Notification.permission!=="granted" && await Notification.requestPermission()!=="granted")))throw Error("Autorize os avisos nas permissões deste navegador para ativá-los.");
      const som=dados.get("som");
      const r=await fetch("/api/admin/atendimento/perfil",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({acao:"avisos",som:som==="padrao"?null:som==="sim",desktop:querDesktop})});
      if(!r.ok)throw Error("Não foi possível salvar os avisos.");
      setEstado("Preferências salvas.");router.refresh();
    }catch(x){setEstado(x instanceof Error?x.message:"Falha ao salvar.");}finally{setSalvando(false);}
  }
  return <form onSubmit={salvar} className="cartao grid gap-3 p-5"><h2 className="font-semibold">Avisos da minha caixa</h2><fieldset disabled={leitura||salvando} className="grid gap-3">
    <label>Som com o atendimento aberto<select name="som" className="campo" defaultValue={som===null?"padrao":som?"sim":"nao"}><option value="padrao">Seguir o padrão da equipe</option><option value="sim">Ativado</option><option value="nao">Desativado</option></select></label>
    <label><input name="desktop" type="checkbox" defaultChecked={desktop}/> Mostrar aviso do navegador quando a aba estiver em segundo plano</label><button className="btn-contorno justify-self-start px-4 py-2">Salvar avisos</button>
    </fieldset><p role="status">{estado}</p></form>;
}
