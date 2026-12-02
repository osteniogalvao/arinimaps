"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, X, RotateCcw, Globe } from "lucide-react";
import { Button } from "@/components/crm2/ui/button";
import { chamar } from "@/lib/crm2/api";

/**
 * Botões de decisão do CRM antigo (ApprovalActions) sobre as regras do Arini
 * Brasil: aprovar, pedir correção, reprovar e publicar passam por
 * /api/admin/decisao (a mesma rota das Aprovações da versão 1), que confere
 * matrícula e autorização antes de aprovar.
 */
export function AprovacaoImovel({ propertyId, status, publicar = false }: { propertyId: string; status: string; publicar?: boolean }) {
  const router = useRouter();
  const [motivo, setMotivo] = useState("");
  const [modo, setModo] = useState<null | "correcao" | "reprovado">(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const [ocupado, setOcupado] = useState(false);

  async function decidir(acao: string) {
    setErro(null); setOcupado(true);
    try {
      // no Arini Brasil o imóvel passa por "em análise" antes de ser decidido
      if (status === "pendente" && acao !== "em_analise") {
        const r0 = await chamar("/api/admin/decisao", "POST", { alvo: "imovel", id: propertyId, acao: "em_analise" });
        if (!r0.ok) { setErro(r0.erro); return; }
      }
      const r = await chamar("/api/admin/decisao", "POST", { alvo: "imovel", id: propertyId, acao, motivo: motivo.trim() || undefined });
      if (!r.ok) { setErro(r.erro); iniciar(() => router.refresh()); return; }
      if (acao === "aprovado" && publicar) {
        const r2 = await chamar("/api/admin/decisao", "POST", { alvo: "imovel", id: propertyId, acao: "publicado" });
        if (!r2.ok) setErro("Aprovado. Para publicar: " + r2.erro);
      }
      setModo(null); setMotivo("");
      iniciar(() => router.refresh());
    } finally { setOcupado(false); }
  }

  const travado = ocupado || pendente;
  if (status === "aprovado" || status === "suspenso") {
    return (
      <div className="flex flex-col items-end gap-1">
        <Button size="sm" variant="gold" disabled={travado} onClick={() => decidir("publicado")}><Globe size={14} /> Publicar no site</Button>
        {erro && <p role="alert" className="text-xs text-red-600 max-w-sm text-right">{erro}</p>}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-end gap-2">
      {modo ? (
        <div className="w-full max-w-md space-y-2">
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} className="w-full rounded-md border px-3 py-2 text-sm"
            placeholder={modo === "correcao" ? "O que precisa corrigir?" : "Motivo da reprovação"} />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setModo(null)}>Cancelar</Button>
            <Button size="sm" variant={modo === "reprovado" ? "destructive" : "default"} disabled={travado || motivo.trim().length < 3} onClick={() => decidir(modo)}>
              Confirmar
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="gold" disabled={travado} onClick={() => decidir("aprovado")}><Check size={14} /> {publicar ? "Aprovar e publicar" : "Aprovar"}</Button>
          <Button size="sm" variant="outline" disabled={travado} onClick={() => setModo("correcao")}><RotateCcw size={14} /> Pedir correção</Button>
          <Button size="sm" variant="destructive" disabled={travado} onClick={() => setModo("reprovado")}><X size={14} /> Reprovar</Button>
        </div>
      )}
      {erro && <p role="alert" className="text-xs text-red-600 max-w-md text-right">{erro}</p>}
    </div>
  );
}

/** Decisão de uma alteração proposta (property_revisions), como na versão 1. */
export function DecisaoRevisao({ revisaoId }: { revisaoId: string }) {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  async function decidir(acao: "aprovar" | "rejeitar") {
    const motivo = acao === "rejeitar" ? window.prompt("Motivo da rejeição (opcional):") ?? undefined : undefined;
    const r = await chamar("/api/admin/decisao", "POST", { alvo: "revisao", id: revisaoId, acao, motivo });
    if (!r.ok) { setErro(r.erro); return; }
    iniciar(() => router.refresh());
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        <Button size="sm" variant="gold" disabled={pendente} onClick={() => decidir("aprovar")}><Check size={14} /> Aplicar alteração</Button>
        <Button size="sm" variant="outline" disabled={pendente} onClick={() => decidir("rejeitar")}><X size={14} /> Rejeitar</Button>
      </div>
      {erro && <p role="alert" className="text-xs text-red-600">{erro}</p>}
    </div>
  );
}
