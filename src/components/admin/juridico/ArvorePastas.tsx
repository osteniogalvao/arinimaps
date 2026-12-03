"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, FileText, Folder, FolderPlus, Search, Trash2, Upload } from "lucide-react";
import { DOC_STATUS, MODOS, MODO_LABEL, type ModoId } from "@/lib/juridico-setor";
import { chamar, rotaPainel } from "./api";

export type Pasta = { id: string; parent_id: string | null; nome: string; cor: string | null; apagado_em: string | null };
export type Arquivo = { id: string; pasta_id: string | null; nome: string; url: string; modo: ModoId; status: string; tamanho: number | null; criado: string; por: string | null; apagado_em: string | null; lido?: boolean };

const COR: Record<string, string> = { verde: "text-verde", ouro: "text-ouro", azul: "text-sky-500", vermelho: "text-critico", cinza: "text-texto-2" };
const kb = (n: number | null) => (n ? (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`) : "");

/**
 * Pastas do Jurídico como no notebook (Setor 02 §4): subpastas ilimitadas,
 * arrastar e soltar (pastas e arquivos), renomear, cor, duplicar, vários
 * arquivos de uma vez, busca única, lixeira para restaurar.
 */
export default function ArvorePastas({ pastas, arquivos, podeEditar }: { pastas: Pasta[]; arquivos: Arquivo[]; podeEditar: boolean }) {
  const router = useRouter();
  const vivas = pastas.filter((p) => !p.apagado_em);
  const [atual, setAtual] = useState<string | null>(vivas.find((p) => !p.parent_id)?.id ?? null);
  const [abertas, setAbertas] = useState<Set<string>>(new Set(vivas.filter((p) => !p.parent_id).map((p) => p.id)));
  const [busca, setBusca] = useState("");
  const [lixeira, setLixeira] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [arrasto, setArrasto] = useState<{ tipo: "pasta" | "arquivo"; id: string } | null>(null);
  const [modoEnvio, setModoEnvio] = useState<ModoId>("leitura");
  // busca no texto dos arquivos (OCR, migration 0189)
  const [noTexto, setNoTexto] = useState<Set<string>>(new Set());
  const [lendo, setLendo] = useState<string | null>(null);
  useEffect(() => {
    const q = busca.trim();
    if (q.length < 3) { setNoTexto(new Set()); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/admin/juridico/arquivos/busca?q=${encodeURIComponent(q)}`).catch(() => null);
      const j = r?.ok ? await r.json().catch(() => null) : null;
      setNoTexto(new Set((j?.ids ?? []) as string[]));
    }, 400);
    return () => clearTimeout(t);
  }, [busca]);
  async function lerTexto(id: string) {
    setLendo(id); setErro("");
    const r = await fetch(`/api/admin/juridico/arquivos/${id}/ocr`, { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setLendo(null);
    if (!r.ok) setErro(j.error ?? "Não foi possível ler o texto."); else router.refresh();
  }
  async function abrirNoEditor(id: string) {
    setLendo(id); setErro("");
    const r = await fetch("/api/admin/juridico/documentos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ arquivo_id: id }) });
    const j = await r.json().catch(() => ({}));
    setLendo(null);
    if (!r.ok) setErro(j.error ?? "Não foi possível abrir no editor."); else router.push(rotaPainel(`/admin/juridico/editor/${j.id}`));
  }

  const filhos = useMemo(() => {
    const m = new Map<string | null, Pasta[]>();
    for (const p of vivas) m.set(p.parent_id, [...(m.get(p.parent_id) ?? []), p]);
    return m;
  }, [vivas]);
  const caminho = useMemo(() => {
    const porId = new Map(pastas.map((p) => [p.id, p]));
    const out: Pasta[] = []; let x = atual ? porId.get(atual) : undefined;
    while (x) { out.unshift(x); x = x.parent_id ? porId.get(x.parent_id) : undefined; }
    return out;
  }, [pastas, atual]);

  async function rodar(p: Promise<string | null>) {
    setOcupado(true); setErro("");
    const e = await p; setOcupado(false);
    if (e) setErro(e); else router.refresh();
    return !e;
  }
  async function soltarEm(pastaId: string | null) {
    const a = arrasto; setArrasto(null);
    if (!a || !podeEditar) return;
    if (a.tipo === "pasta" && a.id !== pastaId) await rodar(chamar("/api/admin/juridico/pastas", "PATCH", { id: a.id, parent_id: pastaId }));
    if (a.tipo === "arquivo") await rodar(chamar("/api/admin/juridico/arquivos", "PATCH", { id: a.id, pasta_id: pastaId }));
  }
  async function novaPasta(parent: string | null) {
    const nome = window.prompt("Nome da nova pasta");
    if (nome?.trim()) { await rodar(chamar("/api/admin/juridico/pastas", "POST", { nome, parent_id: parent })); if (parent) setAbertas(new Set([...abertas, parent])); }
  }

  const termo = busca.trim().toLowerCase();
  const doAtual = lixeira
    ? arquivos.filter((a) => a.apagado_em)
    : termo ? arquivos.filter((a) => !a.apagado_em && (a.nome.toLowerCase().includes(termo) || noTexto.has(a.id)))
    : arquivos.filter((a) => !a.apagado_em && a.pasta_id === atual);
  const pastasBusca = termo ? vivas.filter((p) => p.nome.toLowerCase().includes(termo)) : [];

  function No({ p, nivel }: { p: Pasta; nivel: number }) {
    const sub = filhos.get(p.id) ?? [];
    const aberta = abertas.has(p.id);
    const n = arquivos.filter((a) => !a.apagado_em && a.pasta_id === p.id).length;
    return (
      <li>
        <div draggable={podeEditar} onDragStart={() => setArrasto({ tipo: "pasta", id: p.id })}
          onDragOver={(e) => { if (arrasto) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); void soltarEm(p.id); }}
          className={"group flex items-center gap-1 rounded-lg py-1 pr-1 text-sm " + (atual === p.id && !lixeira && !termo ? "bg-verde/12 font-semibold text-texto" : "text-texto-2 hover:bg-superficie-2")}
          style={{ paddingLeft: 4 + nivel * 14 }}>
          <button type="button" aria-label={aberta ? "Fechar" : "Abrir"} className="grid size-5 place-items-center" onClick={() => { const s = new Set(abertas); if (aberta) s.delete(p.id); else s.add(p.id); setAbertas(s); }}>
            {sub.length ? (aberta ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />) : null}
          </button>
          <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => { setAtual(p.id); setLixeira(false); setBusca(""); }}>
            <Folder className={"size-4 shrink-0 " + (COR[p.cor ?? ""] ?? "text-ouro")} /><span className="truncate">{p.nome}</span>
            {n > 0 && <span className="text-[11px] tabular-nums text-texto-2">{n}</span>}
          </button>
        </div>
        {aberta && sub.length > 0 && <ul>{sub.map((s) => <No key={s.id} p={s} nivel={nivel + 1} />)}</ul>}
      </li>
    );
  }

  const pastaAtual = caminho[caminho.length - 1];
  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      <aside className="cartao h-fit space-y-2 p-3">
        <div className="flex items-center gap-2 rounded-lg border border-linha px-2">
          <Search className="size-4 text-texto-2" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pastas, arquivos e texto" className="w-full bg-transparent py-1.5 text-sm outline-none" />
        </div>
        {podeEditar && <button type="button" onClick={() => novaPasta(null)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold text-verde hover:bg-verde/10"><FolderPlus className="size-4" /> Nova pasta</button>}
        <ul onDragOver={(e) => { if (arrasto?.tipo === "pasta") e.preventDefault(); }}>{(filhos.get(null) ?? []).map((p) => <No key={p.id} p={p} nivel={0} />)}</ul>
        <button type="button" onClick={() => { setLixeira(true); setBusca(""); }} className={"flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm " + (lixeira ? "bg-critico/10 font-semibold text-critico" : "text-texto-2 hover:bg-superficie-2")}>
          <Trash2 className="size-4" /> Lixeira <span className="text-[11px] tabular-nums">{arquivos.filter((a) => a.apagado_em).length + pastas.filter((p) => p.apagado_em).length}</span>
        </button>
      </aside>

      <section className="space-y-3">
        {erro && <p className="cartao border-critico/40 px-4 py-3 text-sm text-critico">{erro}</p>}
        {lixeira ? (
          <h2 className="lp-display text-xl text-texto">Lixeira</h2>
        ) : termo ? (
          <h2 className="lp-display text-xl text-texto">Resultado da busca</h2>
        ) : pastaAtual ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-texto-2">{caminho.map((p, i) => <span key={p.id}>{i > 0 && " / "}<button type="button" className="hover:text-texto" onClick={() => setAtual(p.id)}>{p.nome}</button></span>)}</p>
            {podeEditar && (
              <div className="flex flex-wrap gap-2 text-xs">
                <button type="button" className="btn-contorno px-3 py-1.5" onClick={() => novaPasta(pastaAtual.id)}>+ Subpasta</button>
                <button type="button" className="btn-contorno px-3 py-1.5" onClick={async () => { const n = window.prompt("Novo nome", pastaAtual.nome); if (n?.trim()) await rodar(chamar("/api/admin/juridico/pastas", "PATCH", { id: pastaAtual.id, nome: n })); }}>Renomear</button>
                <select aria-label="Cor" className="rounded-full border border-linha bg-fundo px-2 py-1" value={pastaAtual.cor ?? ""} onChange={(e) => rodar(chamar("/api/admin/juridico/pastas", "PATCH", { id: pastaAtual.id, cor: e.target.value || null }))}>
                  <option value="">Cor padrão</option>{Object.keys(COR).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <button type="button" className="btn-contorno px-3 py-1.5" onClick={() => rodar(chamar("/api/admin/juridico/pastas", "PATCH", { id: pastaAtual.id, duplicar: true }))}>Duplicar</button>
                <button type="button" className="btn-contorno px-3 py-1.5 text-critico" onClick={async () => { if (window.confirm(`Mandar "${pastaAtual.nome}" e as subpastas para a lixeira?`)) { const ok = await rodar(chamar(`/api/admin/juridico/pastas?id=${pastaAtual.id}`, "DELETE")); if (ok) setAtual(pastaAtual.parent_id); } }}>Apagar</button>
              </div>
            )}
          </div>
        ) : <p className="text-sm text-texto-2">Escolha uma pasta.</p>}

        {podeEditar && !lixeira && !termo && pastaAtual && (
          <label className="cartao flex cursor-pointer flex-wrap items-center gap-3 border-dashed p-4 text-sm text-texto-2 hover:border-verde"
            onDragOver={(e) => e.preventDefault()}
            onDrop={async (e) => {
              e.preventDefault();
              if (!e.dataTransfer.files.length) return;
              const fd = new FormData(); fd.set("pasta_id", pastaAtual.id); fd.set("modo", modoEnvio);
              for (const f of Array.from(e.dataTransfer.files)) fd.append("arquivos", f);
              await rodar(chamar("/api/admin/juridico/arquivos", "POST", fd));
            }}>
            <Upload className="size-5 text-verde" />
            <span className="flex-1">Arraste arquivos aqui ou clique para escolher (vários de uma vez; PDF, Word, imagem)</span>
            <select aria-label="Modo" className="rounded-lg border border-linha bg-fundo px-2 py-1 text-xs" value={modoEnvio} onClick={(e) => e.preventDefault()} onChange={(e) => setModoEnvio(e.target.value as ModoId)}>
              {MODOS.map((m) => <option key={m.id} value={m.id}>{m.rotulo}: {m.ajuda}</option>)}
            </select>
            <input type="file" multiple className="hidden" disabled={ocupado} onChange={async (e) => {
              const fs = e.target.files; if (!fs?.length) return;
              const fd = new FormData(); fd.set("pasta_id", pastaAtual.id); fd.set("modo", modoEnvio);
              for (const f of Array.from(fs)) fd.append("arquivos", f);
              await rodar(chamar("/api/admin/juridico/arquivos", "POST", fd)); e.target.value = "";
            }} />
          </label>
        )}

        {!lixeira && !termo && pastaAtual && (filhos.get(pastaAtual.id) ?? []).length > 0 && (
          <div className="flex flex-wrap gap-2">
            {(filhos.get(pastaAtual.id) ?? []).map((s) => (
              <button key={s.id} type="button" onClick={() => { setAtual(s.id); setAbertas(new Set([...abertas, pastaAtual.id])); }}
                onDragOver={(e) => { if (arrasto) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); void soltarEm(s.id); }}
                className="cartao flex items-center gap-2 px-3 py-2 text-sm text-texto hover:border-verde">
                <Folder className={"size-4 " + (COR[s.cor ?? ""] ?? "text-ouro")} /> {s.nome}
              </button>
            ))}
          </div>
        )}
        {pastasBusca.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {pastasBusca.map((s) => <button key={s.id} type="button" onClick={() => { setAtual(s.id); setBusca(""); }} className="cartao flex items-center gap-2 px-3 py-2 text-sm text-texto"><Folder className="size-4 text-ouro" /> {s.nome}</button>)}
          </div>
        )}

        <div className="cartao divide-y divide-linha overflow-hidden">
          {doAtual.map((a) => (
            <div key={a.id} draggable={podeEditar && !lixeira} onDragStart={() => setArrasto({ tipo: "arquivo", id: a.id })}
              className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <FileText className="size-4 shrink-0 text-texto-2" />
              <a href={a.url} target="_blank" className="min-w-40 flex-1 font-medium text-texto hover:text-verde">{a.nome}
                <span className="block text-xs font-normal text-texto-2">{a.criado}{a.por ? ` · ${a.por}` : ""}{a.tamanho ? ` · ${kb(a.tamanho)}` : ""}</span>
              </a>
              {lixeira ? (
                podeEditar && <button type="button" className="text-xs font-semibold text-verde hover:underline" onClick={() => rodar(chamar("/api/admin/juridico/arquivos", "PATCH", { id: a.id, restaurar: true }))}>Restaurar</button>
              ) : (
                <>
                  <span title={MODOS.find((m) => m.id === a.modo)?.ajuda} className="rounded-full border border-linha px-2 py-0.5 text-[11px] text-texto-2">{MODO_LABEL[a.modo]}</span>
                  <select aria-label="Status" disabled={!podeEditar} className="rounded-lg border border-linha bg-fundo px-2 py-1 text-xs" value={a.status}
                    onChange={(e) => rodar(chamar("/api/admin/juridico/arquivos", "PATCH", { id: a.id, status: e.target.value }))}>
                    {DOC_STATUS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
                  </select>
                  {noTexto.has(a.id) && !a.nome.toLowerCase().includes(termo) && <span className="rounded-full bg-verde/10 px-2 py-0.5 text-[11px] text-verde">achado no texto</span>}
                  {podeEditar && (
                    <span className="flex gap-2 text-xs font-semibold">
                      {!a.lido && <button type="button" disabled={!!lendo} className="text-texto-2 hover:text-texto disabled:opacity-50" title="Lê o texto (inclusive de PDF escaneado e foto) para a busca por conteúdo" onClick={() => void lerTexto(a.id)}>{lendo === a.id ? "Lendo…" : "Ler texto"}</button>}
                      <button type="button" disabled={!!lendo} className="text-verde hover:underline disabled:opacity-50" title="Cria uma cópia de trabalho no editor; o original fica intacto" onClick={() => void abrirNoEditor(a.id)}>Abrir no editor</button>
                    </span>
                  )}
                  {podeEditar && <button type="button" aria-label="Mandar para a lixeira" className="text-texto-2 hover:text-critico" onClick={() => rodar(chamar(`/api/admin/juridico/arquivos?id=${a.id}`, "DELETE"))}><Trash2 className="size-4" /></button>}
                </>
              )}
            </div>
          ))}
          {lixeira && pastas.filter((p) => p.apagado_em && !pastas.find((x) => x.id === p.parent_id)?.apagado_em).map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <Folder className="size-4 text-texto-2" /><span className="flex-1 text-texto">{p.nome} (pasta)</span>
              {podeEditar && <button type="button" className="text-xs font-semibold text-verde hover:underline" onClick={() => rodar(chamar("/api/admin/juridico/pastas", "PATCH", { id: p.id, restaurar: true }))}>Restaurar</button>}
            </div>
          ))}
          {!doAtual.length && !(lixeira && pastas.some((p) => p.apagado_em)) && <p className="px-4 py-8 text-center text-sm text-texto-2">{lixeira ? "A lixeira está vazia." : termo ? "Nada encontrado." : "Pasta vazia."}</p>}
        </div>
        {!lixeira && <p className="text-xs text-texto-2">{"Modos: Editável (a Arini produz), Análise (minuta de advogado ou banco; o original fica intacto) e Leitura (enviado por cliente ou terceiro; só conferência). O arquivo guardado nunca é alterado: para mudar, envie a nova versão."}</p>}
      </section>
    </div>
  );
}
