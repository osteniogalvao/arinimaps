"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function EnviarDocumentoCliente({ id }: { id: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  return <form className="flex flex-wrap items-center gap-3" onSubmit={async (e) => {
    e.preventDefault(); const form = e.currentTarget;
    setOcupado(true); setMsg("");
    try {
      const r = await fetch(`/api/admin/clientes/${id}/documentos`, { method: "POST", body: new FormData(form) });
      const j = await r.json();
      if (!r.ok) { setMsg(j.error || "Falha ao anexar."); return; }
      form.reset(); setMsg("Documento anexado."); router.refresh();
    } catch { setMsg("Falha de conexão. Tente novamente."); }
    finally { setOcupado(false); }
  }}>
    <label className="text-sm">Tipo <select name="tipo" defaultValue="outro">{Object.entries({documento_pessoal:"Documento pessoal",comprovante_residencia:"Comprovante de residência",comprovante_renda:"Comprovante de renda",certidao:"Certidão",contrato:"Contrato",procuracao:"Procuração",outro:"Outro"}).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
    <label className="text-sm">Arquivo de até 25 MB <input name="arquivo" type="file" required /></label>
    <button className="btn-contorno px-3 py-2 text-sm" disabled={ocupado}>{ocupado ? "Enviando…" : "Anexar documento"}</button>
    {msg && <p role="status" className="text-sm">{msg}</p>}
  </form>;
}

export function SituacaoDocumento({cliente,documento,status}:{cliente:string; documento:string; status:string}) {
  const router = useRouter();
  const [mensagem, setMensagem]=useState("");
  const [ocupado, setOcupado]=useState(false);
  return <form className="flex gap-2 items-center" onSubmit={async(e)=>{
    e.preventDefault();
    const valor = new FormData(e.currentTarget).get("status");
    if (valor === status) return;
    setOcupado(true);
    try {
      const r=await fetch(`/api/admin/clientes/${cliente}/documentos`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({documento,status:valor,anterior:status})});
      const d=await r.json();setMensagem(r.ok?"Situação atualizada.":d.error||"Falha ao salvar.");if(r.ok)router.refresh();
    } catch {setMensagem("Falha na conexão.");} finally {setOcupado(false);}
  }}><select name="status" defaultValue={status} aria-label="Situação do documento">{Object.entries({pendente:"Pendente",entregue:"Entregue",assinado:"Assinado",cancelado:"Cancelado"}).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>
    <button disabled={ocupado} className="text-verde underline">Salvar situação</button><span role="status">{mensagem}</span></form>;
}
