"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ENTRADA_STATUS, type EntradaStatus } from "@/lib/juridico-setor";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar } from "./api";

/** Ações de uma tarefa da fila "A conferir": assumir, aprovar, pendente (o que falta) ou ressalva. */
export default function ConferirEntrada({ id, status }: { id: string; status: EntradaStatus }) {
  const router = useRouter();
  const [para, setPara] = useState<EntradaStatus | "">("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function enviar(s: EntradaStatus, m?: string) {
    setOcupado(true); setErro("");
    const e = await chamar("/api/admin/juridico/entrada", "PATCH", { id, status: s, motivo: m });
    setOcupado(false);
    if (e) { setErro(e); return; }
    setPara(""); setMotivo(""); router.refresh();
  }
  const pede = para === "pendente" || para === "ressalva";
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {status === "nova" && <button disabled={ocupado} onClick={() => enviar("em_conferencia")} className="btn-contorno px-3 py-1.5 text-xs">Assumir e conferir</button>}
        {status !== "aprovada" && <button disabled={ocupado} onClick={() => enviar("aprovada")} className="btn-verde px-3 py-1.5 text-xs">Aprovar</button>}
        <select aria-label="Outra resposta" className="rounded-lg border border-linha bg-fundo px-2 py-1 text-xs" value={para}
          onChange={(e) => { const s = e.target.value as EntradaStatus; if (s === "pendente" || s === "ressalva") setPara(s); else if (s) void enviar(s); }}>
          <option value="">Outra resposta…</option>
          {ENTRADA_STATUS.filter((s) => s.id !== status && s.id !== "aprovada").map((s) => <option key={s.id} value={s.id}>{s.rotulo}</option>)}
        </select>
      </div>
      {pede && (
        <form className="flex w-full max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); void enviar(para as EntradaStatus, motivo); }}>
          <input required minLength={5} autoFocus className={CAMPO_COMPACTO + " flex-1"} placeholder={para === "pendente" ? "O que falta?" : "Qual a ressalva?"} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <button disabled={ocupado} className="btn-verde px-3 py-1.5 text-xs">Enviar</button>
        </form>
      )}
      {erro && <p className="text-xs text-critico">{erro}</p>}
    </div>
  );
}
