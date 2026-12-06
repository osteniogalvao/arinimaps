"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import {chamar} from "@/lib/crm2/api";
import {CAMPO} from "@/components/ui/Pagina";

type Dados={id:string;tipo:string;nome:string;url:string;ativa:boolean;caixa_id:string|null;eventos:string[]};
const eventos={mensagem_criada:"Nova mensagem",conversa_criada:"Conversa criada",conversa_atualizada:"Conversa alterada",conversa_resolvida:"Conversa resolvida",contato_criado:"Contato criado"};
export function CadastroIntegracao({dados,caixas}:{dados?:Dados;caixas:{id:string;nome:string}[]}){
  const [aviso,setAviso]=useState("");const [chaves,setChaves]=useState("");const [ocupado,setOcupado]=useState(false);
  const router=useRouter();
  async function enviar(acao:string,campos:Record<string,unknown>={}){
    setOcupado(true);setAviso("");setChaves("");
    try{const r=await chamar<{assinatura?:string;token?:string;status?:number}>("/api/admin/atendimento/integracoes","POST",{...campos,id:dados?.id,acao});
      if(!r.ok){setAviso(r.erro);return;}
      if(r.dados.assinatura)setChaves(`Assinatura HMAC · ${r.dados.assinatura}`+(r.dados.token?`\nToken da API do bot · ${r.dados.token}`:""));
      setAviso(r.dados.status?`O destino respondeu HTTP ${r.dados.status}.`:"Salvo.");router.refresh();
    }finally{setOcupado(false);}
  }
  return <details className="cartao p-5"><summary className="cursor-pointer font-semibold">{dados?`${dados.nome} · ${dados.ativa?"ativa":"desativada"}`:"Cadastrar integração"}</summary>
    <form className="mt-4 grid gap-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void enviar("salvar",{...Object.fromEntries(f),eventos:f.getAll("eventos"),ativa:f.has("ativa")});}}>
      <label>Nome<input name="nome" className={CAMPO} required defaultValue={dados?.nome}/></label>
      <label>Tipo<select name="tipo" disabled={!!dados} defaultValue={dados?.tipo??"webhook"} className={CAMPO}><option value="webhook">Webhook</option><option value="bot">Bot</option></select></label>
      <label>Destino HTTPS<input type="url" name="url" required className={CAMPO} defaultValue={dados?.url}/></label>
      <label>Caixa<select name="caixa_id" defaultValue={dados?.caixa_id??""} className={CAMPO}><option value="">Selecionar</option>{caixas.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
      {dados?.tipo!=="bot"&&<fieldset><legend>Eventos do webhook</legend><div className="flex flex-wrap gap-3">{Object.entries(eventos).map(([k,v])=><label key={k}><input type="checkbox" name="eventos" value={k} defaultChecked={dados?.eventos.includes(k)}/>{v}</label>)}</div></fieldset>}
      <label><input name="ativa" type="checkbox" defaultChecked={dados?.ativa}/> Ativar entrega de eventos desta caixa ao destino</label>
      <button disabled={ocupado} className="lp-btn lp-btn-verde justify-self-start">Salvar</button>
    </form>
    {dados&&<div className="mt-4 flex flex-wrap gap-4"><button disabled={ocupado} onClick={()=>{if(confirm("Renovar as chaves e desativar esta integração até a reconfiguração?"))void enviar("chaves");}}>Renovar chaves</button>
      <button disabled={ocupado} onClick={()=>enviar("testar")}>Enviar evento de teste</button></div>}
    {aviso&&<p role="status">{aviso}</p>}{chaves&&<div className="mt-3"><p>Copie as credenciais para o sistema que recebe os eventos.</p><pre className="whitespace-pre-wrap break-all">{chaves}</pre><button onClick={()=>setChaves("")}>Ocultar</button></div>}
  </details>;
}
