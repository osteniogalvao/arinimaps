"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { chamar } from "./api";

/** Botões do acompanhamento: copiar link, mandar de novo, cancelar o envio. */
export function LinkSignatario({ envId, sigId, link, aberto }: { envId: string; sigId: string; link: string; aberto: boolean }) {
  const [t, setT] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs font-semibold">
      <button type="button" className="text-verde" onClick={() => { void navigator.clipboard?.writeText(link); setT("Link copiado"); }}>Copiar link</button>
      {aberto && <button type="button" className="text-texto-2" onClick={async () => {
        const e = await chamar(`/api/admin/juridico/assinaturas/${envId}`, "PATCH", { acao: "reenviar", signatario: sigId });
        setT(e ?? "Link enviado de novo");
      }}>Mandar de novo</button>}
      {t && <span className="font-normal text-texto-2">{t}</span>}
    </span>
  );
}

export function CancelarEnvio({ envId }: { envId: string }) {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="text-xs font-semibold text-critico" onClick={async () => {
        const motivo = window.prompt("Motivo do cancelamento (os links deixam de valer e o documento volta para edição):");
        if (!motivo) return;
        const e = await chamar(`/api/admin/juridico/assinaturas/${envId}`, "PATCH", { acao: "cancelar", motivo });
        if (e) setErro(e); else router.refresh();
      }}>Cancelar envio</button>
      {erro && <span className="text-xs text-critico">{erro}</span>}
    </>
  );
}
