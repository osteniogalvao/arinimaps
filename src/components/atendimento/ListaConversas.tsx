"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { canalDoContatoRotulo, contatoRotulo, nomeSetor, PERFIL_LABEL, STATUS_LABEL } from "@/lib/atendimento-rotulos";
import type { Conversa } from "@/lib/atendimento";

const FUSO = "America/Sao_Paulo";
const quando = (iso: string) => {
  const d = new Date(iso);
  const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: FUSO }) === d.toLocaleDateString("pt-BR", { timeZone: FUSO });
  return d.toLocaleString("pt-BR", hoje ? { timeZone: FUSO, timeStyle: "short" } : { timeZone: FUSO, day: "2-digit", month: "2-digit" });
};
/** Igual a naAutomatica (lib/atendimento), sem trazer o servidor para cá. */
const naAutomatica = (c: Conversa) => !c.setor && !c.responsavel && (!!c.ari_ativa_em || (!!c.menu_enviado_em && !c.menu_respondido_em));
const COR_PRIORIDADE: Record<string, string> = { urgente: "bg-critico/15 text-critico", alta: "bg-ouro/15 text-ouro", baixa: "bg-superficie-2 text-texto-2" };
const letra = (n: string) => (n.trim()[0] ?? "?").toUpperCase();

/**
 * Lista de conversas com seleção de várias (ação em massa, como no
 * atendimento da Arini Negócios). Cada ação passa pela mesma rota da conversa
 * aberta, então as permissões são as mesmas de fazer uma por uma.
 */
export default function ListaConversas({ conversas, nomes, aberta, link }: {
  conversas: Conversa[]; nomes: Record<string, string>; aberta: string | null; link: Record<string, string>;
}) {
  const router = useRouter();
  const [selecao, setSelecao] = useState<string[]>([]);
  const [modo, setModo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [etiqueta, setEtiqueta] = useState("");
  const href = (extra: Record<string, string>) => "?" + new URLSearchParams({ ...link, ...extra }).toString();

  async function emMassa(montar: (c: Conversa) => Record<string, unknown> | null, rotulo: string) {
    const alvo = conversas.filter((c) => selecao.includes(c.id));
    if (!alvo.length) return;
    setOcupado(true); setAviso(null);
    let ok = 0; const falhas: string[] = [];
    for (const c of alvo) {
      const corpo = montar(c);
      if (!corpo) { ok++; continue; }
      const r = await fetch(`/api/admin/atendimento/${c.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
      }).catch(() => null);
      if (r?.ok) ok++;
      else falhas.push(`${c.codigo}: ${(await r?.json().catch(() => null))?.error ?? "falhou"}`);
    }
    setOcupado(false);
    setAviso(`${rotulo}: ${ok} de ${alvo.length}.` + (falhas.length ? " " + falhas.slice(0, 3).join(" · ") : ""));
    setSelecao([]);
    router.refresh();
  }

  const todas = conversas.length > 0 && selecao.length === conversas.length;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-linha px-3 py-2 text-xs">
        <button type="button" onClick={() => { setModo(!modo); setSelecao([]); }}
          className="rounded-md border border-linha px-2 py-1 font-semibold text-texto-2 hover:text-texto">
          {modo ? "Cancelar seleção" : "Selecionar várias"}
        </button>
        {modo && (
          <label className="flex items-center gap-1 text-texto-2">
            <input type="checkbox" checked={todas} onChange={() => setSelecao(todas ? [] : conversas.map((c) => c.id))} /> Todas
          </label>
        )}
        {modo && selecao.length > 0 && <span className="font-semibold text-texto">{selecao.length} selecionada(s)</span>}
      </div>
      {modo && selecao.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-linha bg-superficie-2/50 px-3 py-2 text-xs">
          {([
            ["Resolver", () => ({ acao: "resolver" })],
            ["Aguardando cliente", () => ({ acao: "pendente" })],
            ["Reabrir", () => ({ acao: "reabrir" })],
            ["Assumir", () => ({ acao: "assumir" })],
            ["Marcar não lida", () => ({ acao: "nao_lida" })],
          ] as [string, (c: Conversa) => Record<string, unknown>][]).map(([r, f]) => (
            <button key={r} type="button" disabled={ocupado} onClick={() => void emMassa(f, r)}
              className="rounded-md border border-linha bg-superficie px-2 py-1 font-semibold hover:border-verde disabled:opacity-50">{r}</button>
          ))}
          <select disabled={ocupado} value="" aria-label="Prioridade das selecionadas"
            onChange={(e) => { const v = e.target.value; if (v) void emMassa(() => ({ acao: "prioridade", valor: v }), "Prioridade"); }}
            className="rounded-md border border-linha bg-superficie px-1.5 py-1">
            <option value="">Prioridade…</option>
            <option value="urgente">Urgente</option><option value="alta">Alta</option>
            <option value="normal">Normal</option><option value="baixa">Baixa</option>
          </select>
          <form className="flex gap-1" onSubmit={(e) => {
            e.preventDefault();
            const t = etiqueta.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 30);
            if (!t) return;
            void emMassa((c) => (c.etiquetas.includes(t) ? null : { acao: "etiquetas", etiquetas: [...c.etiquetas, t] }), "Etiqueta");
            setEtiqueta("");
          }}>
            <input value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} placeholder="+ etiqueta" aria-label="Etiqueta para as selecionadas"
              className="w-24 rounded-md border border-linha bg-superficie px-1.5 py-1" />
          </form>
        </div>
      )}
      {aviso && <p role="status" className="border-b border-linha px-3 py-1.5 text-xs text-texto-2">{aviso}</p>}
      <ul className="max-h-[70vh] flex-1 divide-y divide-linha overflow-y-auto">
        {conversas.map((c) => {
          const nome = c.nome || contatoRotulo(c.telefone);
          const marcada = selecao.includes(c.id);
          const prioridade = c.prioridade && c.prioridade !== "normal" ? c.prioridade : null;
          return (
            <li key={c.id} className="flex">
              {modo && (
                <label className="flex items-center pl-3">
                  <input type="checkbox" checked={marcada} aria-label={`Selecionar ${nome}`}
                    onChange={() => setSelecao(marcada ? selecao.filter((x) => x !== c.id) : [...selecao, c.id])} />
                </label>
              )}
              <Link href={href({ conversa: c.id })}
                className={"flex min-w-0 flex-1 gap-3 px-3 py-3 transition-colors " + (c.id === aberta ? "bg-verde/12" : "hover:bg-superficie-2")}>
                <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-verde/15 font-semibold text-verde">
                  {letra(nome)}
                  {!!c.nao_lidas && <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-ouro px-1 text-[10px] font-bold text-fundo">{c.nao_lidas}</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className={"truncate text-sm " + (c.nao_lidas ? "font-bold text-texto" : "font-semibold text-texto")}>{nome}</span>
                    <span className="shrink-0 text-[11px] text-texto-2">{quando(c.ultima_mensagem_em)}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-texto-2">{c.ultimo_texto}</span>
                  <span className="mt-1 flex flex-wrap gap-1 text-[10px] text-texto-2">
                    {prioridade && <span className={"rounded px-1.5 font-semibold " + (COR_PRIORIDADE[prioridade] ?? "")}>{prioridade === "urgente" ? "Urgente" : prioridade === "alta" ? "Alta" : "Baixa"}</span>}
                    <span className={"rounded px-1.5 font-semibold " + (c.status === "pendente" ? "bg-ouro/15 text-ouro" : "bg-verde/12 text-verde")}>{c.status === "pendente" ? STATUS_LABEL.pendente : naAutomatica(c) ? (c.ari_ativa_em ? "Com a Ari" : "No menu") : nomeSetor(c.setor)}</span>
                    <span>{canalDoContatoRotulo(c.telefone)}</span>
                    {c.responsavel && <span className="ml-auto truncate">{nomes[c.responsavel] ?? "Responsável"}</span>}
                    {!c.responsavel && c.perfil_tipo && <span className="ml-auto">{PERFIL_LABEL[c.perfil_tipo] ?? c.perfil_tipo}</span>}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
        {!conversas.length && <li className="px-4 py-10 text-center text-sm text-texto-2">Nenhuma conversa com estes filtros.</li>}
      </ul>
    </>
  );
}
