"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

export default function ConverterQualificacao({ id, comercial }: { id: string; comercial: boolean }) {
  const router = useRouter();
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function converter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setOcupado(true);
    setErro("");
    try {
      const r = await fetch("/api/admin/crm-comercial/qualificacoes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: "converter", id, codigo: f.get("codigo"), vincular: f.get("vincular") === "on" }),
      });
      const resposta = await r.json();
      if (!r.ok) throw new Error(resposta.error || "Falha ao vincular a oportunidade.");
      if (comercial) router.push(`/admin/oportunidades/${resposta.oportunidade}`);
      router.refresh();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha de comunicação.");
    } finally {
      setOcupado(false);
    }
  }
  return <form className="cartao space-y-3 p-4" onSubmit={converter}>
    <h2 className="font-semibold">Vincular ao funil de vendas</h2>
    <label className="block">Código do imóvel <input name="codigo" required maxLength={40} className={CAMPO_COMPACTO} /></label>
    <label className="block text-sm"><input name="vincular" type="checkbox" /> Usar a oportunidade existente se o contato e o imóvel coincidirem.</label>
    <button disabled={ocupado} className="btn-verde px-4 py-2">Vincular oportunidade</button>
    {erro && <p role="alert" className="text-critico">{erro}</p>}
  </form>;
}
