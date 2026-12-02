"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ETAPAS, ETAPA_LABEL, ordemEtapa, type EtapaId } from "@/lib/juridico-setor";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar } from "./api";

export type CartaoContrato = {
  id: string; codigo: string; tipoRotulo: string; partes: string; imovel: string | null; etapa: EtapaId;
  validade: string | null; vencendo: boolean; diasParaVencer: number | null;
  docsEntregues: number; docsTotal: number; itbiPendente: boolean; responsavel: string | null;
};

/**
 * Quadro de contratos com colunas arrastáveis (Setor 02 §7). Voltar de etapa
 * ou mandar para Pendências pede o motivo; a trava de documentos e a regra
 * "só o Jurídico aprova/ativa" são conferidas no servidor.
 */
export default function QuadroContratos({ contratos, podeMover, base }: { contratos: CartaoContrato[]; podeMover: boolean; base: string }) {
  const router = useRouter();
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [pedido, setPedido] = useState<{ id: string; para: EtapaId; de: EtapaId } | null>(null);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function mover(id: string, para: EtapaId, mot?: string) {
    setOcupado(true); setErro("");
    const e = await chamar(`/api/admin/juridico/contratos/${id}`, "PATCH", { etapa: para, motivo: mot });
    setOcupado(false);
    if (e) { setErro(e); return; }
    setPedido(null); setMotivo("");
    router.refresh();
  }
  function soltar(para: EtapaId) {
    const c = contratos.find((x) => x.id === arrastando);
    setArrastando(null);
    if (!c || c.etapa === para) return;
    const precisaMotivo = para === "pendencias" || (ordemEtapa(para) < ordemEtapa(c.etapa) && para !== "encerrado");
    if (precisaMotivo) setPedido({ id: c.id, para, de: c.etapa });
    else void mover(c.id, para);
  }

  return (
    <div className="space-y-3">
      {erro && <p className="cartao border-critico/40 px-4 py-3 text-sm text-critico">{erro}</p>}
      {pedido && (
        <form className="cartao grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); void mover(pedido.id, pedido.para, motivo); }}>
          <p className="text-sm font-semibold text-texto">
            {pedido.para === "pendencias" ? "O que falta?" : `Por que voltar de ${ETAPA_LABEL[pedido.de]} para ${ETAPA_LABEL[pedido.para]}?`}
          </p>
          <textarea required minLength={5} autoFocus className={CAMPO_COMPACTO} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <div className="flex gap-3">
            <button disabled={ocupado} className="btn-verde px-4 py-2 text-sm disabled:opacity-60">Mover</button>
            <button type="button" onClick={() => { setPedido(null); setMotivo(""); }} className="btn-contorno px-4 py-2 text-sm">Cancelar</button>
          </div>
        </form>
      )}
      <div className="flex gap-3 overflow-x-auto pb-3">
        {ETAPAS.map((et) => {
          const lista = contratos.filter((c) => c.etapa === et.id);
          return (
            <section key={et.id}
              onDragOver={(e) => { if (podeMover) e.preventDefault(); }}
              onDrop={(e) => { e.preventDefault(); soltar(et.id); }}
              className={"flex w-64 shrink-0 flex-col rounded-2xl border bg-fundo/60 p-2.5 " + (arrastando ? "border-verde/50" : "border-linha")}>
              <header className="mb-2 px-1">
                <p className="text-sm font-semibold text-texto">{et.rotulo} <span className="text-texto-2 tabular-nums">{lista.length}</span></p>
                <p className="text-[11px] leading-snug text-texto-2">{et.ajuda}</p>
              </header>
              <div className="flex min-h-24 flex-col gap-2">
                {lista.map((c) => (
                  <article key={c.id} draggable={podeMover} onDragStart={() => setArrastando(c.id)} onDragEnd={() => setArrastando(null)}
                    className={"rounded-xl border bg-superficie p-3 text-sm shadow-sm " + (c.vencendo ? "border-critico bg-critico/10" : "border-linha") + (podeMover ? " cursor-grab" : "")}>
                    <Link href={`${base}/${c.id}`} className="block">
                      <span className="font-mono text-[11px] text-texto-2">{c.codigo} · {c.tipoRotulo}</span>
                      <span className="mt-0.5 block font-medium leading-snug text-texto">{c.partes}</span>
                      {c.imovel && <span className="block text-xs text-texto-2">{c.imovel}</span>}
                    </Link>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                      {c.docsTotal > 0 && (
                        <span className={"rounded-full px-2 py-0.5 " + (c.docsEntregues < c.docsTotal ? "bg-alerta/15 text-alerta" : "bg-verde/15 text-verde")}>
                          {c.docsEntregues} de {c.docsTotal} entregues
                        </span>
                      )}
                      {c.itbiPendente && <span className="rounded-full bg-alerta/15 px-2 py-0.5 text-alerta">ITBI pendente</span>}
                      {c.vencendo && <span className="rounded-full bg-critico px-2 py-0.5 font-semibold text-white">
                        {c.diasParaVencer !== null && c.diasParaVencer < 0 ? "exclusividade vencida" : `vence em ${c.diasParaVencer} dias`}
                      </span>}
                    </div>
                    {podeMover && (
                      <select aria-label="Mover para" className="mt-2 w-full rounded-lg border border-linha bg-fundo px-2 py-1 text-xs" value=""
                        onChange={(e) => { const para = e.target.value as EtapaId; if (para) soltarDireto(c, para); }}>
                        <option value="">Mover para…</option>
                        {ETAPAS.filter((x) => x.id !== c.etapa).map((x) => <option key={x.id} value={x.id}>{x.rotulo}</option>)}
                      </select>
                    )}
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );

  function soltarDireto(c: CartaoContrato, para: EtapaId) {
    setArrastando(null);
    const precisaMotivo = para === "pendencias" || (ordemEtapa(para) < ordemEtapa(c.etapa) && para !== "encerrado");
    if (precisaMotivo) setPedido({ id: c.id, para, de: c.etapa });
    else void mover(c.id, para);
  }
}
