"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { rotaPainel } from "./api";

type Opcao = { id: string; rotulo: string };

/** Novo documento: em branco, de um modelo ou importado de Word/PDF/foto; pode ficar ligado a um contrato. */
export default function NovoDocumento({ modelos, contratos, contratoInicial }: { modelos: Opcao[]; contratos: Opcao[]; contratoInicial?: string | null }) {
  const router = useRouter();
  const [origem, setOrigem] = useState<"modelo" | "branco" | "arquivo">(modelos.length ? "modelo" : "branco");
  const [modelo, setModelo] = useState(modelos[0]?.id ?? "");
  const [contrato, setContrato] = useState(contratoInicial ?? "");
  const [titulo, setTitulo] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true); setErro(null);
    let r: Response;
    if (origem === "arquivo") {
      if (!arquivo) { setOcupado(false); setErro("Escolha o arquivo."); return; }
      const f = new FormData();
      f.set("arquivo", arquivo); f.set("titulo", titulo); if (contrato) f.set("contrato_id", contrato);
      r = await fetch("/api/admin/juridico/documentos", { method: "POST", body: f });
    } else {
      r = await fetch("/api/admin/juridico/documentos", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ titulo: titulo || (origem === "branco" ? "Documento sem título" : ""), modelo_id: origem === "modelo" ? modelo : null, contrato_id: contrato || null }),
      });
    }
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error ?? "Não foi possível criar."); return; }
    router.push(rotaPainel(`/admin/juridico/editor/${j.id}`));
  }

  return (
    <form onSubmit={criar} className="cartao grid gap-3 p-5 sm:grid-cols-2">
      <p className="font-semibold text-texto sm:col-span-2">Novo documento</p>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        {([["modelo", "A partir de um modelo"], ["branco", "Em branco"], ["arquivo", "Importar Word, PDF ou foto"]] as const).map(([id, r]) => (
          <button key={id} type="button" onClick={() => setOrigem(id)}
            className={"rounded-full border px-3 py-1.5 text-xs font-semibold " + (origem === id ? "border-verde bg-verde text-fundo" : "border-linha text-texto-2 hover:text-texto")}>{r}</button>
        ))}
      </div>
      {origem === "modelo" && (
        <select className={CAMPO_COMPACTO} value={modelo} onChange={(e) => setModelo(e.target.value)}>
          {modelos.map((m) => <option key={m.id} value={m.id}>{m.rotulo}</option>)}
        </select>
      )}
      {origem === "arquivo" && (
        <label className="grid gap-1 text-xs text-texto-2">Word (.docx), PDF, foto ou texto. PDF escaneado e foto são lidos pela IA.
          <input type="file" accept=".docx,.pdf,.jpg,.jpeg,.png,.webp,.txt" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} className="text-sm" />
        </label>
      )}
      <input className={CAMPO_COMPACTO} placeholder="Título (opcional)" value={titulo} onChange={(e) => setTitulo(e.target.value)} />
      <select className={CAMPO_COMPACTO} value={contrato} onChange={(e) => setContrato(e.target.value)}>
        <option value="">Sem contrato ligado</option>
        {contratos.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
      </select>
      <p className="text-xs text-texto-2 sm:col-span-2">Ligado a um contrato, os campos (partes, valor, imóvel, proprietário, prazos) se preenchem sozinhos e, quando todos assinarem, o contrato passa para Ativo.</p>
      {erro && <p className="text-sm text-critico sm:col-span-2">{erro}</p>}
      <div className="sm:col-span-2"><button disabled={ocupado} className="btn-verde px-5 py-2.5 text-sm disabled:opacity-60">{ocupado ? (origem === "arquivo" ? "Lendo o arquivo…" : "Criando…") : "Criar e abrir"}</button></div>
    </form>
  );
}
