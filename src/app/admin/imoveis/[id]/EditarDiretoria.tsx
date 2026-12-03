"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { enviarJson } from "@/lib/api/enviar";
import { CAMPO } from "@/components/ui/Pagina";

type Dados = {
  titulo: string; descricao: string; valor: number | null; area_declarada: number | null;
  condicoes_venda: string | null; aceita_permuta: boolean; aceita_financiamento: boolean;
};

const num = (v: number | null) => (v == null ? "" : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }));

/**
 * Áudio do Carlos (03/12/2026 08h12): depois de publicado, a Diretoria edita
 * o anúncio direto ou manda a correção para o setor responsável.
 *  · Diretoria: "Editar agora" grava na hora (com auditoria).
 *  · Qualquer setor da ficha: "Mandar para um setor" cria a tarefa ligada ao imóvel.
 */
export default function EditarDiretoria({ propertyId, codigo, dados, unidadeArea, diretoria, setores, meusSetores }: {
  propertyId: string; codigo: string; dados: Dados; unidadeArea: string; diretoria: boolean;
  setores: { id: string; nome: string }[]; meusSetores: string[];
}) {
  const router = useRouter();
  const [aba, setAba] = useState<"editar" | "setor" | null>(null);
  const [f, setF] = useState({
    titulo: dados.titulo, descricao: dados.descricao, valor: num(dados.valor), area_declarada: num(dados.area_declarada),
    condicoes_venda: dados.condicoes_venda ?? "", aceita_permuta: dados.aceita_permuta, aceita_financiamento: dados.aceita_financiamento,
  });
  const origemPadrao = meusSetores.includes("diretoria") ? "diretoria" : meusSetores[0] ?? "";
  const [t, setT] = useState({ setor: "operacoes", texto: "", prazo: "" });
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true); setErro(""); setOk("");
    const r = await enviarJson(`/api/admin/imoveis/${propertyId}/editar`, "POST", f);
    setOcupado(false);
    if (!r.ok) { setErro(r.erro.mensagem); return; }
    const alterados = (r.dados as { alterados?: string[] }).alterados ?? [];
    setOk(alterados.length ? "Anúncio atualizado. Já vale no site." : "Nada mudou.");
    setAba(null); router.refresh();
  }

  async function mandar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true); setErro(""); setOk("");
    const r = await enviarJson("/api/admin/tarefas", "POST", {
      setor: t.setor, setor_origem: origemPadrao !== t.setor ? origemPadrao : undefined,
      titulo: `Editar o anúncio ${codigo}`, descricao: t.texto.trim(),
      criterio_conclusao: "Alteração feita no anúncio e conferida no site.",
      prioridade: "alta", prazo: t.prazo || undefined, property_id: propertyId,
    });
    setOcupado(false);
    if (!r.ok) { setErro(r.erro.mensagem); return; }
    setOk(`Pedido enviado para ${setores.find((s) => s.id === t.setor)?.nome ?? t.setor}. Aparece nas tarefas do setor.`);
    setT({ ...t, texto: "", prazo: "" }); setAba(null);
  }

  return <div className="space-y-3 text-sm">
    <div className="flex flex-wrap gap-2">
      {diretoria && <button type="button" className={aba === "editar" ? "btn-verde" : "btn-contorno"} onClick={() => setAba(aba === "editar" ? null : "editar")}>Editar agora</button>}
      <button type="button" className={aba === "setor" ? "btn-verde" : "btn-contorno"} onClick={() => setAba(aba === "setor" ? null : "setor")}>Mandar para um setor</button>
    </div>
    {ok && <p role="status" className="font-semibold text-verde">{ok}</p>}

    {aba === "editar" && diretoria && (
      <form onSubmit={salvar} className="grid gap-3 sm:grid-cols-2">
        <label className="font-semibold sm:col-span-2">Título
          <input className={CAMPO + " mt-1"} required minLength={3} maxLength={120} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} />
        </label>
        <label className="font-semibold">Valor (R$)
          <input className={CAMPO + " mt-1"} inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
        </label>
        <label className="font-semibold">Área declarada ({unidadeArea})
          <input className={CAMPO + " mt-1"} inputMode="decimal" value={f.area_declarada} onChange={(e) => setF({ ...f, area_declarada: e.target.value })} />
        </label>
        <label className="font-semibold sm:col-span-2">Descrição
          <textarea className={CAMPO + " mt-1"} rows={5} maxLength={5000} value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
        </label>
        <label className="font-semibold sm:col-span-2">Condições de venda
          <textarea className={CAMPO + " mt-1"} rows={2} maxLength={2000} value={f.condicoes_venda} onChange={(e) => setF({ ...f, condicoes_venda: e.target.value })} />
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.aceita_permuta} onChange={(e) => setF({ ...f, aceita_permuta: e.target.checked })} /> Aceita permuta</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.aceita_financiamento} onChange={(e) => setF({ ...f, aceita_financiamento: e.target.checked })} /> Aceita financiamento</label>
        <p className="text-texto-2 sm:col-span-2">A localização e a divisa se trocam no bloco “Divisa e localização”. Fotos, na conversa com Marketing ou pela tela do anunciante.</p>
        <div className="sm:col-span-2"><button type="submit" className="btn-verde" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar no anúncio"}</button></div>
      </form>
    )}

    {aba === "setor" && (
      <form onSubmit={mandar} className="grid gap-3 sm:grid-cols-2">
        <label className="font-semibold">Setor responsável
          <select className={CAMPO + " mt-1"} value={t.setor} onChange={(e) => setT({ ...t, setor: e.target.value })}>
            {setores.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        </label>
        <label className="font-semibold">Prazo (opcional)
          <input type="date" className={CAMPO + " mt-1"} value={t.prazo} onChange={(e) => setT({ ...t, prazo: e.target.value })} />
        </label>
        <label className="font-semibold sm:col-span-2">O que precisa mudar
          <textarea className={CAMPO + " mt-1"} required minLength={5} rows={3} maxLength={4000} value={t.texto} onChange={(e) => setT({ ...t, texto: e.target.value })}
            placeholder="Ex.: corrigir a localização, o ponto está no lote vizinho; trocar a foto de capa." />
        </label>
        <div className="sm:col-span-2"><button type="submit" className="btn-verde" disabled={ocupado || !origemPadrao}>{ocupado ? "Enviando…" : "Enviar pedido"}</button></div>
      </form>
    )}
    {erro && <p role="alert" className="text-alerta">{erro}</p>}
  </div>;
}
