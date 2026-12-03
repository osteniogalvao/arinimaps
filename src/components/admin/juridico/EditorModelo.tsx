"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CAMPOS_AUTOMATICOS, CATEGORIAS_MODELO, novoId, numeroClausula, type Bloco } from "@/lib/juridico-editor";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar } from "./api";

/** Edição de um modelo: nome, tipo e cláusulas (com campos {{...}}). */
export default function EditorModelo({ modelo, podeEditar }: { modelo: { id: string; nome: string; tipo: string | null; descricao: string | null; blocos: Bloco[] }; podeEditar: boolean }) {
  const router = useRouter();
  const [m, setM] = useState(modelo);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const muda = (id: string, d: Partial<Bloco>) => setM((x) => ({ ...x, blocos: x.blocos.map((b) => (b.id === id ? { ...b, ...d } : b)) }));
  const mover = (i: number, d: number) => setM((x) => { const c = [...x.blocos]; const j = i + d; if (j < 0 || j >= c.length) return x; [c[i], c[j]] = [c[j], c[i]]; return { ...x, blocos: c }; });
  let n = 0;
  async function salvar() {
    setOcupado(true);
    const e = await chamar("/api/admin/juridico/modelos", "PATCH", { id: m.id, nome: m.nome, tipo: m.tipo, descricao: m.descricao, blocos: m.blocos });
    setOcupado(false);
    setMsg(e ? { ok: false, t: e } : { ok: true, t: "Modelo salvo. Os próximos documentos já saem com este texto." });
    if (!e) router.refresh();
  }
  return (
    <div className="space-y-4">
      <div className="cartao grid gap-2 p-4 sm:grid-cols-3">
        <input disabled={!podeEditar} className={CAMPO_COMPACTO + " sm:col-span-2"} value={m.nome} onChange={(e) => setM({ ...m, nome: e.target.value })} />
        <select disabled={!podeEditar} className={CAMPO_COMPACTO} value={m.tipo ?? ""} onChange={(e) => setM({ ...m, tipo: e.target.value || null })}>
          <option value="">Qualquer tipo</option>
          {CATEGORIAS_MODELO.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
        </select>
        <input disabled={!podeEditar} className={CAMPO_COMPACTO + " sm:col-span-3"} placeholder="Descrição (quando usar)" value={m.descricao ?? ""} onChange={(e) => setM({ ...m, descricao: e.target.value })} />
      </div>
      <details className="cartao p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-verde">Campos que se preenchem sozinhos</summary>
        <div className="mt-2 grid gap-1 text-xs text-texto-2 sm:grid-cols-2">
          {CAMPOS_AUTOMATICOS.map((c) => <span key={c.chave}><code className="text-texto">{`{{${c.chave}}}`}</code> · {c.rotulo}</span>)}
        </div>
        <p className="mt-2 text-xs text-texto-2">Qualquer outro {"{{nome}}"} vira um espaço para preencher no documento.</p>
      </details>
      {m.blocos.map((b, i) => (
        <div key={b.id} className="cartao space-y-2 p-4">
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-texto-2">{b.titulo.trim() ? numeroClausula(++n) : "Parágrafo"}</span>
            <input disabled={!podeEditar} className={CAMPO_COMPACTO + " flex-1 py-1"} placeholder="Título da cláusula" value={b.titulo} onChange={(e) => muda(b.id, { titulo: e.target.value })} />
            {podeEditar && <>
              <button type="button" onClick={() => mover(i, -1)} className="px-1.5 text-texto-2">↑</button>
              <button type="button" onClick={() => mover(i, 1)} className="px-1.5 text-texto-2">↓</button>
              <button type="button" onClick={() => setM((x) => ({ ...x, blocos: x.blocos.filter((y) => y.id !== b.id) }))} className="px-1.5 text-critico">✕</button>
            </>}
          </div>
          <textarea disabled={!podeEditar} className={CAMPO_COMPACTO + " w-full leading-relaxed"} rows={Math.min(20, Math.max(3, Math.ceil(b.texto.length / 90)))} value={b.texto} onChange={(e) => muda(b.id, { texto: e.target.value })} />
        </div>
      ))}
      {msg && <p className={"cartao px-4 py-2.5 text-sm " + (msg.ok ? "text-verde" : "text-critico")}>{msg.t}</p>}
      {podeEditar && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-contorno px-4 py-2 text-sm" onClick={() => setM((x) => ({ ...x, blocos: [...x.blocos, { id: novoId(), titulo: "", texto: "" }] }))}>+ Cláusula</button>
          <button type="button" disabled={ocupado} onClick={() => void salvar()} className="btn-verde px-5 py-2 text-sm disabled:opacity-60">Salvar modelo</button>
        </div>
      )}
    </div>
  );
}
