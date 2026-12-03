"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

/** Pedido de ajuste de ponto: incluir, desconsiderar ou abonar o dia. */
export default function PedirAjuste({ marcacoes }: { marcacoes: { id: string; rotulo: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState({ tipo: "incluir", data: "", data_fim: "", hora: "", marcacao_id: "", motivo: "" });
  const [arquivo, setArquivo] = useState<File | null>(null);
  const atestado = f.tipo === "atestado";
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  return (
    <form className="cartao grid gap-3 p-5 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault(); setOcupado(true); setMsg("");
        let r: Response;
        if (atestado) {
          const fd = new FormData();
          fd.set("data", f.data); fd.set("data_fim", f.data_fim || f.data); fd.set("motivo", f.motivo);
          if (arquivo) fd.set("arquivo", arquivo);
          r = await fetch("/api/admin/ponto/ajustes", { method: "POST", body: fd });
        } else {
          r = await fetch("/api/admin/ponto/ajustes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
        }
        setOcupado(false);
        if (!r.ok) { setMsg((await r.json().catch(() => ({}))).error ?? "Não foi possível pedir."); return; }
        setF({ tipo: "incluir", data: "", data_fim: "", hora: "", marcacao_id: "", motivo: "" }); setArquivo(null);
        setMsg(atestado ? "Atestado enviado. A Diretoria e o gestor do seu setor foram avisados." : "Pedido enviado para a Diretoria.");
        router.refresh();
      }}>
      <p className="font-semibold text-texto sm:col-span-2">Pedir ajuste</p>
      <select className={CAMPO_COMPACTO} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
        <option value="incluir">Incluir marcação esquecida</option>
        <option value="desconsiderar">Desconsiderar marcação errada</option>
        <option value="abono">Abonar o dia (folga combinada)</option>
        <option value="atestado">Atestado médico (PDF ou foto)</option>
      </select>
      <label className="grid gap-1 text-xs text-texto-2">{atestado ? "Primeiro dia" : "Dia"}
        <input type="date" required className={CAMPO_COMPACTO} value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />
      </label>
      {atestado && (
        <>
          <label className="grid gap-1 text-xs text-texto-2">Último dia
            <input type="date" className={CAMPO_COMPACTO} min={f.data || undefined} value={f.data_fim} onChange={(e) => setF({ ...f, data_fim: e.target.value })} />
          </label>
          <label className="grid gap-1 text-xs text-texto-2 sm:col-span-2">Atestado (PDF ou foto; no celular dá para tirar a foto na hora)
            <input type="file" required accept="application/pdf,image/*" className={CAMPO_COMPACTO} onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </label>
        </>
      )}
      {f.tipo === "incluir" && <input type="time" required className={CAMPO_COMPACTO} value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} />}
      {f.tipo === "desconsiderar" && (
        <select required className={CAMPO_COMPACTO} value={f.marcacao_id} onChange={(e) => setF({ ...f, marcacao_id: e.target.value })}>
          <option value="">Escolha a marcação</option>
          {marcacoes.map((m) => <option key={m.id} value={m.id}>{m.rotulo}</option>)}
        </select>
      )}
      <textarea required={!atestado} minLength={atestado ? undefined : 5} placeholder={atestado ? "Observação (opcional)" : "Motivo"} className={CAMPO_COMPACTO + " sm:col-span-2"} value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} />
      <div className="flex items-center gap-3 sm:col-span-2">
        <button disabled={ocupado} className="btn-verde px-4 py-2 text-sm disabled:opacity-60">Enviar pedido</button>
        {msg && <span className="text-sm text-texto-2">{msg}</span>}
      </div>
    </form>
  );
}
