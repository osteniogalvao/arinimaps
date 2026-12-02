"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar } from "./api";

export type ItemDoc = { id: string; nome: string; entregue: boolean; entregueEm: string | null; entreguePor: string | null; arquivoUrl: string | null; arquivoNome: string | null };

/** Lista de documentos do contrato com caixa de entregue, data, quem marcou e arquivo (Setor 02 §17). */
export default function DocumentosContrato({ contratoId, itens, podeEditar }: { contratoId: string; itens: ItemDoc[]; podeEditar: boolean }) {
  const router = useRouter();
  const [novo, setNovo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const url = `/api/admin/juridico/contratos/${contratoId}/documentos`;
  const entregues = itens.filter((i) => i.entregue).length;

  async function feito(e: string | null) { setOcupado(null); if (e) setErro(e); else { setErro(""); router.refresh(); } }

  return (
    <div className="space-y-3">
      <p className="text-sm text-texto-2">
        <span className={"font-semibold " + (entregues < itens.length ? "text-alerta" : "text-verde")}>{entregues} de {itens.length} entregues</span>
        {entregues < itens.length && <> · faltam: {itens.filter((i) => !i.entregue).map((i) => i.nome).join(", ")}</>}
      </p>
      {erro && <p className="text-sm text-critico">{erro}</p>}
      <div className="cartao divide-y divide-linha overflow-hidden">
        {itens.map((i) => (
          <div key={i.id} className={"flex flex-wrap items-center gap-3 px-4 py-3 text-sm " + (i.entregue ? "" : "bg-alerta/5")}>
            <input type="checkbox" className="size-4 accent-[var(--verde)]" checked={i.entregue} disabled={!podeEditar || ocupado === i.id}
              onChange={async (e) => { setOcupado(i.id); await feito(await chamar(url, "PATCH", { item: i.id, entregue: e.target.checked })); }} />
            <span className={"flex-1 min-w-40 " + (i.entregue ? "text-texto" : "font-medium text-texto")}>{i.nome}
              {i.entregue && <span className="block text-xs text-texto-2">entregue {i.entregueEm ? new Date(i.entregueEm).toLocaleDateString("pt-BR") : ""}{i.entreguePor ? ` · marcado por ${i.entreguePor}` : ""}</span>}
            </span>
            {i.arquivoUrl && <a href={i.arquivoUrl} target="_blank" className="text-xs font-semibold text-verde hover:underline">{i.arquivoNome ?? "arquivo"}</a>}
            {podeEditar && (
              <label className="cursor-pointer text-xs font-semibold text-verde hover:underline">
                {i.arquivoUrl ? "trocar arquivo" : "anexar"}
                <input type="file" className="hidden" accept="application/pdf,image/*,.doc,.docx" onChange={async (e) => {
                  const f = e.target.files?.[0]; if (!f) return;
                  const fd = new FormData(); fd.set("item", i.id); fd.set("arquivo", f);
                  setOcupado(i.id); await feito(await chamar(url, "POST", fd));
                }} />
              </label>
            )}
            {podeEditar && <button type="button" className="text-xs text-texto-2 hover:text-critico" onClick={async () => { setOcupado(i.id); await feito(await chamar(`${url}?item=${i.id}`, "DELETE")); }}>retirar</button>}
          </div>
        ))}
        {!itens.length && <p className="px-4 py-6 text-center text-sm text-texto-2">Nenhum documento na lista. Inclua abaixo.</p>}
      </div>
      {podeEditar && (
        <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); setOcupado("novo"); await feito(await chamar(url, "POST", { nome: novo })); setNovo(""); }}>
          <input className={CAMPO_COMPACTO + " flex-1"} placeholder="Incluir documento na lista (ex.: certidão de casamento)" value={novo} onChange={(e) => setNovo(e.target.value)} />
          <button disabled={ocupado === "novo" || novo.trim().length < 2} className="btn-contorno px-4 py-2 text-sm disabled:opacity-60">Incluir</button>
        </form>
      )}
    </div>
  );
}
