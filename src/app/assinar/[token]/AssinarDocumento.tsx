"use client";

import { useState } from "react";

type Situacao = "aberto" | "assinou" | "recusou" | "cancelado" | "concluido" | "vencido";

const campo = "w-full rounded-xl border border-[#F2F2EC]/25 bg-[#0F2D21] px-3 py-2.5 text-[#F2F2EC] placeholder:text-[#B3C3B8]/70 focus:border-[#D9BD6F] focus:outline-none";

/** Formulário do signatário: nome completo + CPF + "li e concordo", ou recusa com motivo. */
export default function AssinarDocumento({ token, hash, nomeCadastro, situacao: inicial, concluido }: { token: string; hash: string; nomeCadastro: string; situacao: Situacao; concluido: boolean }) {
  const [situacao, setSituacao] = useState<Situacao>(inicial);
  const [todosAssinaram, setTodos] = useState(concluido);
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [aceite, setAceite] = useState(false);
  const [recusar, setRecusar] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(corpo: Record<string, unknown>) {
    setOcupado(true); setErro(null);
    const r = await fetch(`/api/assinar/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error ?? "Não foi possível concluir. Tente de novo."); return; }
    if (corpo.acao === "recusar") setSituacao("recusou");
    else { setSituacao("assinou"); setTodos(!!j.concluida); }
  }

  const caixa = "rounded-2xl border border-[#F2F2EC]/15 bg-[#F2F2EC]/5 p-5 text-center";
  if (situacao === "assinou") return (
    <div className={caixa}>
      <p className="text-lg font-semibold text-[#9FD8B0]">Assinatura registrada. Obrigado!</p>
      <p className="mt-1 text-sm text-[#D3DCD2]">{todosAssinaram ? "Todos já assinaram." : "Quando todos assinarem, a Arini envia o documento final."}</p>
      {todosAssinaram && <a href={`/api/assinar/${token}?final=1`} className="mt-3 inline-block font-semibold text-[#D9BD6F] underline underline-offset-4">Baixar o PDF assinado</a>}
    </div>
  );
  if (situacao === "recusou") return <div className={caixa}><p className="font-semibold">Você recusou este documento.</p><p className="mt-1 text-sm text-[#D3DCD2]">A Arini foi avisada e vai entrar em contato.</p></div>;
  if (situacao === "cancelado") return <div className={caixa}><p className="font-semibold">Este envio foi cancelado pela Arini.</p></div>;
  if (situacao === "concluido") return <div className={caixa}><p className="font-semibold">Documento já assinado por todos.</p></div>;
  if (situacao === "vencido") return <div className={caixa}><p className="font-semibold">O prazo para assinar terminou.</p><p className="mt-1 text-sm text-[#D3DCD2]">Fale com a Arini para receber um novo link.</p></div>;

  return recusar ? (
    <form className="space-y-3 rounded-2xl border border-[#F2F2EC]/15 bg-[#F2F2EC]/5 p-5" onSubmit={(e) => { e.preventDefault(); void enviar({ acao: "recusar", motivo }); }}>
      <p className="font-semibold">Recusar a assinatura</p>
      <textarea required minLength={3} rows={3} className={campo} placeholder="Conte o motivo (ex.: valor diferente do combinado)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      {erro && <p className="text-sm text-[#F2A7A0]">{erro}</p>}
      <div className="flex gap-2">
        <button disabled={ocupado} className="rounded-full bg-[#F2A7A0] px-5 py-2.5 text-sm font-semibold text-[#0A2219] disabled:opacity-60">Recusar</button>
        <button type="button" onClick={() => setRecusar(false)} className="rounded-full border border-[#F2F2EC]/30 px-5 py-2.5 text-sm">Voltar</button>
      </div>
    </form>
  ) : (
    <form className="space-y-3 rounded-2xl border border-[#F2F2EC]/15 bg-[#F2F2EC]/5 p-5" onSubmit={(e) => { e.preventDefault(); void enviar({ acao: "assinar", nome, cpf, aceite, hash }); }}>
      <p className="font-semibold">Assinar</p>
      <p className="text-xs text-[#B3C3B8]">Digite o seu nome completo como está no documento ({nomeCadastro.split(" ")[0]} …) e o seu CPF.</p>
      <input required className={campo} autoComplete="name" placeholder="Nome completo" value={nome} onChange={(e) => setNome(e.target.value)} />
      <input required className={campo} inputMode="numeric" placeholder="CPF" value={cpf} onChange={(e) => setCpf(e.target.value)} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={aceite} onChange={(e) => setAceite(e.target.checked)} />
        <span>Li o documento inteiro e concordo com o seu conteúdo. Reconheço esta assinatura eletrônica como válida.</span></label>
      {erro && <p className="text-sm text-[#F2A7A0]">{erro}</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={ocupado || !aceite} className="rounded-full bg-[#D9BD6F] px-6 py-2.5 text-sm font-semibold text-[#0A2219] disabled:opacity-50">{ocupado ? "Assinando…" : "Assinar documento"}</button>
        <button type="button" onClick={() => setRecusar(true)} className="rounded-full border border-[#F2F2EC]/30 px-5 py-2.5 text-sm">Não concordo</button>
      </div>
    </form>
  );
}
