"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CATEGORIAS, CATEGORIA_LABEL, type CategoriaId } from "@/lib/juridico-setor";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar, rotaPainel } from "./api";

type Modelo = { id: string; nome: string; tipo: string | null; descricao: string | null; clausulas: number; ativo: boolean };
type Clausula = { id: string; titulo: string; texto: string; tags: string[]; usos: number };

/** Modelos e biblioteca de cláusulas: a equipe cria e ajusta sem ajuda técnica. */
export default function GerirModelos({ modelos, clausulas, podeEditar }: { modelos: Modelo[]; clausulas: Clausula[]; podeEditar: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [novo, setNovo] = useState({ nome: "", tipo: "" });
  const [cl, setCl] = useState<{ id?: string; titulo: string; texto: string; tags: string } | null>(null);
  const [q, setQ] = useState("");
  async function f(url: string, m: "POST" | "PATCH" | "DELETE", corpo: unknown, ok: string) {
    const e = await chamar(url, m, corpo);
    setMsg(e ? { ok: false, t: e } : { ok: true, t: ok });
    if (!e) router.refresh();
    return !e;
  }
  const t = q.trim().toLowerCase();
  return (
    <div className="space-y-8">
      {msg && <p className={"cartao px-4 py-2.5 text-sm " + (msg.ok ? "text-verde" : "text-critico")}>{msg.t}</p>}
      <section className="space-y-3">
        <h2 className="lp-display text-xl text-texto">Modelos de documento</h2>
        {podeEditar && (
          <form className="cartao flex flex-wrap gap-2 p-4" onSubmit={async (e) => {
            e.preventDefault();
            const r = await fetch("/api/admin/juridico/modelos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(novo) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) { setMsg({ ok: false, t: j.error ?? "Erro." }); return; }
            router.push(rotaPainel(`/admin/juridico/modelos/${j.id}`));
          }}>
            <input required minLength={3} className={CAMPO_COMPACTO + " flex-1"} placeholder="Nome do modelo novo (ex.: Contrato de locação residencial)" value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} />
            <select className={CAMPO_COMPACTO} value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value })}>
              <option value="">Qualquer tipo</option>
              {CATEGORIAS.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
            </select>
            <button className="btn-verde px-4 py-2 text-sm">Criar modelo</button>
          </form>
        )}
        <div className="cartao divide-y divide-linha">
          {modelos.map((m) => (
            <div key={m.id} className={"flex flex-wrap items-center gap-3 px-5 py-3 text-sm " + (m.ativo ? "" : "opacity-50")}>
              <Link href={`/admin/juridico/modelos/${m.id}`} className="min-w-0 flex-1">
                <span className="block font-medium text-texto">{m.nome}</span>
                <span className="block text-xs text-texto-2">{m.tipo ? CATEGORIA_LABEL[m.tipo as CategoriaId] : "Qualquer tipo"} · {m.clausulas} cláusula(s){m.descricao ? ` · ${m.descricao}` : ""}</span>
              </Link>
              {podeEditar && <button type="button" className="text-xs font-semibold text-texto-2" onClick={() => void f("/api/admin/juridico/modelos", "PATCH", { id: m.id, ativo: !m.ativo }, m.ativo ? "Modelo desativado." : "Modelo reativado.")}>{m.ativo ? "Desativar" : "Reativar"}</button>}
            </div>
          ))}
          {!modelos.length && <p className="px-5 py-8 text-center text-sm text-texto-2">Nenhum modelo ainda.</p>}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="lp-display flex-1 text-xl text-texto">Biblioteca de cláusulas</h2>
          <input className={CAMPO_COMPACTO} placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
          {podeEditar && <button type="button" className="btn-verde px-4 py-2 text-sm" onClick={() => setCl({ titulo: "", texto: "", tags: "" })}>Nova cláusula</button>}
        </div>
        {cl && (
          <form className="cartao grid gap-2 p-4" onSubmit={async (e) => {
            e.preventDefault();
            if (await f("/api/admin/juridico/clausulas", cl.id ? "PATCH" : "POST", cl, "Cláusula salva.")) setCl(null);
          }}>
            <input required className={CAMPO_COMPACTO} placeholder="Título" value={cl.titulo} onChange={(e) => setCl({ ...cl, titulo: e.target.value })} />
            <textarea required rows={6} className={CAMPO_COMPACTO} placeholder="Texto. Use {{campo}} para dados que mudam (ex.: {{contrato.valor}})." value={cl.texto} onChange={(e) => setCl({ ...cl, texto: e.target.value })} />
            <input className={CAMPO_COMPACTO} placeholder="Etiquetas separadas por vírgula (ex.: venda, exclusividade)" value={cl.tags} onChange={(e) => setCl({ ...cl, tags: e.target.value })} />
            <div className="flex gap-2"><button className="btn-verde px-4 py-2 text-sm">Salvar</button><button type="button" className="btn-contorno px-4 py-2 text-sm" onClick={() => setCl(null)}>Cancelar</button></div>
          </form>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {clausulas.filter((c) => !t || c.titulo.toLowerCase().includes(t) || c.texto.toLowerCase().includes(t) || c.tags.some((x) => x.includes(t))).map((c) => (
            <div key={c.id} className="cartao space-y-1.5 p-4 text-sm">
              <p className="font-semibold text-texto">{c.titulo}</p>
              <p className="line-clamp-4 whitespace-pre-wrap text-texto-2">{c.texto}</p>
              <p className="text-xs text-texto-2">{c.tags.join(", ") || "sem etiqueta"} · usada {c.usos}x</p>
              {podeEditar && <div className="flex gap-3 text-xs font-semibold">
                <button type="button" className="text-verde" onClick={() => setCl({ id: c.id, titulo: c.titulo, texto: c.texto, tags: c.tags.join(", ") })}>Editar</button>
                <button type="button" className="text-critico" onClick={() => { if (window.confirm("Tirar esta cláusula da biblioteca?")) void f(`/api/admin/juridico/clausulas?id=${c.id}`, "DELETE", undefined, "Cláusula retirada."); }}>Retirar</button>
              </div>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
