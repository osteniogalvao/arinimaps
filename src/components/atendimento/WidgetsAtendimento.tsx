"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type Widget = {id:string;titulo:string;saudacao:string;token:string;cor:string;posicao:string;origens:string[];pedir_nome:boolean;ativo:boolean;updated_at:string};
function Formulario({widget}:{widget?:Widget}){
  const router=useRouter();
  const [salvando,salvar]=useState(false),[aviso,mensagem]=useState("");
  return <form className="space-y-3 border-t border-linha py-4 text-sm" onSubmit={async(e)=>{
    e.preventDefault();const form=e.currentTarget, f=new FormData(form);
    salvar(true);mensagem("");
    try{
      const r=await fetch("/api/admin/atendimento/widgets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        id:widget?.id,versao:widget?.updated_at,titulo:f.get("titulo"),saudacao:f.get("saudacao"),cor:f.get("cor"),posicao:f.get("posicao"),
        origens:String(f.get("origens")||"").split(/\s+/).filter(Boolean),pedir_nome:f.get("pedir_nome")==="on",ativo:f.get("ativo")==="on",
      })});const j=await r.json();mensagem(r.ok?"Configuração salva.":j.error||"Falha ao salvar.");if(r.ok){if(!widget)form.reset();router.refresh();}
    }catch{mensagem("Falha de conexão.");}finally{salvar(false);}
  }}>
    <div className="grid gap-3 md:grid-cols-2"><label>Título<input name="titulo" defaultValue={widget?.titulo} required maxLength={100} className="block w-full rounded border p-2" /></label>
    <label>Saudação<input name="saudacao" defaultValue={widget?.saudacao} maxLength={500} className="block w-full rounded border p-2"/></label>
    <label>Cor do chat <input type="color" name="cor" defaultValue={widget?.cor??"#165a41"}/></label>
    <label>Posição <select name="posicao" defaultValue={widget?.posicao??"direita"}><option value="direita">Direita</option><option value="esquerda">Esquerda</option></select></label></div>
    <label className="block">Origens HTTPS autorizadas, uma por linha<textarea name="origens" required rows={2} placeholder="https://www.exemplo.com.br" defaultValue={widget?.origens.join("\n")} className="block w-full rounded border p-2"/></label>
    <div className="flex flex-wrap gap-4"><label><input name="pedir_nome" type="checkbox" defaultChecked={widget?.pedir_nome}/> Pedir nome ao abrir</label>
    <label><input name="ativo" type="checkbox" defaultChecked={widget?.ativo}/> Chat ativo</label></div>
    <button disabled={salvando} className="btn-verde px-4 py-2">{widget?"Salvar alterações":"Criar chat"}</button> <span role="status">{aviso}</span>
  </form>;
}
export function WidgetsAtendimento({widgets,editar}:{widgets:Widget[];editar:boolean}){
  return <section id="widgets" className="cartao space-y-3 p-5"><h2 className="text-xl font-semibold">Chat em sites externos</h2>
    {widgets.map(w=><details key={w.id}><summary className="cursor-pointer font-semibold">{w.titulo} · {w.ativo?"ativo":"inativo"}</summary>
      <p className="mt-3 text-sm">Cole esta tag no site autorizado.</p><TagWidget token={w.token}/>
      {editar&&<Formulario key={w.updated_at} widget={w}/>}</details>)}
    {!widgets.length&&<p className="text-sm">Nenhum chat externo cadastrado.</p>}
    {editar&&<details><summary className="cursor-pointer text-sm font-semibold text-verde">Cadastrar chat externo</summary><Formulario/></details>}
  </section>;
}
function TagWidget({token}:{token:string}){
  const [tag,setTag]=useState("");
  const [copiado,setCopiado]=useState(false);
  return <div className="mt-2 text-sm"><button className="text-verde underline" onClick={async()=>{
    const t='<script async crossorigin="anonymous" src="'+window.location.origin+'/api/widget/'+token+'/script"></script>';
    setTag(t);try{await navigator.clipboard.writeText(t);setCopiado(true);}catch{setCopiado(false);}
  }}>{copiado?"Tag copiada":"Obter tag de instalação"}</button>{tag&&<input aria-label="Tag de instalação" className="mt-2 block w-full rounded border p-2" readOnly value={tag} onFocus={e=>e.target.select()}/>}</div>;
}
