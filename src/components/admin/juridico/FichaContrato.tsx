"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ETAPAS, ITBI, SITUACOES, ordemEtapa, type EtapaId } from "@/lib/juridico-setor";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { chamar } from "./api";

type Props = {
  id: string; etapa: EtapaId; temItbi: boolean; itbi: string | null; situacao: string | null; advogados: string | null;
  avisoDias: number | null; avisoPadrao: number; exclusividade: boolean; validade: string | null; podeEditar: boolean;
};

/** Ações da ficha do contrato: mover de etapa, ITBI, situação, advogados, aviso e renovação. */
export default function FichaContrato(p: Props) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [para, setPara] = useState<EtapaId | "">("");
  const [motivo, setMotivo] = useState("");
  const [adv, setAdv] = useState(p.advogados ?? "");
  const [aviso, setAviso] = useState(p.avisoDias ? String(p.avisoDias) : "");
  const [renovar, setRenovar] = useState("");

  async function salvar(corpo: Record<string, unknown>, ok: string) {
    setOcupado(true); setMsg(null);
    const e = await chamar(`/api/admin/juridico/contratos/${p.id}`, "PATCH", corpo);
    setOcupado(false);
    setMsg(e ? { ok: false, texto: e } : { ok: true, texto: ok });
    if (!e) { setPara(""); setMotivo(""); setRenovar(""); router.refresh(); }
  }
  const precisaMotivo = !!para && (para === "pendencias" || (ordemEtapa(para) < ordemEtapa(p.etapa) && para !== "encerrado"));

  return (
    <div className="space-y-4">
      {msg && <p className={"cartao px-4 py-3 text-sm " + (msg.ok ? "text-verde" : "border-critico/40 text-critico")}>{msg.texto}</p>}
      <form className="cartao grid gap-3 p-5" onSubmit={(e) => { e.preventDefault(); if (para) void salvar({ etapa: para, motivo }, "Etapa alterada."); }}>
        <p className="font-semibold text-texto">Mover para outra etapa</p>
        <div className="flex flex-wrap gap-2">
          {ETAPAS.map((et) => (
            <button key={et.id} type="button" disabled={et.id === p.etapa}
              onClick={() => setPara(et.id)}
              className={"rounded-full border px-3 py-1.5 text-xs font-semibold " + (et.id === p.etapa ? "border-verde bg-verde text-fundo" : para === et.id ? "border-ouro bg-ouro/15 text-texto" : "border-linha text-texto-2 hover:text-texto")}>
              {et.rotulo}
            </button>
          ))}
        </div>
        {para && (
          <>
            <textarea className={CAMPO_COMPACTO} required={precisaMotivo} minLength={precisaMotivo ? 5 : undefined} value={motivo} onChange={(e) => setMotivo(e.target.value)}
              placeholder={precisaMotivo ? (para === "pendencias" ? "O que falta? (obrigatório)" : "Motivo para voltar de etapa (obrigatório)") : "Observação (opcional)"} />
            <div><button disabled={ocupado} className="btn-verde px-4 py-2 text-sm disabled:opacity-60">Mover</button></div>
          </>
        )}
        <p className="text-xs text-texto-2">Para Aprovado e Ativo, todos os documentos da lista precisam estar marcados como entregues. Só o Jurídico aprova e ativa.</p>
      </form>

      {p.podeEditar && (
        <div className="cartao grid gap-4 p-5 sm:grid-cols-2">
          {p.temItbi && (
            <label className="grid gap-1 text-sm text-texto">Situação do ITBI
              <select className={CAMPO_COMPACTO} value={p.itbi ?? ""} disabled={ocupado} onChange={(e) => void salvar({ itbi_status: e.target.value || null }, "ITBI atualizado.")}>
                <option value="">—</option>
                {ITBI.map((i) => <option key={i.id} value={i.id}>{i.rotulo}</option>)}
              </select>
            </label>
          )}
          <label className="grid gap-1 text-sm text-texto">Situação do contrato
            <select className={CAMPO_COMPACTO} value={p.situacao ?? ""} disabled={ocupado} onChange={(e) => void salvar({ situacao: e.target.value || null }, "Situação salva.")}>
              <option value="">—</option>
              {SITUACOES.map((s) => <option key={s.id} value={s.id}>{s.rotulo}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm text-texto sm:col-span-2">Advogados das partes (nome, contato e quem redige a minuta-base)
            <textarea className={CAMPO_COMPACTO} rows={2} value={adv} onChange={(e) => setAdv(e.target.value)} onBlur={() => { if (adv !== (p.advogados ?? "")) void salvar({ advogados: adv }, "Advogados salvos."); }} />
          </label>
          {p.exclusividade && (
            <>
              <label className="grid gap-1 text-sm text-texto">Avisar quantos dias antes de vencer
                <input type="number" min={1} max={365} placeholder={`padrão: ${p.avisoPadrao}`} className={CAMPO_COMPACTO} value={aviso}
                  onChange={(e) => setAviso(e.target.value)} onBlur={() => { if (aviso !== (p.avisoDias ? String(p.avisoDias) : "")) void salvar({ aviso_dias: aviso || null }, "Aviso ajustado."); }} />
              </label>
              <form className="grid gap-1 text-sm text-texto" onSubmit={(e) => { e.preventDefault(); void salvar({ renovar_ate: renovar }, "Termo renovado; a data anterior ficou no histórico."); }}>
                Renovar o termo: nova data de vencimento
                <span className="flex gap-2">
                  <input type="date" required className={CAMPO_COMPACTO + " flex-1"} min={p.validade ?? undefined} value={renovar} onChange={(e) => setRenovar(e.target.value)} />
                  <button disabled={ocupado} className="btn-contorno px-3 py-2 text-sm">Renovar</button>
                </span>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
