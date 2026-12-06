"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

export default function Trabalhar({id,item,oportunidade,comercial}:{id:string;item:string|null;oportunidade:string|null;comercial:boolean}) {
  const router=useRouter();
  const [ocupado,setOcupado]=useState(false);
  const [erro,setErro]=useState("");
  async function abrir(codigo?:string,vincular=false) {
    setOcupado(true);setErro("");
    try {
      const r=await fetch(`/api/admin/crm-comercial/importados/${id}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({codigo_imovel:codigo,vincular})});
      const j=await r.json();
      if (!r.ok) {setErro(j.error || "Não foi possível abrir o acompanhamento.");return;}
      if (j.item) router.push(`/admin/crm/item/${j.item}`);
      else if (comercial) router.push(`/admin/oportunidades/${j.oportunidade}`);
      router.refresh();
    } catch {setErro("Falha na comunicação. Tente novamente.");}
    finally {setOcupado(false);}
  }
  return <section className="cartao space-y-3 p-4">
    <h2 className="font-semibold">Acompanhamento no Comercial</h2>
    {item && <p><Link href={`/admin/crm/item/${item}`} className="text-verde underline">Abrir qualificação do interessado</Link></p>}
    {!item && !oportunidade && <button className="lp-btn lp-btn-verde" disabled={ocupado} onClick={()=>abrir()}>Iniciar qualificação sem imóvel</button>}
    {oportunidade ? <p>{comercial ? <Link href={`/admin/oportunidades/${oportunidade}`} className="text-verde underline">Abrir oportunidade</Link> : "Oportunidade vinculada ao funil de vendas."}</p> :
      <form className="space-y-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void abrir(String(f.get("codigo")),f.get("vincular")==="on");}}>
        <label className="block">Código do imóvel <input required maxLength={40} name="codigo" className={CAMPO_COMPACTO} /></label>
        <label className="block text-sm"><input name="vincular" type="checkbox" /> Usar a oportunidade existente se o contato e o imóvel coincidirem.</label>
        <button disabled={ocupado} className="lp-btn lp-btn-contorno">Vincular ao funil de vendas</button>
      </form>}
    {erro && <p role="alert" className="text-alerta">{erro}</p>}
  </section>;
}
