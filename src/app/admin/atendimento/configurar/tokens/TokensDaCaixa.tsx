"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Caixa = { id:string; nome:string; ativo:boolean };
type Token = { id:string; destinatario:string; prefixo:string; caixa_id:string; leitura:boolean; escrita:boolean; expira_em:string; revogado_em:string|null; ultimo_uso_em:string|null };
const formatar = (d:string) => new Date(d).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
export function TokensDaCaixa({tokens,caixas,podeEditar}:{tokens:Token[]; caixas:Caixa[]; podeEditar:boolean}) {
  const router=useRouter();
  const [chave,setChave]=useState(""), [erro,setErro]=useState(""), [ocupado,setOcupado]=useState(false);
  async function executar(corpo:Record<string,unknown>,method:"POST"|"DELETE") {
    setOcupado(true); setErro(""); setChave("");
    try {
      const r=await fetch("/api/admin/atendimento/tokens",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(corpo)});
      const dados=await r.json();
      if(!r.ok) throw new Error(dados.error || "Falha ao salvar.");
      if(dados.token) setChave(dados.token);
      router.refresh();
    } catch(e) {setErro(e instanceof Error ? e.message : "Falha ao salvar.");} finally {setOcupado(false);}
  }
  function emitir(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    void executar({destinatario:form.get("destinatario"),caixa:form.get("caixa"),dias:Number(form.get("dias")),leitura:form.has("leitura"),escrita:form.has("escrita")},"POST");
  }
  return <>
    {podeEditar && <form className="cartao grid gap-3 p-5" onSubmit={emitir}>
      <label>Sistema destinatário<input className="campo" required maxLength={120} name="destinatario"/></label>
      <label>Caixa autorizada<select className="campo" required defaultValue="" name="caixa"><option value="">Selecione uma caixa</option>
        {caixas.filter(c=>c.ativo).map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
      <label>Validade em dias<input className="campo" type="number" required name="dias" defaultValue={90} min={1} max={365}/></label>
      <label><input type="checkbox" name="leitura" defaultChecked/> Consultar identificação e situação das conversas</label>
      <label><input type="checkbox" name="escrita"/> Alterar situação de conversas</label>
      <button disabled={ocupado} className="btn-verde">Emitir token</button>
    </form>}
    {erro && <p role="alert">{erro}</p>}
    {chave && <div role="status" className="cartao space-y-2 p-5"><p>Guarde esta chave no cofre do sistema destinatário. Ela aparece uma vez.</p>
      <code className="block select-all break-all">{chave}</code><button className="btn-contorno" onClick={()=>setChave("")}>Ocultar chave</button></div>}
    <section className="cartao space-y-3 p-5"><h2 className="font-semibold">Tokens emitidos</h2>
      {tokens.length===0 && <p>Nenhum token emitido.</p>}
      {tokens.map(t=><article key={t.id} className="border-t py-3">
        <p><b>{t.destinatario}</b> · {caixas.find(c=>c.id===t.caixa_id)?.nome || "Caixa indisponível"} · <code>{t.prefixo}…</code></p>
        <p>{[t.leitura && "Consulta",t.escrita && "Alteração de situação"].filter(Boolean).join(" e ")} · {t.revogado_em?"Revogado em "+formatar(t.revogado_em):"Validade até "+formatar(t.expira_em)} · {t.ultimo_uso_em?"Último uso em "+formatar(t.ultimo_uso_em):"Sem registro de uso"}</p>
        {podeEditar && !t.revogado_em && <button className="btn-contorno" disabled={ocupado} onClick={()=>{if(window.confirm("Revogar o acesso desse sistema à caixa?"))void executar({id:t.id},"DELETE");}}>Revogar token</button>}
      </article>)}
    </section>
  </>;
}
