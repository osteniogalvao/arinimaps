"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import CampoDado from "@/components/crm-setores/CampoDado";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import type { CampoCrm } from "@/lib/crmSetores";

export default function Qualificar({ id, campos }: { id: string; campos: CampoCrm[] }) {
  const router = useRouter();
  const [dados, setDados] = useState<Record<string, unknown>>({});
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const valores = new FormData(evento.currentTarget);
    setOcupado(true);
    setErro("");
    try {
      const resposta = await fetch("/api/admin/crm-comercial/qualificacoes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: "criar", id, nome: valores.get("nome"), observacoes: valores.get("observacoes"), dados }),
      });
      const registro = await resposta.json();
      if (!resposta.ok) throw new Error(registro.error || "Não foi possível salvar.");
      router.push(`/admin/crm/item/${registro.item}`);
    } catch (error) {
      setErro(error instanceof Error ? error.message : "Falha de comunicação.");
      setOcupado(false);
    }
  }

  return <form onSubmit={salvar} className="cartao grid gap-4 p-5 sm:grid-cols-2">
    <label className="sm:col-span-2">Nome do interessado <input name="nome" className={CAMPO_COMPACTO + " mt-1 w-full"} required maxLength={200} /></label>
    {campos.map(c => <label key={c.id}><span className="mb-1 block">{c.rotulo}</span>
      <CampoDado c={c} valor={dados[c.chave]} onChange={valor => setDados({ ...dados, [c.chave]: valor })} />
    </label>)}
    <label className="sm:col-span-2">Observações <textarea name="observacoes" maxLength={5000} className={CAMPO_COMPACTO + " mt-1 w-full"} /></label>
    <div className="sm:col-span-2"><button disabled={ocupado} className="btn-verde px-4 py-2">Salvar interessado</button></div>
    {erro && <p role="alert" className="text-critico sm:col-span-2">{erro}</p>}
  </form>;
}
