"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

const DISP: Record<string, { rotulo: string; cor: string }> = {
  disponivel: { rotulo: "Disponível", cor: "bg-verde" }, ocupado: { rotulo: "Ocupado", cor: "bg-ouro" }, ausente: { rotulo: "Ausente", cor: "bg-texto-2" },
};

/** "Meu perfil" do atendimento antigo: disponibilidade e assinatura nas mensagens (0185). */
export default function MeuPerfilAtendimento({ atual }: { atual: { disponibilidade: string; assinatura: string | null; assinar: boolean } | null | undefined }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [p, setP] = useState(atual ?? { disponibilidade: "disponivel", assinatura: "", assinar: false });
  const [erro, setErro] = useState<string | null>(null);
  if (atual === undefined) return null; // migration 0185 ainda não rodada
  async function salvar(novo: typeof p) {
    setP(novo); setErro(null);
    const r = await fetch("/api/admin/atendimento/perfil", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(novo) }).catch(() => null);
    if (!r?.ok) setErro((await r?.json().catch(() => null))?.error ?? "Não foi possível salvar.");
    else router.refresh();
  }
  const d = DISP[p.disponibilidade] ?? DISP.disponivel;
  return (
    <div className="relative text-sm">
      <button type="button" onClick={() => setAberto(!aberto)} className="inline-flex items-center gap-2 rounded-full border border-linha px-3 py-1 font-semibold">
        <span className={"size-2.5 rounded-full " + d.cor} /> {d.rotulo}
      </button>
      {aberto && (
        <div className="absolute right-0 z-30 mt-2 w-72 space-y-3 rounded-xl border border-linha bg-superficie p-4 shadow-lg">
          <p className="font-semibold">Meu perfil no atendimento</p>
          <div className="flex gap-1">
            {Object.entries(DISP).map(([k, v]) => (
              <button key={k} type="button" onClick={() => void salvar({ ...p, disponibilidade: k })}
                className={"flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-xs " + (p.disponibilidade === k ? "border-verde font-semibold" : "border-linha text-texto-2")}>
                <span className={"size-2 rounded-full " + v.cor} />{v.rotulo}
              </button>
            ))}
          </div>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void salvar(p); }}>
            <label className="block text-xs">Assinatura (vazio = primeiro nome)
              <input value={p.assinatura ?? ""} maxLength={60} onChange={(e) => setP({ ...p, assinatura: e.target.value })} className={CAMPO_COMPACTO + " mt-1 block w-full"} />
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={p.assinar} onChange={(e) => setP({ ...p, assinar: e.target.checked })} /> Assinar minhas respostas ao cliente
            </label>
            <button className="btn-verde w-full px-3 py-1.5 text-xs">Salvar</button>
          </form>
          {erro && <p role="alert" className="text-xs text-critico">{erro}</p>}
        </div>
      )}
    </div>
  );
}
