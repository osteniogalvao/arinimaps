"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Botão "Desbloquear" da lista de contatos bloqueados. */
export default function DesbloquearContato({ telefone }: { telefone: string }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" disabled={ocupado} className="text-sm font-semibold text-verde hover:underline underline-offset-4 disabled:opacity-50"
        onClick={async () => {
          setOcupado(true); setErro(null);
          const r = await fetch("/api/admin/atendimento/bloqueados", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ acao: "desbloquear", telefone }) }).catch(() => null);
          setOcupado(false);
          if (r?.ok) router.refresh(); else setErro((await r?.json().catch(() => null))?.error ?? "Falhou.");
        }}>Desbloquear</button>
      {erro && <span role="alert" className="text-xs text-critico">{erro}</span>}
    </span>
  );
}
