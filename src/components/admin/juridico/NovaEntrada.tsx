"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar } from "./api";

/** Qualquer setor envia algo para o Jurídico conferir. */
export default function NovaEntrada() {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [f, setF] = useState({ titulo: "", cliente_nome: "", prazo: "", observacao: "" });
  const [erro, setErro] = useState("");
  if (!aberto) return <button onClick={() => setAberto(true)} className="btn-contorno px-4 py-2.5 text-sm">Enviar algo para conferir</button>;
  return (
    <form className="cartao grid gap-3 p-4 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault(); setErro("");
      const r = await chamar("/api/admin/juridico/entrada", "POST", f);
      if (r) { setErro(r); return; }
      setF({ titulo: "", cliente_nome: "", prazo: "", observacao: "" }); setAberto(false); router.refresh();
    }}>
      <input required minLength={3} className={CAMPO_COMPACTO + " sm:col-span-2"} placeholder="O que é para conferir (ex.: documentos do comprador do AIB-000123)" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} />
      <input className={CAMPO_COMPACTO} placeholder="Cliente (opcional)" value={f.cliente_nome} onChange={(e) => setF({ ...f, cliente_nome: e.target.value })} />
      <label className="grid gap-1 text-xs text-texto-2">Prazo (opcional)<input type="date" className={CAMPO_COMPACTO} value={f.prazo} onChange={(e) => setF({ ...f, prazo: e.target.value })} /></label>
      <textarea className={CAMPO_COMPACTO + " sm:col-span-2"} placeholder="Observação" value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} />
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-verde px-4 py-2 text-sm">Enviar ao Jurídico</button>
        <button type="button" onClick={() => setAberto(false)} className="text-sm text-texto-2">Cancelar</button>
        {erro && <span className="text-sm text-critico">{erro}</span>}
      </div>
    </form>
  );
}
