"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CATEGORIAS, type CategoriaId } from "@/lib/juridico-setor";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar } from "./api";

/** Ajustes feitos pela equipe do Jurídico: antecedência do aviso e lista de documentos por tipo de contrato. */
export default function ConfigJuridico({ avisoDias, modelos }: { avisoDias: number; modelos: Record<string, string[]> }) {
  const router = useRouter();
  const [aviso, setAviso] = useState(String(avisoDias));
  const [tipo, setTipo] = useState<CategoriaId>("venda");
  const [itens, setItens] = useState((modelos.venda ?? []).join("\n"));
  const [msg, setMsg] = useState("");
  async function salvar(corpo: unknown) {
    const e = await chamar("/api/admin/juridico/config", "PATCH", corpo);
    setMsg(e ?? "Salvo."); if (!e) router.refresh();
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <form className="cartao grid gap-3 p-5" onSubmit={(e) => { e.preventDefault(); void salvar({ aviso_dias: Number(aviso) }); }}>
        <p className="font-semibold text-texto">Aviso de exclusividade vencendo</p>
        <label className="grid gap-1 text-sm text-texto-2">Avisar quantos dias antes do fim (o contrato fica em vermelho e aparece no sino)
          <input type="number" min={1} max={365} className={CAMPO_COMPACTO} value={aviso} onChange={(e) => setAviso(e.target.value)} />
        </label>
        <p className="text-xs text-texto-2">Cada contrato pode ter uma antecedência própria na ficha dele.</p>
        <div><button className="btn-verde px-4 py-2 text-sm">Salvar</button></div>
      </form>
      <form className="cartao grid gap-3 p-5" onSubmit={(e) => { e.preventDefault(); void salvar({ tipo, itens: itens.split("\n") }); }}>
        <p className="font-semibold text-texto">Lista de documentos por tipo de contrato</p>
        <select className={CAMPO_COMPACTO} value={tipo} onChange={(e) => { const t = e.target.value as CategoriaId; setTipo(t); setItens((modelos[t] ?? []).join("\n")); }}>
          {CATEGORIAS.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
        </select>
        <textarea rows={8} className={CAMPO_COMPACTO} value={itens} onChange={(e) => setItens(e.target.value)} placeholder="Um documento por linha" />
        <p className="text-xs text-texto-2">Vale para os contratos cadastrados daqui em diante. Nos que já existem, inclua ou retire itens na ficha do contrato.</p>
        <div><button className="btn-verde px-4 py-2 text-sm">Salvar lista</button></div>
      </form>
      {msg && <p className="text-sm text-texto-2 lg:col-span-2">{msg}</p>}
    </div>
  );
}
