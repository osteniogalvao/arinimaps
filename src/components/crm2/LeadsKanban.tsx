"use client";

import { useState } from "react";
import Link from "next/link";
import { Phone, Mail, Building2 } from "lucide-react";
import { LEAD_STAGES, type LeadStage } from "@/lib/crm2/tipos";
import { chamar } from "@/lib/crm2/api";
import { formatDateBR } from "@/lib/crm2/utils";

export type CartaoLead = {
  id: string; coluna: LeadStage; etapa: string; nome: string; origem: string;
  telefone: string | null; email: string | null; imovel: string | null; em: string;
};

const PAGINA = 10;

/**
 * Kanban de leads do CRM antigo. Arrastar um cartão (ou escolher no menu do
 * cartão, no celular) muda a etapa da oportunidade pela mesma rota da versão 1,
 * com as mesmas regras (imóvel vai para "em negociação" na proposta etc.).
 */
export function LeadsKanban({ inicial, podeMover }: { inicial: CartaoLead[]; podeMover: boolean }) {
  const [cartoes, setCartoes] = useState(inicial);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<LeadStage | null>(null);
  const [mostrar, setMostrar] = useState<Record<string, number>>({});
  const [erro, setErro] = useState<string | null>(null);

  async function mover(id: string, para: LeadStage) {
    const c = cartoes.find((x) => x.id === id);
    if (!podeMover || !c || c.coluna === para) return;
    const etapa = LEAD_STAGES.find((s) => s.key === para)!.etapa;
    let motivo: string | undefined;
    if (para === "perdido") {
      motivo = window.prompt("Motivo da perda (opcional):") ?? undefined;
    }
    const antes = cartoes;
    setCartoes((cs) => cs.map((x) => (x.id === id ? { ...x, coluna: para, etapa } : x)));
    setErro(null);
    const r = await chamar(`/api/oportunidades/${id}`, "PATCH", { acao: "etapa", etapa, motivo });
    if (!r.ok) { setCartoes(antes); setErro(r.erro); }
  }

  return (
    <div className="space-y-2">
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      <div className="flex gap-3 overflow-x-auto pb-2">
        {LEAD_STAGES.map((col) => {
          const daColuna = cartoes.filter((c) => c.coluna === col.key);
          const limite = mostrar[col.key] ?? PAGINA;
          return (
            <div key={col.key}
              onDragOver={(e) => { e.preventDefault(); setSobre(col.key); }}
              onDragLeave={() => setSobre((s) => (s === col.key ? null : s))}
              onDrop={(e) => { e.preventDefault(); setSobre(null); if (arrastando) mover(arrastando, col.key); setArrastando(null); }}
              className={`w-72 flex-shrink-0 rounded-lg border flex flex-col transition-colors ${sobre === col.key ? "bg-gold/10 border-gold" : "bg-muted/40"}`}>
              <div className="shrink-0 px-3 pt-3 pb-2 rounded-t-lg bg-muted/95 border-b border-black/5 flex items-center justify-between">
                <div className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${col.color}`} /><h3 className="font-semibold text-arini text-sm">{col.label}</h3></div>
                <span className="text-xs text-muted-foreground">{daColuna.length}</span>
              </div>
              <div className="p-3 space-y-2 min-h-[60px] max-h-[62vh] overflow-y-auto overscroll-contain">
                {daColuna.slice(0, limite).map((c) => (
                  <div key={c.id} draggable={podeMover} onDragStart={() => setArrastando(c.id)} onDragEnd={() => setArrastando(null)}
                    className={`bg-white rounded-md border p-3 shadow-sm hover:border-gold transition-colors cursor-grab ${arrastando === c.id ? "opacity-40" : ""}`}>
                    <Link href={`/admin/leads/ficha/${c.id}`} draggable={false} className="block">
                      <div className="font-medium text-arini text-sm">{c.nome}</div>
                      <div className="text-xs text-muted-foreground mt-0.5">{c.origem}</div>
                      <div className="flex items-center gap-3 mt-2 text-muted-foreground text-xs">
                        {c.telefone && <Phone size={12} />}
                        {c.email && <Mail size={12} />}
                        {c.imovel && <span className="inline-flex items-center gap-1"><Building2 size={12} /> {c.imovel}</span>}
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-2">{formatDateBR(c.em)}</div>
                    </Link>
                    <select disabled={!podeMover} aria-label="Mover para" value={c.coluna} onChange={(e) => mover(c.id, e.target.value as LeadStage)}
                      className="mt-2 w-full rounded border bg-white px-1 py-0.5 text-[11px] text-muted-foreground">
                      {LEAD_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                  </div>
                ))}
                {daColuna.length > limite && (
                  <button type="button" onClick={() => setMostrar((m) => ({ ...m, [col.key]: limite + PAGINA }))}
                    className="w-full text-xs text-arini hover:text-gold-dark py-1">Ver mais ({daColuna.length - limite})</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
