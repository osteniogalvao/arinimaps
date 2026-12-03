"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CAMPOS_AUTOMATICOS, STATUS_DOC, STATUS_DOC_LABEL, camposDoDocumento, compararVersoes, diffPalavras, ehAutomatico, novoId,
  numeroClausula, rotuloCampo, trechos, type Bloco, type PedacoDiff,
} from "@/lib/juridico-editor";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar } from "./api";
import EnviarAssinatura from "./EnviarAssinatura";

export type Comentario = { id: string; bloco_id: string | null; parent_id: string | null; texto: string; por: string; em: string; resolvido: boolean };
export type Sugestao = {
  id: string; tipo: "alterar" | "inserir" | "remover"; bloco_id: string | null; apos_bloco: string | null;
  titulo_antes: string | null; texto_antes: string | null; titulo_novo: string | null; texto_novo: string | null;
  motivo: string | null; status: string; por: string; em: string;
};
export type Versao = { numero: number; nota: string | null; por: string; em: string; blocos: Bloco[] };
export type ClausulaBib = { id: string; titulo: string; texto: string; tags: string[] };

type Props = {
  doc: {
    id: string; codigo: string; titulo: string; modo: "editavel" | "analise"; status: string; comQuem: string; rodada: number; parecer: string | null;
    blocos: Bloco[]; campos: Record<string, string>; contrato: { id: string; codigo: string; partes: string } | null; original: { nome: string; url: string } | null;
  };
  automaticos: Record<string, string>;
  comentarios: Comentario[]; sugestoes: Sugestao[]; versoes: Versao[]; clausulas: ClausulaBib[]; equipe: { id: string; nome: string }[];
  podeRedigir: boolean; travadoPor: string | null; congelado: boolean;
};

type Modo = "ler" | "editar" | "sugerir";
type Aba = "campos" | "comentarios" | "sugestoes" | "versoes" | "clausulas" | "analise";

const quando = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Diff({ p }: { p: PedacoDiff[] }) {
  return <>{p.map((x, i) => x.tipo === "igual" ? <span key={i}>{x.texto}</span>
    : x.tipo === "novo" ? <ins key={i} className="rounded bg-verde/20 text-texto no-underline">{x.texto}</ins>
      : <del key={i} className="rounded bg-critico/15 text-critico">{x.texto}</del>)}</>;
}

function TextoPreenchido({ texto, valores }: { texto: string; valores: Record<string, string> }) {
  return <>{trechos(texto, valores).map((t, i) => {
    const cls = (t.negrito ? "font-semibold " : "") + (t.faltando ? "rounded bg-critico/15 px-1 text-critico" : t.campo ? "rounded bg-verde/10 px-0.5" : "");
    return <span key={i} className={cls || undefined} title={t.campo ? `{{${t.campo}}}` : undefined}>{t.texto}</span>;
  })}</>;
}

/** Editor de documentos do Jurídico: cláusulas numeradas, campos automáticos, sugestões, comentários e versões. */
export default function EditorDocumento(p: Props) {
  const router = useRouter();
  const base = `/api/admin/juridico/documentos/${p.doc.id}`;
  const [blocos, setBlocos] = useState<Bloco[]>(p.doc.blocos);
  const [campos, setCampos] = useState<Record<string, string>>(p.doc.campos);
  const [titulo, setTitulo] = useState(p.doc.titulo);
  const [modo, setModo] = useState<Modo>("ler");
  const [aba, setAba] = useState<Aba>(p.doc.modo === "analise" ? "analise" : "campos");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [salvo, setSalvo] = useState<"salvo" | "salvando" | "pendente" | "erro">("salvo");
  const [foco, setFoco] = useState<string | null>(null);
  const [sugerindo, setSugerindo] = useState<{ tipo: "alterar" | "inserir"; bloco: string | null; titulo: string; texto: string; motivo: string } | null>(null);
  const [comentarioEm, setComentarioEm] = useState<string | null | undefined>(undefined);
  const [comparar, setComparar] = useState<{ a: number; b: number | "atual" } | null>(null);
  const [assinar, setAssinar] = useState(false);
  const ultimoCampo = useRef<{ el: HTMLTextAreaElement; bloco: string } | null>(null);
  const sujo = useRef(false);

  const valores = useMemo(() => {
    const v = { ...p.automaticos };
    for (const [k, x] of Object.entries(campos)) if (x.trim()) v[k] = x.trim();
    return v;
  }, [p.automaticos, campos]);
  const usados = useMemo(() => camposDoDocumento(blocos), [blocos]);
  const faltando = usados.filter((c) => !valores[c]);
  const pendentes = p.sugestoes.filter((s) => s.status === "pendente");
  const abertos = p.comentarios.filter((c) => !c.resolvido && !c.parent_id);
  const podeEditar = p.podeRedigir && !p.congelado;

  const aviso = (ok: boolean, texto: string) => setMsg({ ok, texto });

  // ------------------------------------------------ trava e salvamento automático
  const salvar = useCallback(async () => {
    if (!sujo.current) return;
    sujo.current = false;
    setSalvo("salvando");
    const e = await chamar(base, "PATCH", { blocos, campos, titulo });
    if (e) { setSalvo("erro"); aviso(false, e); sujo.current = true; } else setSalvo("salvo");
  }, [base, blocos, campos, titulo]);

  useEffect(() => {
    if (modo !== "editar" || !sujo.current) return;
    setSalvo("pendente");
    const t = setTimeout(() => void salvar(), 1500);
    return () => clearTimeout(t);
  }, [blocos, campos, titulo, modo, salvar]);

  useEffect(() => {
    if (modo !== "editar") return;
    const t = setInterval(() => { void chamar(base, "PATCH", { bloquear: true }); }, 60_000);
    const sair = () => { void fetch(base, { method: "PATCH", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ liberar: true }) }); };
    window.addEventListener("pagehide", sair);
    return () => { clearInterval(t); window.removeEventListener("pagehide", sair); sair(); };
  }, [modo, base]);

  async function entrar(m: Modo) {
    setMsg(null);
    if (modo === "editar" && m !== "editar") { await salvar(); router.refresh(); }
    if (m === "editar") {
      const e = await chamar(base, "PATCH", { bloquear: true });
      if (e) { aviso(false, e); return; }
    }
    setModo(m);
  }

  const mudar = (f: (b: Bloco[]) => Bloco[]) => { sujo.current = true; setBlocos(f); };
  const mudarBloco = (id: string, d: Partial<Bloco>) => mudar((bs) => bs.map((b) => (b.id === id ? { ...b, ...d } : b)));
  const mover = (id: string, delta: number) => mudar((bs) => {
    const i = bs.findIndex((b) => b.id === id), j = i + delta;
    if (j < 0 || j >= bs.length) return bs;
    const c = [...bs]; [c[i], c[j]] = [c[j], c[i]]; return c;
  });
  const inserirApos = (id: string | null, novo: Bloco) => mudar((bs) => {
    const i = id ? bs.findIndex((b) => b.id === id) : -1;
    const c = [...bs]; c.splice(i >= 0 ? i + 1 : c.length, 0, novo); return c;
  });

  function inserirCampo(chave: string) {
    const alvo = ultimoCampo.current;
    const marca = `{{${chave}}}`;
    if (modo === "editar" && alvo) {
      const { el, bloco } = alvo;
      const ini = el.selectionStart ?? el.value.length, fim = el.selectionEnd ?? ini;
      mudarBloco(bloco, { texto: el.value.slice(0, ini) + marca + el.value.slice(fim) });
      return;
    }
    void navigator.clipboard?.writeText(marca);
    aviso(true, `${marca} copiado. Cole no texto da cláusula.`);
  }

  async function acao(url: string, metodo: "POST" | "PATCH" | "DELETE", corpo: unknown, ok: string) {
    setMsg(null);
    const e = await chamar(url, metodo, corpo);
    if (e) { aviso(false, e); return false; }
    aviso(true, ok); router.refresh(); return true;
  }

  async function enviarSugestao() {
    if (!sugerindo) return;
    const ok = await acao(`${base}/sugestoes`, "POST", {
      tipo: sugerindo.tipo, bloco_id: sugerindo.tipo === "alterar" ? sugerindo.bloco : null, apos_bloco: sugerindo.tipo === "inserir" ? sugerindo.bloco : null,
      titulo_novo: sugerindo.titulo, texto_novo: sugerindo.texto, motivo: sugerindo.motivo,
    }, "Sugestão registrada. O Jurídico decide se entra.");
    if (ok) setSugerindo(null);
  }

  async function decidir(id: string, decisao: "aceitar" | "recusar") {
    const e = await chamar(`${base}/sugestoes`, "PATCH", { id, decisao });
    if (e) { aviso(false, e); return; }
    aviso(true, decisao === "aceitar" ? "Sugestão aplicada ao texto." : "Sugestão recusada.");
    router.refresh();
  }
  // texto do servidor muda depois de aceitar sugestão / voltar versão: acompanha quando não está editando
  const chaveServidor = JSON.stringify([p.doc.blocos, p.doc.campos, p.doc.titulo]);
  const [visto, setVisto] = useState(chaveServidor);
  if (visto !== chaveServidor && modo !== "editar") {
    setVisto(chaveServidor); setBlocos(p.doc.blocos); setCampos(p.doc.campos); setTitulo(p.doc.titulo);
  }

  let n = 0;
  const numeros = new Map(blocos.map((b) => [b.id, b.titulo.trim() ? numeroClausula(++n) : null]));

  // ------------------------------------------------ comparação de versões
  const comparacao = useMemo(() => {
    if (!comparar) return null;
    const va = p.versoes.find((v) => v.numero === comparar.a);
    const vb = comparar.b === "atual" ? { blocos } : p.versoes.find((v) => v.numero === comparar.b);
    return va && vb ? compararVersoes(va.blocos, vb.blocos) : null;
  }, [comparar, p.versoes, blocos]);

  const statusRotulo = STATUS_DOC_LABEL[p.doc.status] ?? p.doc.status;

  return (
    <div className="space-y-4">
      {/* barra do documento */}
      <div className="cartao flex flex-wrap items-center gap-2 p-3">
        {(["ler", "sugerir", "editar"] as Modo[]).filter((m) => m !== "editar" || podeEditar).filter((m) => m !== "sugerir" || !p.congelado).map((m) => (
          <button key={m} type="button" onClick={() => void entrar(m)}
            className={"rounded-full border px-3 py-1.5 text-xs font-semibold " + (modo === m ? "border-verde bg-verde text-fundo" : "border-linha text-texto-2 hover:text-texto")}>
            {m === "ler" ? "Ler" : m === "editar" ? "Editar" : "Sugerir alterações"}
          </button>
        ))}
        {modo === "editar" && <span className="text-xs text-texto-2">{salvo === "salvo" ? "Tudo salvo" : salvo === "salvando" ? "Salvando…" : salvo === "erro" ? "Não salvou" : "Alterações por salvar"}</span>}
        <span className="ml-auto flex flex-wrap gap-2">
          <a href={`${base}/exportar`} target="_blank" rel="noreferrer" className="btn-contorno px-3 py-1.5 text-xs">PDF</a>
          <a href={`${base}/exportar?formato=word`} className="btn-contorno px-3 py-1.5 text-xs">Word</a>
          {p.podeRedigir && !p.congelado && (
            <select className={CAMPO_COMPACTO + " py-1 text-xs"} value={p.doc.status} onChange={(e) => void acao(base, "PATCH", { status: e.target.value }, "Situação alterada.")}>
              {STATUS_DOC.filter((s) => !["enviado_assinatura", "assinado"].includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.rotulo}</option>)}
            </select>
          )}
          {p.podeRedigir && !p.congelado && (
            <button type="button" onClick={() => setAssinar((x) => !x)} className="btn-verde px-3 py-1.5 text-xs">Enviar para assinar</button>
          )}
        </span>
      </div>
      {p.travadoPor && modo !== "editar" && <p className="cartao px-4 py-2.5 text-sm text-alerta">{p.travadoPor} está editando agora. Você pode ler, comentar e sugerir.</p>}
      {p.congelado && <p className="cartao px-4 py-2.5 text-sm text-texto-2">Situação: <b className="text-texto">{statusRotulo}</b>. O texto está congelado; para mudar, cancele o envio em Assinaturas.</p>}
      {msg && <p className={"cartao px-4 py-2.5 text-sm " + (msg.ok ? "text-verde" : "border-critico/40 text-critico")}>{msg.texto}</p>}
      {assinar && (
        <EnviarAssinatura documentoId={p.doc.id} faltando={faltando.map(rotuloCampo)} pendentes={pendentes.length} onFechar={() => setAssinar(false)} />
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* documento */}
        <div className="cartao min-w-0 p-5 sm:p-8">
          {comparacao ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-texto">Comparando versão {comparar!.a} com {comparar!.b === "atual" ? "o texto atual" : `a versão ${comparar!.b}`}</p>
                <button type="button" onClick={() => setComparar(null)} className="btn-contorno px-3 py-1 text-xs">Fechar</button>
              </div>
              {comparacao.filter((c) => c.situacao !== "igual").length === 0 && <p className="text-sm text-texto-2">Sem diferenças.</p>}
              {comparacao.map((c) => (
                <div key={c.id} className={"rounded-xl border p-3 text-sm " + (c.situacao === "igual" ? "border-linha opacity-60" : "border-ouro/50")}>
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-texto-2">{c.situacao === "igual" ? "Sem mudança" : c.situacao === "alterada" ? "Alterada" : c.situacao === "nova" ? "Incluída" : "Retirada"}</p>
                  {(c.titulo.length > 0) && <p className="font-semibold"><Diff p={c.titulo} /></p>}
                  <p className="whitespace-pre-wrap leading-relaxed"><Diff p={c.texto} /></p>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-5">
              {modo === "editar" ? (
                <input className="lp-display w-full bg-transparent text-center text-xl text-texto outline-none" value={titulo} onChange={(e) => { sujo.current = true; setTitulo(e.target.value); }} />
              ) : <h2 className="lp-display text-center text-xl uppercase text-texto">{titulo}</h2>}
              {blocos.map((b) => {
                const sugs = pendentes.filter((s) => s.bloco_id === b.id);
                const coms = abertos.filter((c) => c.bloco_id === b.id).length;
                const depois = pendentes.filter((s) => s.tipo === "inserir" && s.apos_bloco === b.id);
                return (
                  <div key={b.id} className="space-y-2">
                    <div className={"group rounded-xl p-2 " + (foco === b.id ? "bg-superficie-2/60" : "")} onClick={() => setFoco(b.id)}>
                      {modo === "editar" ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-texto-2">{numeros.get(b.id) ?? "Parágrafo"}</span>
                            <input className={CAMPO_COMPACTO + " flex-1 py-1"} placeholder="Título da cláusula (vazio = parágrafo sem número)" value={b.titulo} onChange={(e) => mudarBloco(b.id, { titulo: e.target.value })} />
                            <button type="button" title="Subir" onClick={() => mover(b.id, -1)} className="px-1.5 text-texto-2 hover:text-texto">↑</button>
                            <button type="button" title="Descer" onClick={() => mover(b.id, 1)} className="px-1.5 text-texto-2 hover:text-texto">↓</button>
                            <button type="button" title="Retirar" onClick={() => { if (window.confirm("Retirar esta cláusula?")) mudar((bs) => bs.filter((x) => x.id !== b.id)); }} className="px-1.5 text-critico">✕</button>
                          </div>
                          <textarea className={CAMPO_COMPACTO + " min-h-[96px] w-full leading-relaxed"} value={b.texto}
                            rows={Math.min(30, Math.max(4, Math.ceil(b.texto.length / 90) + b.texto.split("\n").length))}
                            onFocus={(e) => { ultimoCampo.current = { el: e.currentTarget, bloco: b.id }; }}
                            onSelect={(e) => { ultimoCampo.current = { el: e.currentTarget, bloco: b.id }; }}
                            onChange={(e) => mudarBloco(b.id, { texto: e.target.value })} />
                          <button type="button" onClick={() => inserirApos(b.id, { id: novoId(), titulo: "", texto: "" })} className="text-xs font-semibold text-verde">+ cláusula abaixo</button>
                        </div>
                      ) : (
                        <div>
                          {b.titulo.trim() && <p className="mb-1 text-sm font-semibold uppercase text-texto">{numeros.get(b.id)} – <TextoPreenchido texto={b.titulo} valores={valores} /></p>}
                          <p className="whitespace-pre-wrap text-justify text-[0.95rem] leading-relaxed text-texto"><TextoPreenchido texto={b.texto} valores={valores} /></p>
                          <div className="mt-1 flex flex-wrap gap-3 text-xs opacity-70 group-hover:opacity-100">
                            {modo === "sugerir" && <>
                              <button type="button" className="font-semibold text-verde" onClick={() => setSugerindo({ tipo: "alterar", bloco: b.id, titulo: b.titulo, texto: b.texto, motivo: "" })}>Sugerir alteração</button>
                              <button type="button" className="font-semibold text-critico" onClick={() => { const m = window.prompt("Por que retirar esta cláusula?"); if (m !== null) void acao(`${base}/sugestoes`, "POST", { tipo: "remover", bloco_id: b.id, motivo: m }, "Sugestão de retirada registrada."); }}>Sugerir retirar</button>
                              <button type="button" className="font-semibold text-texto-2" onClick={() => setSugerindo({ tipo: "inserir", bloco: b.id, titulo: "", texto: "", motivo: "" })}>Sugerir cláusula nova abaixo</button>
                            </>}
                            <button type="button" className="font-semibold text-texto-2" onClick={() => { setComentarioEm(b.id); setAba("comentarios"); }}>Comentar{coms ? ` (${coms})` : ""}</button>
                          </div>
                        </div>
                      )}
                    </div>
                    {sugerindo?.bloco === b.id && (
                      <FormSugestao s={sugerindo} onMudar={setSugerindo} onEnviar={() => void enviarSugestao()} />
                    )}
                    {[...sugs, ...depois].map((s) => (
                      <CartaoSugestao key={s.id} s={s} podeDecidir={podeEditar} onDecidir={decidir} />
                    ))}
                  </div>
                );
              })}
              {modo === "editar" && <button type="button" onClick={() => inserirApos(null, { id: novoId(), titulo: "", texto: "" })} className="btn-contorno px-4 py-2 text-sm">+ Nova cláusula no fim</button>}
              {modo === "sugerir" && (
                sugerindo?.bloco === null ? <FormSugestao s={sugerindo} onMudar={setSugerindo} onEnviar={() => void enviarSugestao()} />
                  : <button type="button" onClick={() => setSugerindo({ tipo: "inserir", bloco: null, titulo: "", texto: "", motivo: "" })} className="btn-contorno px-4 py-2 text-sm">Sugerir cláusula nova no fim</button>
              )}
              {pendentes.filter((s) => s.tipo === "inserir" && !s.apos_bloco).map((s) => <CartaoSugestao key={s.id} s={s} podeDecidir={podeEditar} onDecidir={decidir} />)}
            </div>
          )}
        </div>

        {/* painel lateral */}
        <aside className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {([
              ...(p.doc.modo === "analise" ? [["analise", "Análise"]] : []),
              ["campos", `Campos${faltando.length ? ` (${faltando.length})` : ""}`],
              ["comentarios", `Comentários${abertos.length ? ` (${abertos.length})` : ""}`],
              ["sugestoes", `Sugestões${pendentes.length ? ` (${pendentes.length})` : ""}`],
              ["versoes", "Versões"],
              ...(podeEditar ? [["clausulas", "Cláusulas"]] : []),
            ] as [Aba, string][]).map(([id, r]) => (
              <button key={id} type="button" onClick={() => setAba(id)}
                className={"rounded-full border px-3 py-1 text-xs font-semibold " + (aba === id ? "border-verde bg-verde text-fundo" : "border-linha text-texto-2 hover:text-texto")}>{r}</button>
            ))}
          </div>

          {aba === "campos" && (
            <div className="cartao space-y-3 p-4 text-sm">
              <p className="text-xs text-texto-2">Os campos entre {"{{ }}"} se preenchem com os dados {p.doc.contrato ? `do contrato ${p.doc.contrato.codigo}` : "do sistema"}. Digite aqui o que faltar ou para trocar um valor só neste documento.</p>
              {usados.length === 0 && <p className="text-texto-2">Nenhum campo no texto ainda.</p>}
              {usados.map((c) => (
                <label key={c} className="grid gap-1">
                  <span className={"text-xs font-semibold " + (valores[c] ? "text-texto" : "text-critico")}>{rotuloCampo(c)}{ehAutomatico(c) && p.automaticos[c] ? " · automático" : ""}</span>
                  <input className={CAMPO_COMPACTO} disabled={!podeEditar || modo !== "editar"} placeholder={p.automaticos[c] ?? "preencher"}
                    value={campos[c] ?? ""} onChange={(e) => { sujo.current = true; setCampos((x) => ({ ...x, [c]: e.target.value })); }} />
                </label>
              ))}
              {podeEditar && modo !== "editar" && usados.length > 0 && <p className="text-xs text-texto-2">Entre em Editar para preencher.</p>}
              {podeEditar && (
                <details className="pt-2">
                  <summary className="cursor-pointer text-xs font-semibold text-verde">Inserir campo automático</summary>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {CAMPOS_AUTOMATICOS.map((c) => (
                      <button key={c.chave} type="button" onClick={() => inserirCampo(c.chave)} className="rounded-full border border-linha px-2 py-0.5 text-[11px] text-texto-2 hover:text-texto">{c.rotulo}</button>
                    ))}
                  </div>
                  <p className="mt-2 text-[11px] text-texto-2">Campo novo: escreva {"{{nome_do_campo}}"} no texto e ele aparece aqui para preencher.</p>
                </details>
              )}
            </div>
          )}

          {aba === "comentarios" && (
            <PainelComentarios base={base} comentarios={p.comentarios} blocos={blocos} numeros={numeros} equipe={p.equipe}
              alvo={comentarioEm} onAlvo={setComentarioEm} onFeito={() => router.refresh()} onErro={(e) => aviso(false, e)} />
          )}

          {aba === "sugestoes" && (
            <div className="space-y-2">
              {pendentes.length === 0 && <p className="cartao p-4 text-sm text-texto-2">Nenhuma sugestão esperando decisão. Use “Sugerir alterações” para propor mudanças sem mexer no texto.</p>}
              {pendentes.map((s) => <CartaoSugestao key={s.id} s={s} podeDecidir={podeEditar} onDecidir={decidir} numero={s.bloco_id ? numeros.get(s.bloco_id) : null} />)}
              {p.sugestoes.filter((s) => s.status !== "pendente").slice(0, 15).map((s) => (
                <p key={s.id} className="cartao px-4 py-2 text-xs text-texto-2">{s.por} · {s.tipo} · <b className={s.status === "aceita" ? "text-verde" : "text-critico"}>{s.status}</b> · {quando(s.em)}</p>
              ))}
            </div>
          )}

          {aba === "versoes" && (
            <div className="cartao divide-y divide-linha text-sm">
              {p.podeRedigir && !p.congelado && (
                <div className="p-3"><button type="button" className="btn-contorno w-full px-3 py-1.5 text-xs" onClick={() => {
                  const nota = window.prompt("Nome desta versão (ex.: enviada ao advogado do comprador)");
                  if (nota !== null) void (async () => { await salvar(); await acao(`${base}/versoes`, "POST", { nota }, "Versão guardada."); })();
                }}>Guardar versão agora</button></div>
              )}
              {p.versoes.map((v, i) => (
                <div key={v.numero} className="space-y-1 p-3">
                  <p className="font-semibold text-texto">Versão {v.numero}{v.nota ? ` · ${v.nota}` : ""}</p>
                  <p className="text-xs text-texto-2">{v.por} · {quando(v.em)}</p>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <button type="button" className="font-semibold text-verde" onClick={() => setComparar({ a: v.numero, b: "atual" })}>Comparar com o atual</button>
                    {p.versoes[i + 1] && <button type="button" className="font-semibold text-texto-2" onClick={() => setComparar({ a: p.versoes[i + 1].numero, b: v.numero })}>Ver o que mudou</button>}
                    {podeEditar && i > 0 && <button type="button" className="font-semibold text-critico" onClick={() => { if (window.confirm(`Voltar o texto para a versão ${v.numero}? O texto atual fica guardado como versão.`)) void acao(`${base}/versoes`, "POST", { restaurar: v.numero }, "Texto voltou para a versão escolhida."); }}>Voltar para esta</button>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {aba === "clausulas" && podeEditar && (
            <Biblioteca clausulas={p.clausulas} onUsar={(c) => {
              if (modo !== "editar") { aviso(false, "Entre em Editar para inserir a cláusula."); return; }
              inserirApos(foco, { id: novoId(), titulo: c.titulo, texto: c.texto });
              void chamar("/api/admin/juridico/clausulas", "PATCH", { id: c.id, usada: true });
            }} />
          )}

          {aba === "analise" && (
            <PainelAnalise base={base} doc={p.doc} podeRedigir={p.podeRedigir} onFeito={(ok, t) => { aviso(ok, t); if (ok) router.refresh(); }} />
          )}
        </aside>
      </div>
    </div>
  );
}

function FormSugestao({ s, onMudar, onEnviar }: {
  s: { tipo: "alterar" | "inserir"; bloco: string | null; titulo: string; texto: string; motivo: string };
  onMudar: (s: { tipo: "alterar" | "inserir"; bloco: string | null; titulo: string; texto: string; motivo: string } | null) => void; onEnviar: () => void;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-ouro/60 bg-ouro/5 p-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-texto-2">{s.tipo === "alterar" ? "Sua sugestão para esta cláusula" : "Cláusula nova sugerida"}</p>
      <input className={CAMPO_COMPACTO + " w-full"} placeholder="Título (opcional)" value={s.titulo} onChange={(e) => onMudar({ ...s, titulo: e.target.value })} />
      <textarea className={CAMPO_COMPACTO + " min-h-[120px] w-full"} value={s.texto} onChange={(e) => onMudar({ ...s, texto: e.target.value })} />
      <input className={CAMPO_COMPACTO + " w-full"} placeholder="Por quê? (ajuda o Jurídico a decidir)" value={s.motivo} onChange={(e) => onMudar({ ...s, motivo: e.target.value })} />
      <div className="flex gap-2">
        <button type="button" onClick={onEnviar} className="btn-verde px-3 py-1.5 text-xs">Enviar sugestão</button>
        <button type="button" onClick={() => onMudar(null)} className="btn-contorno px-3 py-1.5 text-xs">Cancelar</button>
      </div>
    </div>
  );
}

function CartaoSugestao({ s, podeDecidir, onDecidir, numero }: { s: Sugestao; podeDecidir: boolean; onDecidir: (id: string, d: "aceitar" | "recusar") => void; numero?: string | null }) {
  const titulo = s.tipo === "alterar" ? diffPalavras(s.titulo_antes ?? "", s.titulo_novo ?? "") : [{ tipo: s.tipo === "remover" ? "removido" : "novo", texto: s.tipo === "remover" ? s.titulo_antes ?? "" : s.titulo_novo ?? "" } as PedacoDiff];
  const texto = s.tipo === "alterar" ? diffPalavras(s.texto_antes ?? "", s.texto_novo ?? "") : [{ tipo: s.tipo === "remover" ? "removido" : "novo", texto: s.tipo === "remover" ? s.texto_antes ?? "" : s.texto_novo ?? "" } as PedacoDiff];
  return (
    <div className="space-y-1.5 rounded-xl border border-ouro/60 bg-ouro/5 p-3 text-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-texto-2">
        Sugestão de {s.por}: {s.tipo === "alterar" ? "alterar" : s.tipo === "remover" ? "retirar" : "incluir"}{numero ? ` · ${numero}` : ""}
      </p>
      {titulo.some((x) => x.texto) && <p className="font-semibold"><Diff p={titulo} /></p>}
      <p className="whitespace-pre-wrap leading-relaxed"><Diff p={texto} /></p>
      {s.motivo && <p className="text-xs text-texto-2">Motivo: {s.motivo}</p>}
      {podeDecidir && (
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => onDecidir(s.id, "aceitar")} className="btn-verde px-3 py-1 text-xs">Aceitar</button>
          <button type="button" onClick={() => onDecidir(s.id, "recusar")} className="btn-contorno px-3 py-1 text-xs">Recusar</button>
        </div>
      )}
    </div>
  );
}

function PainelComentarios({ base, comentarios, blocos, numeros, equipe, alvo, onAlvo, onFeito, onErro }: {
  base: string; comentarios: Comentario[]; blocos: Bloco[]; numeros: Map<string, string | null>; equipe: { id: string; nome: string }[];
  alvo: string | null | undefined; onAlvo: (v: string | null | undefined) => void; onFeito: () => void; onErro: (e: string) => void;
}) {
  const [texto, setTexto] = useState("");
  const [avisar, setAvisar] = useState("");
  const [resposta, setResposta] = useState<Record<string, string>>({});
  const [verResolvidos, setVerResolvidos] = useState(false);
  const rotulo = (id: string | null) => {
    if (!id) return "Documento todo";
    const b = blocos.find((x) => x.id === id);
    return b ? (numeros.get(id) ?? `Parágrafo: ${b.texto.slice(0, 40)}…`) : "Cláusula retirada";
  };
  async function enviar(corpo: Record<string, unknown>) {
    const e = await chamar(`${base}/comentarios`, "POST", corpo);
    if (e) { onErro(e); return false; }
    onFeito(); return true;
  }
  const raizes = comentarios.filter((c) => !c.parent_id && (verResolvidos || !c.resolvido));
  return (
    <div className="space-y-2">
      <form className="cartao space-y-2 p-3" onSubmit={async (e) => { e.preventDefault(); if (await enviar({ texto, bloco_id: alvo ?? null, avisar: avisar ? [avisar] : [] })) { setTexto(""); setAvisar(""); onAlvo(undefined); } }}>
        <p className="text-xs text-texto-2">Comentando em: <b className="text-texto">{rotulo(alvo ?? null)}</b>{alvo ? <button type="button" className="ml-2 text-verde" onClick={() => onAlvo(undefined)}>(documento todo)</button> : null}</p>
        <textarea required minLength={2} className={CAMPO_COMPACTO + " w-full"} rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva o comentário" />
        <div className="flex items-center gap-2">
          <select className={CAMPO_COMPACTO + " flex-1 py-1 text-xs"} value={avisar} onChange={(e) => setAvisar(e.target.value)}>
            <option value="">Avisar alguém (opcional)</option>
            {equipe.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
          </select>
          <button className="btn-verde px-3 py-1.5 text-xs">Comentar</button>
        </div>
      </form>
      <label className="flex items-center gap-2 px-1 text-xs text-texto-2"><input type="checkbox" checked={verResolvidos} onChange={(e) => setVerResolvidos(e.target.checked)} /> Mostrar resolvidos</label>
      {raizes.length === 0 && <p className="cartao p-4 text-sm text-texto-2">Nenhum comentário em aberto.</p>}
      {raizes.map((c) => (
        <div key={c.id} className={"cartao space-y-2 p-3 text-sm " + (c.resolvido ? "opacity-60" : "")}>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-texto-2">{rotulo(c.bloco_id)}</p>
          <p className="whitespace-pre-wrap text-texto">{c.texto}</p>
          <p className="text-xs text-texto-2">{c.por} · {quando(c.em)}</p>
          {comentarios.filter((r) => r.parent_id === c.id).map((r) => (
            <div key={r.id} className="border-l-2 border-linha pl-3">
              <p className="whitespace-pre-wrap text-texto">{r.texto}</p>
              <p className="text-xs text-texto-2">{r.por} · {quando(r.em)}</p>
            </div>
          ))}
          <div className="flex gap-2">
            <input className={CAMPO_COMPACTO + " flex-1 py-1 text-xs"} placeholder="Responder" value={resposta[c.id] ?? ""} onChange={(e) => setResposta((x) => ({ ...x, [c.id]: e.target.value }))} />
            <button type="button" className="text-xs font-semibold text-verde" onClick={async () => { if ((resposta[c.id] ?? "").trim().length > 1 && await enviar({ texto: resposta[c.id], parent_id: c.id, bloco_id: c.bloco_id })) setResposta((x) => ({ ...x, [c.id]: "" })); }}>Enviar</button>
            <button type="button" className="text-xs font-semibold text-texto-2" onClick={async () => { const e = await chamar(`${base}/comentarios`, "PATCH", { id: c.id, resolvido: !c.resolvido }); if (e) onErro(e); else onFeito(); }}>{c.resolvido ? "Reabrir" : "Resolver"}</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Biblioteca({ clausulas, onUsar }: { clausulas: ClausulaBib[]; onUsar: (c: ClausulaBib) => void }) {
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const lista = clausulas.filter((c) => !t || c.titulo.toLowerCase().includes(t) || c.texto.toLowerCase().includes(t) || c.tags.some((x) => x.includes(t)));
  return (
    <div className="space-y-2">
      <input className={CAMPO_COMPACTO + " w-full"} placeholder="Buscar cláusula" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="px-1 text-xs text-texto-2">Entra abaixo da cláusula selecionada. A biblioteca é editada em Modelos e cláusulas.</p>
      {lista.map((c) => (
        <div key={c.id} className="cartao space-y-1 p-3 text-sm">
          <p className="font-semibold text-texto">{c.titulo}</p>
          <p className="line-clamp-3 text-xs text-texto-2">{c.texto}</p>
          <button type="button" onClick={() => onUsar(c)} className="text-xs font-semibold text-verde">Inserir</button>
        </div>
      ))}
    </div>
  );
}

function PainelAnalise({ base, doc, podeRedigir, onFeito }: { base: string; doc: Props["doc"]; podeRedigir: boolean; onFeito: (ok: boolean, t: string) => void }) {
  const [parecer, setParecer] = useState(doc.parecer ?? "");
  async function salvar(corpo: Record<string, unknown>, ok: string) {
    const e = await chamar(base, "PATCH", corpo);
    onFeito(!e, e ?? ok);
  }
  return (
    <div className="cartao space-y-3 p-4 text-sm">
      {doc.original && <p>Original recebido (fica intacto): <a href={doc.original.url} target="_blank" rel="noreferrer" className="font-semibold text-verde">{doc.original.nome}</a></p>}
      <p>Rodada <b>{doc.rodada}</b> · com {doc.comQuem === "arini" ? <b className="text-alerta">a Arini</b> : <b>a outra parte</b>}</p>
      {podeRedigir && (
        <button type="button" className="btn-contorno w-full px-3 py-1.5 text-xs"
          onClick={() => void salvar({ com_quem: doc.comQuem === "arini" ? "outra_parte" : "arini" }, doc.comQuem === "arini" ? "Marcado como devolvido à outra parte." : "Resposta recebida: nova rodada.")}>
          {doc.comQuem === "arini" ? "Devolvi para a outra parte" : "Recebi a resposta da outra parte"}
        </button>
      )}
      <label className="grid gap-1">
        <span className="text-xs font-semibold text-texto">Parecer do Jurídico</span>
        <textarea className={CAMPO_COMPACTO} rows={8} disabled={!podeRedigir} value={parecer} onChange={(e) => setParecer(e.target.value)}
          placeholder="Riscos encontrados, cláusulas a negociar e recomendação." />
      </label>
      {podeRedigir && <button type="button" className="btn-verde px-3 py-1.5 text-xs" onClick={() => void salvar({ parecer }, "Parecer salvo.")}>Salvar parecer</button>}
    </div>
  );
}
