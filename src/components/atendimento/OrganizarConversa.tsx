"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

type Atributo = {id:string;chave:string;nome:string;tipo:string;opcoes:string[];aplica_a:"contato"|"conversa"};
type Organizacao = {
  empresas:{id:string;nome:string}[];conversa:{empresa_contato_id:string|null;fila_equipe_id:string|null;fila_caixa_id:string|null;atributos_conversa:Record<string,unknown>;atributos_contato:Record<string,unknown>};
  filas:{id:string;tipo:string;nome:string}[];atributos:Atributo[];edita:boolean;
  sla:{nome:string;primeira_ate:string|null;proxima_ate:string|null;resolucao_ate:string|null}|null;
};
const campo = CAMPO_COMPACTO+" mt-1 block w-full";

function Entrada({a,valor}:{a:Atributo;valor:unknown}) {
  if (a.tipo==="lista" || a.tipo==="booleano") return <select name="valor" className={campo} defaultValue={valor==null?"":String(valor)}>
    <option value="">Sem valor</option>{a.tipo==="booleano"?<><option value="true">Sim</option><option value="false">Não</option></>:
      a.opcoes.map(v=><option key={v} value={v}>{v}</option>)}
  </select>;
  const tipo=({numero:"number",data:"date",link:"url"} as Record<string,string>)[a.tipo] || "text";
  return <input name="valor" type={tipo} step={tipo==="number"?"any":undefined} className={campo} maxLength={2000} defaultValue={valor==null?"":String(valor)}/>;
}

export default function OrganizarConversa({id}:{id:string}) {
  const [d,setDados]=useState<Organizacao|null>(null);
  const [erro,setErro]=useState("");
  const [ocupado,setOcupado]=useState(false);
  const router=useRouter();
  async function carregar() {
    setErro("");
    try {
      const r=await fetch("/api/admin/atendimento/filas?conversa="+id,{cache:"no-store"});
      const j=await r.json();
      if (!r.ok) throw new Error(j.error);
      setDados(j);
    } catch(e) { setErro(e instanceof Error?e.message:"Falha ao consultar a conversa."); }
  }
  async function salvar(e:FormEvent<HTMLFormElement>,a?:Atributo,empresa=false) {
    e.preventDefault();
    const f=new FormData(e.currentTarget),valor=f.get("valor");
    const mud=empresa?{acao:"vincular_empresa",empresa:f.get("empresa")||null}:a?{acao:"valor",atributo:a.id,valor:valor===""?null:a.tipo==="booleano"?valor==="true":a.tipo==="numero"?Number(valor):valor}:
      {acao:"organizar",equipe:f.get("equipe")||null,caixa:f.get("caixa")||null};
    setOcupado(true);setErro("");
    try {
      const r=await fetch(empresa?"/api/admin/atendimento/relacionamento":"/api/admin/atendimento/filas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({conversa:id,...mud})});
      if (!r.ok) throw new Error((await r.json()).error);
      await carregar();router.refresh();
    } catch(e) { setErro(e instanceof Error?e.message:"Falha ao salvar."); }
    finally { setOcupado(false); }
  }
  return <details className="rounded-xl border border-linha p-3 text-sm" onToggle={e=>{if(e.currentTarget.open && !d)void carregar();}}>
    <summary className="cursor-pointer font-semibold">Equipe, caixa, prazos e campos do contato</summary>
    {erro && <p role="alert" className="mt-2 text-critico">{erro}</p>}
    {d && <div className="mt-3 space-y-4">
      <form onSubmit={e=>salvar(e)} className="flex flex-wrap items-end gap-3">
        {(["equipe","caixa"] as const).map(tipo=><label key={tipo}>{tipo==="equipe"?"Equipe":"Caixa de entrada"}
          <select name={tipo} disabled={!d.edita} className={campo} defaultValue={d.conversa[tipo==="equipe"?"fila_equipe_id":"fila_caixa_id"]||""}>
            <option value="">Sem atribuição</option>{d.filas.filter(f=>f.tipo===tipo).map(f=><option key={f.id} value={f.id}>{f.nome}</option>)}
          </select></label>)}
        {d.edita && <button disabled={ocupado} className="btn-contorno px-3 py-2">Salvar filas</button>}
      </form>
      <form onSubmit={e=>salvar(e,undefined,true)} className="flex items-end gap-2"><label>Empresa do contato<select className={campo} name="empresa" disabled={!d.edita} defaultValue={d.conversa.empresa_contato_id||""}><option value="">Sem empresa</option>{d.empresas.map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}</select></label>{d.edita&&<button className="btn-contorno px-3 py-2" disabled={ocupado}>Salvar empresa</button>}</form>
      {d.sla && <div><p className="font-semibold">{d.sla.nome}</p>
        {([["Primeira resposta",d.sla.primeira_ate],["Próxima resposta",d.sla.proxima_ate],["Resolução",d.sla.resolucao_ate]] as const).filter(([,v])=>v).map(([k,v])=><p key={k}>{k} até {new Date(v!).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}</p>)}
      </div>}
      {d.atributos.map(a=><form key={a.id} onSubmit={e=>salvar(e,a)} className="flex flex-wrap items-end gap-2">
        <fieldset disabled={!d.edita}><label>{a.nome} · {a.aplica_a}<Entrada a={a} valor={d.conversa[a.aplica_a==="conversa"?"atributos_conversa":"atributos_contato"][a.chave]}/></label></fieldset>
        {d.edita && <button disabled={ocupado} className="btn-contorno px-3 py-2">Salvar campo</button>}
      </form>)}
    </div>}
  </details>;
}
