"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, type ButtonProps } from "@/components/crm2/ui/button";
import { chamar } from "@/lib/crm2/api";

/**
 * Botão que chama uma rota do Arini Brasil e recarrega a tela. Com `pedirTexto`
 * abre um campo (motivo, observação) antes de enviar; com `confirmar`, pede
 * confirmação.
 */
export function BotaoAcao({
  url, metodo = "POST", corpo, children, confirmar, pedirTexto, campoTexto = "texto", textoObrigatorio = false,
  depois, variant, size, className, sucesso,
}: {
  url: string; metodo?: "POST" | "PATCH" | "PUT" | "DELETE"; corpo: Record<string, unknown>; children: React.ReactNode;
  confirmar?: string; pedirTexto?: string; campoTexto?: string; textoObrigatorio?: boolean;
  /** para onde ir depois (senão recarrega a tela) */
  depois?: string; sucesso?: string;
  variant?: ButtonProps["variant"]; size?: ButtonProps["size"]; className?: string;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function enviar() {
    setErro(null);
    if (pedirTexto && textoObrigatorio && texto.trim().length < 3) { setErro("Escreva o motivo."); return; }
    if (confirmar && !pedirTexto && !window.confirm(confirmar)) return;
    const r = await chamar<{ mensagem?: string }>(url, metodo, pedirTexto ? { ...corpo, [campoTexto]: texto.trim() } : corpo);
    if (!r.ok) { setErro(r.erro); return; }
    setAberto(false); setTexto("");
    if (r.dados.mensagem || sucesso) setOk(String(r.dados.mensagem ?? sucesso));
    iniciar(() => { if (depois) router.push(depois); router.refresh(); });
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      {pedirTexto && aberto ? (
        <span className="flex flex-col gap-2 rounded-md border bg-white p-3 shadow-sm w-72 max-w-full">
          <label className="text-xs font-medium text-arini">{pedirTexto}</label>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} className="w-full rounded-md border px-2 py-1 text-sm" />
          <span className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button type="button" size="sm" variant={variant ?? "default"} disabled={pendente} onClick={enviar}>Confirmar</Button>
          </span>
        </span>
      ) : (
        <Button type="button" variant={variant} size={size} className={className} disabled={pendente}
          onClick={() => (pedirTexto ? setAberto(true) : enviar())}>
          {pendente ? "Salvando…" : children}
        </Button>
      )}
      {erro && <span role="alert" className="text-xs text-red-600 max-w-72 text-right">{erro}</span>}
      {ok && <span role="status" className="text-xs text-emerald-700 max-w-72 text-right">{ok}</span>}
    </span>
  );
}
