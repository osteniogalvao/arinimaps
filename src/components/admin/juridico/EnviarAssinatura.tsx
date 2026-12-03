"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { linkWhatsApp, numeroWhatsApp } from "@/lib/compartilhar";

type Linha = { nome: string; cpf: string; email: string; telefone: string; papel: string };
const vazia = (): Linha => ({ nome: "", cpf: "", email: "", telefone: "", papel: "Parte" });

/** Formulário "Enviar para assinar": signatários, mensagem e prazo; depois mostra os links pessoais. */
export default function EnviarAssinatura({ documentoId, faltando, pendentes, onFechar }: { documentoId: string; faltando: string[]; pendentes: number; onFechar: () => void }) {
  const router = useRouter();
  const [linhas, setLinhas] = useState<Linha[]>([vazia()]);
  const [mensagem, setMensagem] = useState("");
  const [prazo, setPrazo] = useState("");
  const [enviar, setEnviar] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [links, setLinks] = useState<{ nome: string; link: string; canais: string[]; telefone: string }[] | null>(null);
  const muda = (i: number, d: Partial<Linha>) => setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, ...d } : l)));

  async function mandar(e: React.FormEvent) {
    e.preventDefault();
    if (!window.confirm("Depois de enviado, o texto fica congelado. Enviar para assinatura?")) return;
    setOcupado(true); setErro(null);
    const r = await fetch(`/api/admin/juridico/documentos/${documentoId}/assinatura`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signatarios: linhas, mensagem, prazo: prazo || null, enviar }),
    });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error ?? "Não foi possível enviar."); return; }
    setLinks((j.links as { nome: string; link: string; canais: string[] }[]).map((l, i) => ({ ...l, telefone: linhas[i]?.telefone ?? "" })));
    router.refresh();
  }

  if (links) return (
    <div className="cartao space-y-3 border-verde/50 p-5">
      <p className="font-semibold text-verde">Enviado para assinatura.</p>
      <p className="text-sm text-texto-2">Cada pessoa tem um link pessoal. Quando todos assinarem, o PDF assinado entra no contrato sozinho.</p>
      {links.map((l) => (
        <div key={l.link} className="flex flex-wrap items-center gap-2 rounded-xl border border-linha p-3 text-sm">
          <span className="font-semibold text-texto">{l.nome}</span>
          <span className="text-xs text-texto-2">{l.canais.length ? `enviado por ${l.canais.join(" e ")}` : "não enviado automaticamente"}</span>
          <span className="ml-auto flex gap-2">
            <button type="button" className="btn-contorno px-3 py-1 text-xs" onClick={() => void navigator.clipboard?.writeText(l.link)}>Copiar link</button>
            <a className="btn-contorno px-3 py-1 text-xs" target="_blank" rel="noreferrer"
              href={linkWhatsApp(`Olá! Segue o link para você conferir e assinar o documento da Arini: ${l.link}`, numeroWhatsApp(l.telefone))}>WhatsApp</a>
          </span>
        </div>
      ))}
      <button type="button" onClick={onFechar} className="btn-contorno px-4 py-2 text-sm">Fechar</button>
    </div>
  );

  return (
    <form onSubmit={mandar} className="cartao space-y-4 p-5">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-texto">Enviar para assinatura eletrônica</p>
        <button type="button" onClick={onFechar} className="text-sm text-texto-2">Fechar</button>
      </div>
      {(faltando.length > 0 || pendentes > 0) && (
        <p className="rounded-xl bg-alerta/10 px-4 py-2.5 text-sm text-alerta">
          {faltando.length > 0 && <>Preencha antes: {faltando.join(", ")}. </>}
          {pendentes > 0 && <>Há {pendentes} sugestão(ões) sem decisão.</>}
        </p>
      )}
      <p className="text-xs text-texto-2">Cada signatário recebe um link pessoal, confere o documento e assina digitando o nome completo e o CPF. Fica registrado data, hora, IP, aparelho e o código (hash) do PDF.</p>
      {linhas.map((l, i) => (
        <div key={i} className="grid gap-2 rounded-xl border border-linha p-3 sm:grid-cols-6">
          <input required className={CAMPO_COMPACTO + " sm:col-span-3"} placeholder="Nome completo" value={l.nome} onChange={(e) => muda(i, { nome: e.target.value })} />
          <input required className={CAMPO_COMPACTO + " sm:col-span-2"} placeholder="CPF" inputMode="numeric" value={l.cpf} onChange={(e) => muda(i, { cpf: e.target.value })} />
          <select className={CAMPO_COMPACTO} value={l.papel} onChange={(e) => muda(i, { papel: e.target.value })}>
            {["Parte", "Proprietário", "Comprador", "Vendedor", "Locador", "Locatário", "Cônjuge", "Testemunha", "Arini"].map((x) => <option key={x}>{x}</option>)}
          </select>
          <input className={CAMPO_COMPACTO + " sm:col-span-3"} placeholder="WhatsApp (com DDD)" inputMode="tel" value={l.telefone} onChange={(e) => muda(i, { telefone: e.target.value })} />
          <input className={CAMPO_COMPACTO + " sm:col-span-2"} placeholder="E-mail" type="email" value={l.email} onChange={(e) => muda(i, { email: e.target.value })} />
          {linhas.length > 1 && <button type="button" className="text-xs text-critico" onClick={() => setLinhas((ls) => ls.filter((_, j) => j !== i))}>Retirar</button>}
        </div>
      ))}
      <button type="button" className="text-sm font-semibold text-verde" onClick={() => setLinhas((ls) => [...ls, vazia()])}>+ Signatário</button>
      <div className="grid gap-3 sm:grid-cols-3">
        <textarea className={CAMPO_COMPACTO + " sm:col-span-2"} rows={2} placeholder="Mensagem para os signatários (opcional)" value={mensagem} onChange={(e) => setMensagem(e.target.value)} />
        <label className="grid gap-1 text-xs text-texto-2">Prazo para assinar (opcional)
          <input type="date" className={CAMPO_COMPACTO} value={prazo} onChange={(e) => setPrazo(e.target.value)} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-texto"><input type="checkbox" checked={enviar} onChange={(e) => setEnviar(e.target.checked)} /> Mandar o link agora pelo WhatsApp da Arini e por e-mail</label>
      {erro && <p className="text-sm text-critico">{erro}</p>}
      <button disabled={ocupado} className="btn-verde px-5 py-2.5 text-sm disabled:opacity-60">{ocupado ? "Enviando…" : "Enviar para assinar"}</button>
    </form>
  );
}
