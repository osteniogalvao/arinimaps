"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Phone, Mail, Building2 } from "lucide-react";
import { LEAD_STAGES, ORIGENS_LEAD, type LeadStage } from "@/lib/crm2/tipos";
import { chamar } from "@/lib/crm2/api";
import { formatDateBR } from "@/lib/crm2/utils";

export type CartaoLead = {
  tipo: "importado" | "qualificacao" | "oportunidade"; id: string; coluna: string; etapa: string; nome: string; origem: string;
  tem_telefone: boolean; tem_email: boolean; imovel: string | null; em: string; arquivado: boolean; encerrado: boolean; encaminhado?: boolean;
};
export type ColunaLeads = { key: string; label: string; color: string; total: number; cartoes: CartaoLead[]; anterior?: string; proxima?: string };

export function LeadsKanban({ colunas, podeMover }: { colunas: ColunaLeads[]; podeMover: boolean }) {
  const [arrastando, setArrastando] = useState<CartaoLead | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const emCurso = useRef(false);
  const router = useRouter();
  const [atualizando, transicao] = useTransition();

  async function mover(c: CartaoLead, para: LeadStage) {
    if (!podeMover || c.arquivado || c.encerrado || c.encaminhado || emCurso.current || atualizando || c.coluna === para) return;
    const destino = LEAD_STAGES.find(s => s.key === para);
    if (!destino) return;
    const motivo = c.tipo === "oportunidade" && para === "perdido" ? window.prompt("Motivo da perda (opcional)") : undefined;
    if (motivo === null) return;
    emCurso.current = true;
    setGravando(true); setErro(null);
    try {
      const r = c.tipo === "oportunidade"
        ? await chamar(`/api/oportunidades/${c.id}`, "PATCH", { acao: "etapa", etapa: destino.etapa, etapa_esperada_quadro: c.etapa, motivo })
        : await chamar("/api/admin/crm-comercial/quadro", "PATCH", { tipo: c.tipo, id: c.id, de: c.coluna, para });
      if (!r.ok) setErro(r.erro);
      transicao(() => router.refresh());
    } finally { emCurso.current = false; setGravando(false); }
  }
  return <div className="space-y-2">
    {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
    <div className="flex gap-3 overflow-x-auto pb-2">
      {colunas.map(col => <section key={col.key} aria-label={col.label}
        onDragOver={e => { if (arrastando && col.key !== "sem_etapa") { e.preventDefault(); setSobre(col.key); } }}
        onDragLeave={() => setSobre(null)}
        onDrop={e => { e.preventDefault(); setSobre(null); if (arrastando) void mover(arrastando, col.key as LeadStage); setArrastando(null); }}
        className={`w-72 shrink-0 rounded-lg border flex flex-col ${sobre === col.key ? "bg-gold/10 border-gold" : "bg-muted/40"}`}>
        <header className="flex items-center justify-between border-b px-3 py-2 text-sm"><h3 className="font-semibold"><span className={`mr-2 inline-block h-2 w-2 rounded-full ${col.color}`} />{col.label}</h3><span>{col.total}</span></header>
        <div className="max-h-[62vh] min-h-16 space-y-2 overflow-y-auto overscroll-contain p-3">
          {col.cartoes.map(c => {
            const editar = podeMover && !c.encerrado && !c.encaminhado && !c.arquivado && !gravando && !atualizando;
            const href = c.tipo === "oportunidade" ? `/admin/leads/ficha/${c.id}` : c.tipo === "qualificacao" ? `/admin/crm/item/${c.id}` : `/admin/leads/importados/${c.id}`;
            return <article key={c.tipo+c.id} draggable={editar} onDragStart={() => setArrastando(c)} onDragEnd={() => { setSobre(null); setArrastando(null); }}
              className="rounded-md border bg-white p-3 shadow-sm">
              <Link href={href} draggable={false} className="block"><strong className="text-sm">{c.nome}</strong>
                <div className="text-xs text-muted-foreground">{ORIGENS_LEAD[c.origem] ?? c.origem}</div>
                <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
                  {c.tem_telefone && <Phone size={12} aria-label="Possui telefone" />}{c.tem_email && <Mail size={12} aria-label="Possui e-mail" />}
                  {c.imovel && <span className="inline-flex items-center gap-1"><Building2 size={12} />{c.imovel}</span>}{formatDateBR(c.em)}
                </div></Link>
              {c.encaminhado && <p className="mt-2 text-xs">Qualificação encaminhada a outro setor</p>}
              {podeMover && !c.arquivado && !c.encerrado && !c.encaminhado && <select aria-label={`Mover ${c.nome} para`} value={c.coluna} disabled={!editar}
                onChange={e => void mover(c, e.target.value as LeadStage)} className="mt-2 w-full rounded border bg-white px-1 text-xs">
                {c.coluna === "sem_etapa" && <option value="sem_etapa">Sem etapa correspondente</option>}
                {LEAD_STAGES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select>}
            </article>;
          })}
          {(col.anterior || col.proxima) && <nav aria-label={`Paginação · ${col.label}`} className="flex justify-between gap-2 text-sm text-verde underline">
            {col.anterior && <Link scroll={false} href={col.anterior}>Anteriores</Link>}{col.proxima && <Link scroll={false} href={col.proxima}>Próximos</Link>}
          </nav>}
        </div></section>)}
    </div>
  </div>;
}
